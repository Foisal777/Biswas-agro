-- ==========================================================================
-- 53_move_role_helpers_to_private_schema.sql
-- Supabase Security Advisor: "Signed-In Users Can Execute SECURITY DEFINER
-- Function" (5 remaining warnings: has_role, is_admin, is_my_seller,
-- is_seller, is_staff).
--
-- These helpers must stay SECURITY DEFINER: they read public.profiles /
-- public.sellers to decide whether the *caller* is staff, and switching them
-- to SECURITY INVOKER would recurse through the very policies that call
-- them. The remaining fix is the one Supabase recommends for this pattern:
-- move them out of the exposed API schema. PostgREST only exposes `public`
-- (and `graphql_public`), so functions in a `private` schema are no longer
-- callable via /rest/v1/rpc/ — while RLS policies, which run as the querying
-- role, keep working through schema-qualified calls.
--
-- Steps:
--   1. Create the private schema; grant USAGE to the roles that evaluate
--      policies (authenticated, service_role).
--   2. Create the five helpers in `private` (bodies identical, except the
--      three that called public.has_role now call private.has_role).
--   3. Rewrite every policy in every schema (public + storage) that calls a
--      helper to use the private.* name. Expressions are taken from
--      pg_get_expr and only the function name is qualified — nothing else
--      in the policy changes.
--   4. Recreate public.guard_profile_role() (the one trigger function that
--      called public.is_admin()) against private.is_admin().
-- Fresh builds do not need this file at all: 07/08 already define the
-- helpers in `private` and qualify every policy call. This migration exists
-- to convert a database built before that change; on a fresh build every
-- step below is a no-op (CREATE OR REPLACE, already-qualified policies,
-- DROP IF EXISTS).
--
--   5. Drop the public versions. No app code calls these helpers through
--      PostgREST any more: the health check
--      (app/api/foisal/system-check/route.ts) used to probe is_admin() and
--      now only probes public functions. Do NOT add `private` to the
--      PostgREST exposed schemas (pgrst.db_schemas) — that would re-publish
--      exactly the surface this migration removes.
-- ==========================================================================


-- 1. Schema + access ---------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;


-- 2. The helpers, in private --------------------------------------------------
CREATE OR REPLACE FUNCTION private.has_role(p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and p.role::text = any (p_roles)
       and p.is_active
  );
$$;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  select private.has_role(array['admin']);
$$;

CREATE OR REPLACE FUNCTION private.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  select private.has_role(array['admin', 'manager', 'staff']);
$$;

CREATE OR REPLACE FUNCTION private.is_seller()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  select exists (
    select 1 from public.sellers s
     where s.user_id = auth.uid()
       and s.status = 'approved'
  ) or private.has_role(array['seller']);
$$;

CREATE OR REPLACE FUNCTION private.is_my_seller(p_seller uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  select exists (
    select 1 from public.sellers s
     where s.id = p_seller and s.user_id = auth.uid()
  );
$$;

GRANT EXECUTE ON FUNCTION private.has_role(text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_staff() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_seller() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_my_seller(uuid) TO authenticated, service_role;


-- 3. Qualify every policy that calls a helper ---------------------------------
DO $$
DECLARE
  r record;
  new_qual text;
  new_check text;
  stmt text;
BEGIN
  FOR r IN
    SELECT n.nspname AS schemaname, c.relname AS tablename, p.polname AS policyname,
           pg_get_expr(p.polqual, p.polrelid) AS qual,
           pg_get_expr(p.polwithcheck, p.polrelid) AS with_check
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE (pg_get_expr(p.polqual, p.polrelid) ~ '\m(is_admin|is_seller|is_staff|has_role|is_my_seller)\s*\('
           OR pg_get_expr(p.polwithcheck, p.polrelid) ~ '\m(is_admin|is_seller|is_staff|has_role|is_my_seller)\s*\(')
  LOOP
    -- The `[^A-Za-z0-9_.]` guard matters: without it, a call already written
    -- as private.is_admin() would match on the dot and be rewritten to
    -- private.private.is_admin(). Policies already qualified are left alone.
    new_qual := NULLIF(
      regexp_replace(COALESCE(r.qual, ''), '(^|[^A-Za-z0-9_.])(public\.)?(is_admin|is_seller|is_staff|has_role|is_my_seller)(\s*\()', '\1private.\3\4', 'g'), '');
    new_check := NULLIF(
      regexp_replace(COALESCE(r.with_check, ''), '(^|[^A-Za-z0-9_.])(public\.)?(is_admin|is_seller|is_staff|has_role|is_my_seller)(\s*\()', '\1private.\3\4', 'g'), '');

    -- Nothing to do when the policy already uses private.* throughout.
    IF new_qual IS NOT DISTINCT FROM r.qual AND new_check IS NOT DISTINCT FROM r.with_check THEN
      CONTINUE;
    END IF;

    stmt := format('ALTER POLICY %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
    IF new_qual IS NOT NULL THEN
      stmt := stmt || format(' USING (%s)', new_qual);
    END IF;
    IF new_check IS NOT NULL THEN
      stmt := stmt || format(' WITH CHECK (%s)', new_check);
    END IF;
    EXECUTE stmt;
  END LOOP;
END $$;


-- 4. The one trigger function that called public.is_admin() ------------------
CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
begin
  if auth.uid() is not null and not private.is_admin() then
    if new.role is distinct from old.role
       or new.is_seller is distinct from old.is_seller
       or new.premium_until is distinct from old.premium_until
       or new.is_active is distinct from old.is_active
       or new.mfa_enrolled is distinct from old.mfa_enrolled then
      raise exception 'PROFILE_FIELDS_ADMIN_ONLY';
    end if;
  end if;
  return new;
end;
$$;


-- 5. Drop the public versions --------------------------------------------------
-- IF EXISTS: on a fresh build 07/08 already define the helpers only in
-- `private`, so there is nothing left to drop and this must not error.
DROP FUNCTION IF EXISTS public.has_role(text[]);
DROP FUNCTION IF EXISTS public.is_admin();
DROP FUNCTION IF EXISTS public.is_staff();
DROP FUNCTION IF EXISTS public.is_seller();
DROP FUNCTION IF EXISTS public.is_my_seller(uuid);
