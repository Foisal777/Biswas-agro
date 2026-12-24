/**
 * In-process Postgres (PGlite) harness for supabase/sql.
 *
 * There is exactly ONE setup file now: supabase/sql/ALL_IN_ONE.sql (full
 * schema + seed, ending with a read-only verification section). The other
 * two files — MAKE_ADMINS.sql and WIPE_DATA_ONLY.sql — are standalone tools
 * exercised by check-sql.mjs.
 *
 * Used by:
 *   node scripts/check-sql.mjs        → runs ALL_IN_ONE twice, then the
 *                                       embedded verify section, WIPE_DATA_ONLY
 *                                       and MAKE_ADMINS; asserts zero errors
 *   node scripts/generate-db-types.mjs → introspects the result into
 *                                       lib/database.types.ts
 *   the db:* / test:* scripts         → loadSchema() for an in-memory DB
 *
 * Supabase-only objects (auth.users, storage.buckets/objects, the anon /
 * authenticated / service_role roles, auth.uid()) are stubbed so the SQL can be
 * validated exactly as written, without touching a real project.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";

export const SQL_DIR = path.resolve(process.cwd(), "supabase/sql");

/** The one and only setup file. */
export const SETUP_FILE = "ALL_IN_ONE.sql";

const BOOTSTRAP = `
create schema if not exists auth;
create schema if not exists storage;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  phone text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb default '{}'::jsonb,
  raw_app_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select 'service_role'::text $$;
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now()
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz default now()
);
alter table storage.objects enable row level security;

-- Mirrors Supabase's built-in storage helpers (real projects have these
-- automatically; the harness must stub them so SQL files that use them in
-- RLS policies can be validated exactly as written).
create or replace function storage.foldername(filename text)
returns text[] language sql immutable as
$$ select regexp_split_to_array(filename, '/') $$;
`;

/** Boot an empty PGlite with the Supabase stubs applied. */
export async function createHarness() {
  const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
  await db.exec(BOOTSTRAP);
  return db;
}

/** Read one SQL file from supabase/sql. */
export function readSql(file) {
  return fs.readFileSync(path.join(SQL_DIR, file), "utf8");
}

/** Execute one SQL file from supabase/sql. */
export async function runFile(db, file) {
  await db.exec(readSql(file));
}

/**
 * Drop the seed section (SECTION 11) from ALL_IN_ONE's text, keeping every
 * other section. Used by tests that insert their own data and want an empty
 * catalog.
 */
export function withoutSeed(sql) {
  const start = sql.indexOf("-- ## SECTION 11 ");
  if (start < 0) return sql;
  const rest = sql.indexOf("-- ## SECTION ", start + 1);
  if (rest < 0) return sql.slice(0, start);
  return sql.slice(0, start) + sql.slice(rest);
}

/**
 * Boot + run ALL_IN_ONE.sql.
 *
 * `withSeed: false` strips the seed section (SECTION 11). The legacy `chain`
 * option is accepted for compatibility and ignored — ALL_IN_ONE is always
 * the complete chain.
 */
export async function loadSchema({ withSeed = true } = {}) {
  const db = await createHarness();
  const sql = readSql(SETUP_FILE);
  await db.exec(withSeed ? sql : withoutSeed(sql));
  return db;
}
