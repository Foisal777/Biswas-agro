-- ==========================================================================
-- 51_custom_roles.sql
-- Adds public.custom_roles and public.profiles.custom_role so custom admin-
-- defined designations (used by middleware, server auth, auth-provider,
-- /api/foisal/access, /api/foisal/team, /api/foisal/lookup) are tracked in
-- the repository SQL chain and generated database types.
-- Safe to run more than once.
-- ==========================================================================

create table if not exists public.custom_roles (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  label_bn text not null,
  label_en text,
  description_bn text,
  sort_order integer not null default 100,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists custom_role text references public.custom_roles(slug) on delete set null;

create index if not exists profiles_custom_role_idx
  on public.profiles (custom_role)
  where custom_role is not null;

alter table public.custom_roles enable row level security;

revoke all on table public.custom_roles from public, anon, authenticated;
grant select on table public.custom_roles to authenticated;
grant select, insert, update, delete on table public.custom_roles to service_role;

drop policy if exists custom_roles_read_authenticated on public.custom_roles;
create policy custom_roles_read_authenticated
  on public.custom_roles
  for select
  to authenticated
  using (true);

comment on table public.custom_roles is 'Admin-defined custom role labels; permission overrides live in public.role_permissions.';
comment on column public.profiles.custom_role is 'Optional custom role slug (public.custom_roles.slug) for non-admin team members.';
