-- ============================================================================
-- 42 — strict admin-only deletes, scoped subscriptions.manage & change requests
-- ----------------------------------------------------------------------------
-- Adds:
--   1. public.admin_change_requests: team members cannot permanently delete
--      records (or change restricted items) without main admin approval. They
--      submit a delete/change request here; the main admin reviews, approves,
--      or rejects it with an optional note.
--   2. New permission `subscriptions.manage` in public.permission_catalog so
--      running food subscriptions no longer piggyback on `orders.read`!
--      (Food plan pricing stays under `settings.write`.)
--   3. Tightens label/hint copy for `orders.read` and `orders.write` in
--      public.permission_catalog to reflect exact least-privilege scope.
--   4. Keeps public.role_permission_defaults() aligned with lib/permissions.ts.
-- Safe to run more than once.
-- ============================================================================

-- 1. Team -> Main Admin delete/change request queue
create table if not exists public.admin_change_requests (
  id             uuid primary key default gen_random_uuid(),
  requester_id   uuid not null references public.profiles(id) on delete cascade,
  requester_name text,
  requester_role text not null,
  request_type   text not null check (request_type in ('delete', 'change')),
  entity         text not null check (char_length(entity) between 1 and 80),
  entity_id      text check (entity_id is null or char_length(entity_id) <= 120),
  entity_label   text check (entity_label is null or char_length(entity_label) <= 200),
  reason         text not null check (char_length(reason) between 2 and 1000),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note     text check (admin_note is null or char_length(admin_note) <= 1000),
  reviewed_by    uuid references public.profiles(id) on delete set null,
  reviewed_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists admin_change_requests_status_idx
  on public.admin_change_requests (status, created_at desc);

create index if not exists admin_change_requests_requester_idx
  on public.admin_change_requests (requester_id, created_at desc);

alter table public.admin_change_requests enable row level security;

revoke all on table public.admin_change_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_change_requests to service_role;

-- 2. Register `subscriptions.manage` and clarify `orders.read` / `orders.write`
insert into public.permission_catalog (permission, group_key, group_bn, label_bn, hint_bn, is_sensitive, sort_order)
values (
  'subscriptions.manage',
  'orders',
  'অর্ডার ও পেমেন্ট',
  'সাবস্ক্রিপশন পরিচালনা',
  'কাস্টমারের চালু ফুড সাবস্ক্রিপশন দেখা ও এডিট করা (ফুড প্ল্যান নয়, ডিলিট শুধু মেইন অ্যাডমিন)',
  false,
  75
)
on conflict (permission) do update
  set group_key    = excluded.group_key,
      group_bn     = excluded.group_bn,
      label_bn     = excluded.label_bn,
      hint_bn      = excluded.hint_bn,
      is_sensitive = excluded.is_sensitive,
      sort_order   = excluded.sort_order;

update public.permission_catalog
   set hint_bn = 'শুধু অর্ডার তালিকা ও বিস্তারিত দেখা (ফুড প্ল্যান, সাবস্ক্রিপশন বা কুপন নয়)'
 where permission = 'orders.read';

update public.permission_catalog
   set hint_bn = 'অর্ডারের ডেলিভারি স্টেটাস বদলানো (গৃহীত/প্যাকিং/ডেলিভারির পথে/সম্পন্ন) — বাতিল, পেমেন্ট বা ডিলিট নয়'
 where permission = 'orders.write';

-- 3. Align role_permission_defaults() with lib/permissions.ts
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
           'subscriptions.manage',
           'coupons.write', 'payouts.read', 'payouts.write', 'sellers.approve',
           'premium.manage', 'team.read', 'audit.read', 'data.export'
         ]::text[]
       end
     ) as permission
   ) as p;
$$;

revoke all on function public.role_permission_defaults() from public, anon, authenticated;
grant execute on function public.role_permission_defaults() to service_role;
