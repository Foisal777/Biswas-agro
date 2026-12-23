-- ==========================================================================
-- 54_wrap_auth_calls_in_policies.sql
-- Supabase Performance Advisor: "Auth RLS Initialization Plan" (lint 0003,
-- 52 policies in production).
--
-- Policies calling auth.uid() directly re-evaluate the call for every row.
-- Wrapping it as (select auth.uid()) lets Postgres evaluate it once, in the
-- InitPlan. The deparsed expressions are rewritten in place: only the
-- function call is wrapped, nothing else in the policy changes.
--
-- Idempotent: already-wrapped occurrences are protected with a placeholder
-- before bare calls are wrapped, so re-running this file (or the full
-- chain) changes nothing. The same wrap has been applied to the policy
-- files in supabase/sql, so a fresh build already uses (select auth.uid())
-- and this migration is then a no-op.
--
-- No current_setting() calls exist in any policy, so they are not handled.
-- ==========================================================================

DO $$
DECLARE
  r record;
  new_qual text;
  new_check text;
  stmt text;
  fn text;
  tmp text;
BEGIN
  FOR r IN
    SELECT n.nspname AS schemaname, c.relname AS tablename, p.polname AS policyname,
           pg_get_expr(p.polqual, p.polrelid) AS qual,
           pg_get_expr(p.polwithcheck, p.polrelid) AS with_check
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE pg_get_expr(p.polqual, p.polrelid) ~* '\mauth\.(uid|role|jwt)\s*\(\s*\)'
       OR pg_get_expr(p.polwithcheck, p.polrelid) ~* '\mauth\.(uid|role|jwt)\s*\(\s*\)'
  LOOP
    new_qual := r.qual;
    new_check := r.with_check;

    FOREACH fn IN ARRAY ARRAY['uid', 'role', 'jwt'] LOOP
      -- 1. Protect occurrences already written as (select auth.<fn>()).
      -- 2. Wrap every remaining bare auth.<fn>() call.
      -- 3. Restore the protected ones.
      IF new_qual IS NOT NULL THEN
        tmp := regexp_replace(new_qual, '(?i)\(\s*select\s+auth\.' || fn || '\s*\(\s*\)(?:\s+AS\s+\w+)?\s*\)',
                               '__AUTHWRAPPED_' || upper(fn) || '__', 'g');
        tmp := regexp_replace(tmp, '\mauth\.' || fn || '\s*\(\s*\)',
                               '(select auth.' || fn || '())', 'g');
        new_qual := replace(tmp, '__AUTHWRAPPED_' || upper(fn) || '__',
                             '(select auth.' || fn || '())');
      END IF;
      IF new_check IS NOT NULL THEN
        tmp := regexp_replace(new_check, '(?i)\(\s*select\s+auth\.' || fn || '\s*\(\s*\)(?:\s+AS\s+\w+)?\s*\)',
                               '__AUTHWRAPPED_' || upper(fn) || '__', 'g');
        tmp := regexp_replace(tmp, '\mauth\.' || fn || '\s*\(\s*\)',
                               '(select auth.' || fn || '())', 'g');
        new_check := replace(tmp, '__AUTHWRAPPED_' || upper(fn) || '__',
                              '(select auth.' || fn || '())');
      END IF;
    END LOOP;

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
