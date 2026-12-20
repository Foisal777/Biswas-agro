-- ============================================================================
-- 41 — live chat ratings, reopen window, history cleanup & order lookup perm
-- ----------------------------------------------------------------------------
-- Adds:
--   1. Customer satisfaction rating columns on public.support_chats:
--        rating (1–5), rating_sentiment ('satisfied' | 'unsatisfied'),
--        rating_comment (<= 500 chars), rated_at
--      plus reopen tracking (reopened_count, last_reopened_at).
--   2. Partial index on closed_at for fast 20-min reopen / 30-min visibility checks.
--   3. New panel permission `orders.lookup` in public.permission_catalog and
--      updates public.role_permission_defaults() so manager (+ admin) hold it
--      by default and admins can toggle it per role in /foisal/access.
-- Safe to run more than once.
-- ============================================================================

-- 1. Rating & reopen columns on support_chats
alter table public.support_chats
  add column if not exists rating smallint check (rating is null or rating between 1 and 5),
  add column if not exists rating_sentiment text check (rating_sentiment is null or rating_sentiment in ('satisfied', 'unsatisfied')),
  add column if not exists rating_comment text check (rating_comment is null or length(rating_comment) <= 500),
  add column if not exists rated_at timestamptz,
  add column if not exists reopened_count integer not null default 0,
  add column if not exists last_reopened_at timestamptz;

create index if not exists support_chats_closed_at_idx
  on public.support_chats (closed_at desc)
  where status = 'closed';

-- 2. Register `orders.lookup` in permission_catalog
insert into public.permission_catalog (permission, group_key, group_bn, label_bn, hint_bn, is_sensitive, sort_order)
values (
  'orders.lookup',
  'service',
  'গ্রাহকসেবা',
  'অর্ডার ও গ্রাহক সার্চ',
  'ফোন নম্বর বা অর্ডার/ট্র্যাকিং আইডি দিয়ে গ্রাহক ও অর্ডারের পুরো তথ্য খোঁজা',
  false,
  35
)
on conflict (permission) do update
  set group_key    = excluded.group_key,
      group_bn     = excluded.group_bn,
      label_bn     = excluded.label_bn,
      hint_bn      = excluded.hint_bn,
      is_sensitive = excluded.is_sensitive,
      sort_order   = excluded.sort_order;

-- 3. Keep role_permission_defaults() aligned with lib/permissions.ts
--    `orders.lookup` is enabled for manager (+ admin) by default; admins can
--    grant/revoke it for staff, seller, or any custom role in /foisal/access.
create or replace function public.role_permission_defaults()
returns table (role text, permission text)
language sql
immutable
as $$
  select r.role, p.permission
    from (values ('staff'), ('manager')) as r(role)
   cross join lateral (
     select unnest(
       case r.role
         when 'staff' then array[
           'admin.access', 'dashboard.view',
           'products.read', 'products.write', 'categories.write', 'combos.write',
           'inventory.write', 'orders.read', 'content.write', 'seo.write',
           'media.write', 'reviews.moderate', 'complaints.handle', 'chats.handle',
           'customers.read', 'sellers.read', 'cams.manage', 'content.layout',
           'content.social'
         ]::text[]
         when 'manager' then array[
           'admin.access', 'dashboard.view',
           'products.read', 'products.write', 'categories.write', 'combos.write',
           'inventory.write', 'orders.read', 'content.write', 'seo.write',
           'media.write', 'reviews.moderate', 'complaints.handle', 'chats.handle',
           'customers.read', 'sellers.read', 'cams.manage', 'content.layout',
           'content.social',
           'reports.view', 'orders.write', 'orders.refund', 'orders.lookup',
           'coupons.write', 'payouts.read', 'payouts.write', 'sellers.approve',
           'premium.manage', 'team.read', 'audit.read', 'data.export'
         ]::text[]
       end
     ) as permission
   ) as p;
$$;

revoke all on function public.role_permission_defaults() from public, anon, authenticated;
grant execute on function public.role_permission_defaults() to service_role;
