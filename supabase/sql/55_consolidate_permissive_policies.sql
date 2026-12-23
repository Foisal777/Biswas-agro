-- ==========================================================================
-- 55_consolidate_permissive_policies.sql
-- Supabase Performance Advisor: "Multiple Permissive Policies" (lint 0006,
-- ~75 duplicate groups in production).
--
-- Every table had a blanket `for all to authenticated` policy whose only
-- condition is private.is_admin(), alongside owner/public policies for the
-- same role and action. Permissive policies are OR-ed by Postgres, so each
-- duplicate was pure overhead. This migration folds the admin check into
-- the other policies and leaves exactly one permissive policy per
-- (table, role, action):
--
--   * a single non-admin policy gets `OR private.is_admin()` in its
--     USING / WITH CHECK;
--   * several non-admin policies for one action are merged into one policy
--     whose expression is the OR of all of them, plus private.is_admin();
--   * actions with no non-admin policy keep an admin-only policy.
--
-- Nothing changes what any user can access: the merged expression is
-- logically the OR of the originals. Policies for `anon` are never widened:
-- when a policy applied to `anon, authenticated` is folded into the
-- `authenticated` policy, it is recreated for `anon` only, with its
-- original expression and command.
--
-- Tables that have only the admin policy (no duplicates) are untouched.
-- All policies in this database are permissive, so OR-merging is exact.
--
-- Stage B handles the two duplicate groups that do not involve an admin
-- policy: a redundant copy of the support_messages read policy and the two
-- pre_orders SELECT policies.
--
-- The source files keep defining the pre-consolidation policies; this
-- migration runs last in the chain and normalizes them, exactly like
-- migration 53 normalized policy function names. Idempotent: after one
-- run no table has an admin `for all` is_admin-only policy left to fold.
-- ==========================================================================

DO $$
DECLARE
  t record;
  ai int;
  action text;
  admin_names text[];
  skip_table boolean;
  cand record;
  c_names text[];
  c_cmds text[];
  c_roles text[];
  c_quals text[];
  c_checks text[];
  has_auth_only boolean;
  has_anon_auth boolean;
  first_name text;
  merged_qual text[5];
  merged_check text[5];
  merged_roles text[5];
  new_names text[5];
  narrow_names text[];
  narrow_cmds text[];
  narrow_quals text[];
  narrow_checks text[];
  all_cand_names text[];
  stmt text;
  drop_stmts text[];
  actions text[] := ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
  j int;
BEGIN
  -- Tables with a `for all to authenticated` policy whose only condition
  -- is private.is_admin().
  FOR t IN
    SELECT DISTINCT n.nspname AS schemaname, c.relname AS tablename
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE p.polcmd = '*'
      AND p.polroles = ARRAY['authenticated'::regrole]::oid[]
      AND pg_get_expr(p.polqual, p.polrelid) = 'private.is_admin()'
      AND pg_get_expr(p.polwithcheck, p.polrelid) = 'private.is_admin()'
    ORDER BY 1, 2
  LOOP
    SELECT array_agg(p.polname ORDER BY p.polname) INTO admin_names
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = t.schemaname AND c.relname = t.tablename
      AND p.polcmd = '*'
      AND p.polroles = ARRAY['authenticated'::regrole]::oid[]
      AND pg_get_expr(p.polqual, p.polrelid) = 'private.is_admin()'
      AND pg_get_expr(p.polwithcheck, p.polrelid) = 'private.is_admin()';

    -- Nothing but the admin policy: no duplicates, leave the table alone.
    IF array_length(admin_names, 1) = 1 AND NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = t.schemaname AND c.relname = t.tablename
        AND p.polname <> ALL(admin_names)
        AND p.polroles @> ARRAY['authenticated'::regrole]::oid[]
    ) THEN
      CONTINUE;
    END IF;

    skip_table := false;
    all_cand_names := '{}';
    narrow_names := '{}';
    narrow_cmds := '{}';
    narrow_quals := '{}';
    narrow_checks := '{}';

    FOR ai IN 1..4 LOOP
      action := actions[ai];
      c_names := '{}';
      c_cmds := '{}';
      c_roles := '{}';
      c_quals := '{}';
      c_checks := '{}';
      has_auth_only := false;
      has_anon_auth := false;
      first_name := NULL;

      FOR cand IN
        SELECT p.polname, p.polcmd, p.polroles,
               pg_get_expr(p.polqual, p.polrelid) AS q,
               pg_get_expr(p.polwithcheck, p.polrelid) AS ck
        FROM pg_policy p
        JOIN pg_class c ON c.oid = p.polrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = t.schemaname AND c.relname = t.tablename
          AND p.polname <> ALL(admin_names)
          AND p.polroles @> ARRAY['authenticated'::regrole]::oid[]
          AND (p.polcmd = '*' OR p.polcmd = CASE action
              WHEN 'SELECT' THEN 'r' WHEN 'INSERT' THEN 'a'
              WHEN 'UPDATE' THEN 'w' WHEN 'DELETE' THEN 'd' END)
        ORDER BY p.polname
      LOOP
        IF cand.polroles = ARRAY['authenticated'::regrole]::oid[] THEN
          has_auth_only := true;
        ELSIF cand.polroles = ARRAY['anon'::regrole, 'authenticated'::regrole]::oid[]
           OR cand.polroles = ARRAY['authenticated'::regrole, 'anon'::regrole]::oid[] THEN
          has_anon_auth := true;
        ELSE
          skip_table := true;
        END IF;
        c_names := c_names || cand.polname;
        c_cmds := c_cmds || cand.polcmd::text;
        c_roles := c_roles || CASE WHEN cand.polroles = ARRAY['authenticated'::regrole]::oid[]
          THEN 'authenticated' ELSE 'anon,authenticated' END;
        c_quals := c_quals || cand.q;
        c_checks := c_checks || cand.ck;
      END LOOP;

      IF skip_table THEN EXIT; END IF;

      IF first_name IS NULL AND array_length(c_names, 1) IS NOT NULL THEN
        first_name := c_names[1];
      END IF;

      IF array_length(c_names, 1) IS NULL THEN
        -- No non-admin policy for this action: admin-only.
        merged_roles[ai] := 'authenticated';
        merged_qual[ai] := 'private.is_admin()';
        merged_check[ai] := 'private.is_admin()';
        new_names[ai] := 'admin full access (' || action || ')';
      ELSIF has_auth_only THEN
        -- Fold everything into one `authenticated` policy; any
        -- anon,authenticated candidates are narrowed to anon only below.
        merged_roles[ai] := 'authenticated';
        merged_qual[ai] := array_to_string(
          COALESCE((SELECT array_agg('(' || q || ')') FROM unnest(c_quals) AS q WHERE q IS NOT NULL), '{}'::text[])
          || ARRAY['private.is_admin()'], ' OR ');
        merged_check[ai] := array_to_string(
          COALESCE((SELECT array_agg('(' || ck || ')') FROM unnest(c_checks) AS ck WHERE ck IS NOT NULL), '{}'::text[])
          || ARRAY['private.is_admin()'], ' OR ');
        new_names[ai] := CASE WHEN array_length(c_names, 1) = 1 AND c_cmds[1] <> '*'
          THEN first_name ELSE first_name || ' (' || action || ')' END;
        -- Record anon,authenticated candidates for narrowing (dedup by name).
        FOR j IN 1..array_length(c_names, 1) LOOP
          IF c_roles[j] = 'anon,authenticated' AND NOT (narrow_names @> ARRAY[c_names[j]]) THEN
            narrow_names := narrow_names || c_names[j];
            narrow_cmds := narrow_cmds || c_cmds[j];
            narrow_quals := narrow_quals || c_quals[j];
            narrow_checks := narrow_checks || c_checks[j];
          END IF;
        END LOOP;
      ELSE
        -- Every candidate applies to anon,authenticated: merge in place.
        merged_roles[ai] := 'anon, authenticated';
        merged_qual[ai] := array_to_string(
          COALESCE((SELECT array_agg('(' || q || ')') FROM unnest(c_quals) AS q WHERE q IS NOT NULL), '{}'::text[])
          || ARRAY['private.is_admin()'], ' OR ');
        merged_check[ai] := array_to_string(
          COALESCE((SELECT array_agg('(' || ck || ')') FROM unnest(c_checks) AS ck WHERE ck IS NOT NULL), '{}'::text[])
          || ARRAY['private.is_admin()'], ' OR ');
        new_names[ai] := CASE WHEN array_length(c_names, 1) = 1 AND c_cmds[1] <> '*'
          THEN first_name ELSE first_name || ' (' || action || ')' END;
      END IF;

      all_cand_names := all_cand_names || c_names;
    END LOOP;

    IF skip_table THEN
      RAISE NOTICE '55: skipped %.% (unexpected policy role set)', t.schemaname, t.tablename;
      CONTINUE;
    END IF;

    -- Drop the admin policy(s) and every candidate, then rebuild.
    SELECT array_agg(format('DROP POLICY IF EXISTS %I ON %I.%I', u.name, t.schemaname, t.tablename))
      INTO drop_stmts
    FROM unnest(admin_names || all_cand_names) AS u(name);
    FOREACH stmt IN ARRAY drop_stmts LOOP
      EXECUTE stmt;
    END LOOP;

    FOR ai IN 1..4 LOOP
      action := actions[ai];
      stmt := format('CREATE POLICY %I ON %I.%I FOR %s TO %s',
        new_names[ai], t.schemaname, t.tablename, action, merged_roles[ai]);
      IF action IN ('SELECT', 'UPDATE', 'DELETE') AND merged_qual[ai] IS NOT NULL THEN
        stmt := stmt || format(' USING (%s)', merged_qual[ai]);
      END IF;
      IF action IN ('INSERT', 'UPDATE') AND merged_check[ai] IS NOT NULL THEN
        stmt := stmt || format(' WITH CHECK (%s)', merged_check[ai]);
      END IF;
      EXECUTE stmt;
    END LOOP;

    -- Recreate folded anon,authenticated policies for anon only.
    IF array_length(narrow_names, 1) IS NOT NULL THEN
      FOR j IN 1..array_length(narrow_names, 1) LOOP
        stmt := format('CREATE POLICY %I ON %I.%I FOR %s TO anon',
          narrow_names[j], t.schemaname, t.tablename,
          CASE narrow_cmds[j] WHEN '*' THEN 'ALL' WHEN 'r' THEN 'SELECT'
            WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END);
        IF narrow_quals[j] IS NOT NULL THEN
          stmt := stmt || format(' USING (%s)', narrow_quals[j]);
        END IF;
        IF narrow_checks[j] IS NOT NULL THEN
          stmt := stmt || format(' WITH CHECK (%s)', narrow_checks[j]);
        END IF;
        EXECUTE stmt;
      END LOOP;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Stage B: duplicate groups without an admin policy.
-- ---------------------------------------------------------------------------

-- Exact duplicate of the PUBLIC "support_messages owner or staff" policy;
-- the narrower authenticated copy adds nothing.
DROP POLICY IF EXISTS "messages own chat read" ON public.support_messages;

-- Two SELECT policies that are plain ORs of each other.
DROP POLICY IF EXISTS pre_orders_select_own ON public.pre_orders;
DROP POLICY IF EXISTS pre_orders_select_staff ON public.pre_orders;
DROP POLICY IF EXISTS pre_orders_select_own_or_staff ON public.pre_orders;
CREATE POLICY pre_orders_select_own_or_staff ON public.pre_orders
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR private.is_staff());
