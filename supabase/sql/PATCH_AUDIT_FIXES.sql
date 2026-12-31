-- ============================================================================
-- PATCH_AUDIT_FIXES.sql — run this ONE file in Supabase SQL Editor (live DB)
-- ============================================================================
-- Security audit fixes, 2026-12-31. Same content as ALL_IN_ONE.sql sections
-- 65–69, for a database that is already set up. Idempotent: safe to run more
-- than once. Data changes it makes (all reversible, nothing deleted):
--   • marks existing e-mail-signup accounts email_unverified (see section 66)
--   • hides duplicate published site testimonials, keeping each user's newest
--   • detaches duplicate free-trial rows so each account keeps only its first
-- ============================================================================

-- ############################################################################
-- ## SECTION 65 — 65_shared_rate_limit.sql
-- ############################################################################
-- Security audit fixes (2026-12-31). Postgres-backed rate limiter shared by every server instance.
-- Idempotent: safe to re-run.

-- Shared rate limiter. The app's old limiter lived in each serverless
-- instance's memory, so every cold start / parallel instance had its own
-- counter. This one counts in Postgres, so all instances share it.
create table if not exists public.rate_limit_hits (
  key        text primary key,
  count      integer not null default 0,
  reset_at   timestamptz not null
);
alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from public, anon, authenticated;

create or replace function public.rate_limit_hit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_reset timestamptz;
begin
  insert into public.rate_limit_hits as r (key, count, reset_at)
  values (left(p_key, 200), 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key) do update
    set count    = case when r.reset_at < now() then 1 else r.count + 1 end,
        reset_at = case when r.reset_at < now() then now() + make_interval(secs => p_window_seconds) else r.reset_at end
  returning r.count, r.reset_at into v_count, v_reset;

  -- Opportunistic cleanup so the table never grows without bound.
  if random() < 0.01 then
    delete from public.rate_limit_hits where reset_at < now() - interval '1 hour';
  end if;

  return jsonb_build_object(
    'ok', v_count <= p_limit,
    'remaining', greatest(p_limit - v_count, 0),
    'retry_after', greatest(ceil(extract(epoch from (v_reset - now())))::int, 0)
  );
end;
$$;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;


-- ############################################################################
-- ## SECTION 66 — 66_auth_hardening.sql
-- ############################################################################
-- Security audit fixes (2026-12-31). Auth: email lookup RPC, email_unverified backfill (Google login takeover guard).
-- Idempotent: safe to re-run.

-- ============================================================================
-- 10_auth.sql — authentication fixes from audit part 1 (F1, F8)
-- Idempotent: safe to run more than once.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- F8: one indexed lookup instead of paging auth.admin.listUsers() 10 x 200.
-- Used by app/api/auth/login/route.ts to find the legacy unconfirmed account
-- it is about to confirm (after Supabase has already checked the password).
-- GoTrue stores e-mails lower-cased, so the plain equality can use the
-- users_email_partial_key index.
-- ---------------------------------------------------------------------------
create or replace function public.auth_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = auth, pg_temp
as $$
  select u.id
    from auth.users u
   where u.email = lower(trim(p_email))
   order by u.created_at
   limit 1;
$$;

revoke all on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;

-- ---------------------------------------------------------------------------
-- F1: mark every existing e-mail-signup account as "address not proven".
-- /api/auth/email-signup created these with email_confirm = true and no inbox
-- proof (user_metadata.signup_channel = 'email' is written only by that
-- route). New signups get the flag from the route itself.
--
-- Effect: the next time such a user signs in with Google/Facebook on the same
-- address, /auth/callback replaces the password with a random one, signs out
-- every other session and leaves an in-app notification; the user sets a new
-- password from /account/profile. A completed password-reset link or a
-- confirmed e-mail change clears the flag instead. Only rows that do not
-- have the key yet are touched, so a cleared flag (false) is never re-set.
-- The flag reaches the user's JWT on the next token refresh; the server code
-- reads it from auth.getUser(), which is always current.
-- ---------------------------------------------------------------------------
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('email_unverified', true)
 where raw_user_meta_data ->> 'signup_channel' = 'email'
   and not (coalesce(raw_app_meta_data, '{}'::jsonb) ? 'email_unverified');


-- ############################################################################
-- ## SECTION 67 — 67_admin_hardening.sql
-- ############################################################################
-- Security audit fixes (2026-12-31). Admin: custom-role permissions, seller payments reset RPC.
-- Idempotent: safe to re-run.

-- ==========================================================================
-- 20_admin.sql — admin panel fixes from audit part 2 (/foisal, app/api/foisal)
-- --------------------------------------------------------------------------
--   F2  role_permissions accepts `seller` and admin-defined custom roles
--       (constraint + role_permissions_set / role_permissions_reset)
--   F6  seller_payments_reset(): one transaction, admin-only, refuses to touch
--       any order that is live, paid, refunded or waiting for a refund
--
-- Idempotent: safe to run more than once. Requires the objects created by
-- ALL_IN_ONE.sql (role_permissions, custom_roles, permission_catalog,
-- role_permission_defaults(), role_permissions_effective(),
-- is_service_request(), orders/sub_orders/order_items/seller_payouts).
-- ==========================================================================


-- ==========================================================================
-- F2.1  Which role keys may hold rows in role_permissions?
--       staff, manager, seller, or any slug present in public.custom_roles.
--       Never admin (always everything), customer or premium.
-- ==========================================================================
create or replace function public.role_permissions_role_ok(p_role text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_role is not null
     and p_role ~ '^[a-z][a-z0-9_]{1,31}$'
     and p_role not in ('admin', 'customer', 'premium')
     and (
       p_role in ('staff', 'manager', 'seller')
       or exists (select 1 from public.custom_roles c where c.slug = p_role)
     );
$$;

revoke all on function public.role_permissions_role_ok(text) from public, anon, authenticated;
grant execute on function public.role_permissions_role_ok(text) to service_role;


-- ==========================================================================
-- F2.2  Constraint: the old inline check only allowed ('staff', 'manager'),
--       so every save for `seller` or a custom role failed. The static part
--       (shape of the slug, never admin) stays a CHECK; "is it a real custom
--       role" needs another table, so a trigger enforces it.
-- ==========================================================================
alter table public.role_permissions
  drop constraint if exists role_permissions_role_check;

alter table public.role_permissions
  drop constraint if exists role_permissions_role_slug_check;

alter table public.role_permissions
  add constraint role_permissions_role_slug_check
  check (
    role ~ '^[a-z][a-z0-9_]{1,31}$'
    and role not in ('admin', 'customer', 'premium')
  );

create or replace function public.role_permissions_validate_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.role_permissions_role_ok(new.role) then
    raise exception 'PERMISSION_BAD_ROLE:%', coalesce(new.role, '(null)');
  end if;
  return new;
end;
$$;

revoke all on function public.role_permissions_validate_role() from public, anon, authenticated;

drop trigger if exists trg_role_permissions_validate_role on public.role_permissions;
create trigger trg_role_permissions_validate_role
  before insert or update of role on public.role_permissions
  for each row execute function public.role_permissions_validate_role();

-- A deleted custom role takes its grants with it (the route also deletes them;
-- this covers deletes from SQL / Studio).
create or replace function public.custom_roles_cleanup_permissions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.role_permissions where role = old.slug;
  return old;
end;
$$;

revoke all on function public.custom_roles_cleanup_permissions() from public, anon, authenticated;

drop trigger if exists trg_custom_roles_cleanup_permissions on public.custom_roles;
create trigger trg_custom_roles_cleanup_permissions
  after delete on public.custom_roles
  for each row execute function public.custom_roles_cleanup_permissions();


-- ==========================================================================
-- F2.3  role_permissions_set() — latest definition (ALL_IN_ONE.sql section 6,
--       the only one), re-created with the role check widened.
-- ==========================================================================
create or replace function public.role_permissions_set(
  p_role     text,
  p_grants   text[] default '{}',
  p_revokes  text[] default '{}',
  p_actor    uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_role text;
  v_effective  text[];
  v_unknown    text[];
  v_saved      integer := 0;
begin
  if not public.is_service_request() then
    raise exception 'PERMISSION_FORBIDDEN' using
      hint = 'role_permissions_set() may only be called by the server (service role).';
  end if;

  /* admin রোল কখনো বদলানো যায় না। staff, manager, seller আর custom_roles-এ
     থাকা যেকোনো রোল চলবে — বাকি সব এখানেই থামবে। */
  if not public.role_permissions_role_ok(p_role) then
    raise exception 'PERMISSION_BAD_ROLE:%', coalesce(p_role, '(null)');
  end if;

  if p_actor is null then
    raise exception 'PERMISSION_NO_ACTOR';
  end if;

  select role into v_actor_role from public.profiles where id = p_actor;
  if v_actor_role is distinct from 'admin' then
    raise exception 'PERMISSION_ADMIN_ONLY';
  end if;

  select array_agg(x) into v_unknown
    from unnest(p_grants || p_revokes) x
   where x not in (select permission from public.permission_catalog);
  if v_unknown is not null then
    raise exception 'PERMISSION_UNKNOWN:%', array_to_string(v_unknown, ',');
  end if;

  select array_agg(x) into v_unknown
    from (select unnest(p_grants) intersect select unnest(p_revokes)) x;
  if v_unknown is not null then
    raise exception 'PERMISSION_CONFLICT:%', array_to_string(v_unknown, ',');
  end if;

  delete from public.role_permissions where role = p_role;

  insert into public.role_permissions (role, permission, is_granted, updated_by, updated_at)
  select p_role, g, true, p_actor, now()
    from unnest(p_grants) g
   where g not in (select permission from public.role_permission_defaults() d
                    where d.role = p_role)
  on conflict (role, permission) do update
    set is_granted = true, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  get diagnostics v_saved = row_count;

  insert into public.role_permissions (role, permission, is_granted, updated_by, updated_at)
  select p_role, r, false, p_actor, now()
    from unnest(p_revokes) r
   where r in (select permission from public.role_permission_defaults() d
                where d.role = p_role)
  on conflict (role, permission) do update
    set is_granted = false, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  v_effective := public.role_permissions_effective(p_role);

  return jsonb_build_object(
    'ok', true,
    'role', p_role,
    'effective', to_jsonb(v_effective),
    'count', coalesce(array_length(v_effective, 1), 0)
  );
end;
$$;

comment on function public.role_permissions_set(text, text[], text[], uuid) is
  'The only writer of role_permissions. Service-role only, and the actor must really be an admin. Accepts staff, manager, seller and custom_roles slugs; never admin.';

revoke all on function public.role_permissions_set(text, text[], text[], uuid)
  from public, anon, authenticated;
grant execute on function public.role_permissions_set(text, text[], text[], uuid)
  to service_role;


-- ==========================================================================
-- F2.4  role_permissions_reset() — latest definition (section 7), same widening.
-- ==========================================================================
create or replace function public.role_permissions_reset(
  p_role text,
  p_actor uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_role text;
begin
  if not public.is_service_request() then
    raise exception 'PERMISSION_FORBIDDEN';
  end if;
  if not public.role_permissions_role_ok(p_role) then
    raise exception 'PERMISSION_BAD_ROLE:%', coalesce(p_role, '(null)');
  end if;

  select role into v_actor_role from public.profiles where id = p_actor;
  if v_actor_role is distinct from 'admin' then
    raise exception 'PERMISSION_ADMIN_ONLY';
  end if;

  delete from public.role_permissions where role = p_role;

  return jsonb_build_object(
    'ok', true,
    'role', p_role,
    'effective', to_jsonb(public.role_permissions_effective(p_role))
  );
end;
$$;

revoke all on function public.role_permissions_reset(text, uuid)
  from public, anon, authenticated;
grant execute on function public.role_permissions_reset(text, uuid) to service_role;


-- ==========================================================================
-- F6  seller_payments_reset() — replaces the multi-request reset in
--     app/api/foisal/seller-payments DELETE.
--
--     The old route deleted the seller's order_items / sub_orders from EVERY
--     order (delivered and paid ones included), then zeroed or re-totalled the
--     customer orders directly — no stock, coupon, wallet or refund handling,
--     and a mid-way failure left half the rows gone.
--
--     Now, in one transaction:
--       • admin only (actor checked here, service role only)
--       • every order holding this seller's items is locked FOR UPDATE
--       • if ANY of them is still live (not cancelled), was paid / refunded,
--         or has a refund pending, nothing is touched and
--         SELLER_RESET_BLOCKED:<order numbers> is raised. Those orders must
--         go through the normal cancel / refund / order-delete path first —
--         otherwise deleting payout rows next to real sales would show the
--         seller as owed money that was already paid.
--       • otherwise payouts, sub_orders and their order_items are deleted and
--         the (already cancelled, unpaid) orders are re-totalled.
-- ==========================================================================
create or replace function public.seller_payments_reset(
  p_seller uuid,
  p_actor  uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_role text;
  v_order_ids  uuid[];
  v_blocked    text[];
  v_payouts    integer := 0;
  v_items      integer := 0;
  v_subs       integer := 0;
  v_retotalled text[] := '{}';
  v_emptied    text[] := '{}';
  r            record;
  v_subtotal   numeric(12, 2);
  v_left       integer;
begin
  if not public.is_service_request() then
    raise exception 'PERMISSION_FORBIDDEN';
  end if;

  select role into v_actor_role from public.profiles where id = p_actor;
  if v_actor_role is distinct from 'admin' then
    raise exception 'PERMISSION_ADMIN_ONLY';
  end if;

  perform 1 from public.sellers where id = p_seller for update;
  if not found then
    raise exception 'SELLER_NOT_FOUND';
  end if;

  select coalesce(array_agg(distinct s.order_id), '{}')
    into v_order_ids
    from public.sub_orders s
   where s.seller_id = p_seller;

  -- Lock the customer orders before deciding anything about them.
  perform 1 from public.orders o where o.id = any (v_order_ids) for update;

  select array_agg(o.order_no order by o.created_at desc)
    into v_blocked
    from public.orders o
   where o.id = any (v_order_ids)
     and (
       o.status::text <> 'cancelled'
       or o.payment_status::text in ('paid', 'refunded')
       or coalesce(o.refund_status, '') = 'pending'
     );

  if v_blocked is not null then
    raise exception 'SELLER_RESET_BLOCKED:%', array_to_string(v_blocked[1:20], ',');
  end if;

  delete from public.seller_payouts where seller_id = p_seller;
  get diagnostics v_payouts = row_count;

  delete from public.order_items
   where sub_order_id in (select id from public.sub_orders where seller_id = p_seller);
  get diagnostics v_items = row_count;

  delete from public.sub_orders where seller_id = p_seller;
  get diagnostics v_subs = row_count;

  for r in
    select o.id, o.order_no, o.delivery_charge, o.discount
      from public.orders o
     where o.id = any (v_order_ids)
  loop
    select count(*), coalesce(sum(i.price * i.quantity), 0)
      into v_left, v_subtotal
      from public.order_items i
     where i.order_id = r.id;

    if v_left = 0 then
      update public.orders
         set subtotal = 0,
             total = 0,
             cancel_reason = coalesce(cancel_reason, 'সেলারের পেমেন্ট রেকর্ড অ্যাডমিন রিসেট করেছেন'),
             updated_at = now()
       where id = r.id;
      v_emptied := v_emptied || r.order_no;
    else
      update public.orders
         set subtotal = round(v_subtotal, 2),
             total = greatest(0, round(v_subtotal + coalesce(r.delivery_charge, 0) - coalesce(r.discount, 0), 2)),
             updated_at = now()
       where id = r.id;
      v_retotalled := v_retotalled || r.order_no;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'seller_payouts', v_payouts,
    'order_items', v_items,
    'sub_orders', v_subs,
    'retotalled_orders', to_jsonb(v_retotalled),
    'emptied_orders', to_jsonb(v_emptied)
  );
end;
$$;

comment on function public.seller_payments_reset(uuid, uuid) is
  'Admin-only, single-transaction reset of one seller''s payouts and sub-orders. Refuses (SELLER_RESET_BLOCKED) while any affected customer order is live, paid, refunded or awaiting a refund.';

revoke all on function public.seller_payments_reset(uuid, uuid) from public, anon, authenticated;
grant execute on function public.seller_payments_reset(uuid, uuid) to service_role;


-- ############################################################################
-- ## SECTION 68 — 68_commerce_hardening.sql
-- ############################################################################
-- Security audit fixes (2026-12-31). Commerce: coupon lock + guest phone limit, referral window/cycle, one testimonial per user.
-- Idempotent: safe to re-run.

-- ============================================================================
-- 30_commerce.sql — commerce / money-flow fixes (audit part 3)
-- ----------------------------------------------------------------------------
-- Idempotent: every statement is CREATE OR REPLACE / IF NOT EXISTS / guarded.
-- Run after ALL_IN_ONE.sql (and after 00_core_rate_limit.sql).
--
--   finding 2  coupon race: place_order() locks the coupon row FOR UPDATE and
--              the used_count increment re-checks usage_limit.
--   finding 3  guest per-user limit: coupon_redemptions.phone_key + the
--              3-argument coupon_refusal(coupon, user, phone).
--   finding 5  referral: referral_claim_refusal() (7-day window, no delivered
--              order yet, no A<->B cycle), used by apply_referral(), by
--              place_order()'s influencer attach, and by a trigger on
--              profiles.referred_by that covers the direct-update paths.
--   finding 6  one site-wide testimonial per user (partial unique index).
--
-- place_order() below is the LATEST definition from ALL_IN_ONE.sql (the
-- section-25 body at line ~5271, which already carries the section-57
-- order-total wallet cap), with the section-29 ORDER_FORBIDDEN guard written
-- in directly, and only the edits marked "30_commerce". Generated by
-- audit/tools/gen_30_commerce.py so the copy is verbatim.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. phone key: "+880 1712-345678", "8801712345678", "01712345678" → same key
-- ---------------------------------------------------------------------------
create or replace function public.commerce_phone_key(p_phone text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if v like '880%' and length(v) = 13 then
    v := '0' || substr(v, 4);
  elsif v like '88%' and length(v) = 12 then
    v := '0' || substr(v, 3);
  end if;
  if length(v) < 10 then
    return null;
  end if;
  return v;
end;
$$;

revoke all on function public.commerce_phone_key(text) from public, anon, authenticated;
grant execute on function public.commerce_phone_key(text) to service_role;


-- ---------------------------------------------------------------------------
-- 2. coupon_redemptions.phone_key (+ backfill from the orders' phone)
-- ---------------------------------------------------------------------------
alter table public.coupon_redemptions
  add column if not exists phone_key text;

update public.coupon_redemptions r
   set phone_key = public.commerce_phone_key(o.customer_phone)
  from public.orders o
 where o.id = r.order_id
   and r.phone_key is null
   and public.commerce_phone_key(o.customer_phone) is not null;

create index if not exists coupon_redemptions_coupon_phone
  on public.coupon_redemptions (coupon_id, phone_key)
  where phone_key is not null;


-- ---------------------------------------------------------------------------
-- 3. coupon_refusal(coupon, user, phone)
-- ---------------------------------------------------------------------------
-- Same rules as the 2-argument coupon_refusal() (left unchanged for the
-- validator), except the per-customer count: a redemption counts against
-- this checkout when it was made by the same account OR with the same
-- normalised phone. per_user_limit semantics are unchanged (NULL or 0 means
-- no per-customer cap).
create or replace function public.coupon_refusal(p_coupon uuid, p_user uuid, p_phone text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.coupons%rowtype;
  v_used integer;
  v_key text := public.commerce_phone_key(p_phone);
begin
  select * into v from public.coupons where id = p_coupon;
  if not found or not v.is_active then return 'COUPON_INVALID'; end if;
  if v.starts_at is not null and v.starts_at > now() then return 'COUPON_INVALID'; end if;
  if v.expires_at is not null and v.expires_at < now() then return 'COUPON_INVALID'; end if;
  if v.usage_limit is not null and coalesce(v.used_count, 0) >= v.usage_limit then
    return 'COUPON_INVALID';
  end if;

  -- influencer codes are open (see coupon_allows_user); only `assigned` is a list
  if coalesce(v.audience, 'all') = 'assigned' then
    if p_user is null then return 'COUPON_NOT_FOR_USER'; end if;
    if not exists (
      select 1 from public.coupon_audiences where coupon_id = v.id and user_id = p_user
    ) and coalesce(v.funder_user_id, '00000000-0000-0000-0000-000000000000'::uuid) <> p_user then
      return 'COUPON_NOT_FOR_USER';
    end if;
  end if;

  if (p_user is not null or v_key is not null) and coalesce(v.per_user_limit, 1) > 0 then
    select count(*) into v_used
      from public.coupon_redemptions
     where coupon_id = v.id
       and ((p_user is not null and user_id = p_user)
            or (v_key is not null and phone_key = v_key));
    if v_used >= v.per_user_limit then
      return case when p_user is null then 'COUPON_USED_BY_PHONE' else 'COUPON_USED_BY_USER' end;
    end if;
  end if;

  return 'OK';
end;
$$;

revoke all on function public.coupon_refusal(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.coupon_refusal(uuid, uuid, text) to service_role;


-- ---------------------------------------------------------------------------
-- 4. referral rules
-- ---------------------------------------------------------------------------
-- 'OK' or the refusal code. Window: site_settings.referral.claim_window_days
-- (default 7) days from account creation, and only before the account's first
-- delivered order. A 2-cycle (the inviter was referred by this account) is
-- refused, as is self-referral.
create or replace function public.referral_claim_refusal(p_user uuid, p_inviter uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_created timestamptz;
  v_days numeric;
begin
  if p_user is null or p_inviter is null or p_user = p_inviter then
    return 'REFERRAL_INVALID';
  end if;

  select created_at into v_created from public.profiles where id = p_user;
  if not found then
    return 'USER_NOT_FOUND';
  end if;

  v_days := coalesce(
    (select nullif(value ->> 'claim_window_days', '')::numeric
       from public.site_settings where key = 'referral'),
    7
  );
  if v_created < now() - make_interval(secs => greatest(v_days, 0) * 86400) then
    return 'REFERRAL_WINDOW_CLOSED';
  end if;

  if exists (
    select 1 from public.orders
     where user_id = p_user and status = 'delivered'
  ) then
    return 'REFERRAL_WINDOW_CLOSED';
  end if;

  if exists (
    select 1 from public.profiles
     where id = p_inviter and referred_by = p_user
  ) then
    return 'REFERRAL_CYCLE';
  end if;

  return 'OK';
end;
$$;

revoke all on function public.referral_claim_refusal(uuid, uuid) from public, anon, authenticated;
grant execute on function public.referral_claim_refusal(uuid, uuid) to service_role;

-- The app attaches a referrer from several places, some by a direct
-- `update profiles set referred_by = …` (resolve_ref paths in /api/referral,
-- lib/referral-claim.ts, admin assign). The trigger makes the rule hold for
-- all of them. An admin override is possible only through
-- admin_assign_referrer() below (transaction-local setting).
create or replace function public.guard_referral_claim()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_refusal text;
begin
  if old.referred_by is null
     and new.referred_by is not null
     and coalesce(current_setting('app.referral_override', true), '') <> 'on' then
    v_refusal := public.referral_claim_refusal(new.id, new.referred_by);
    if v_refusal <> 'OK' then
      raise exception '%', v_refusal;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_referral_claim() from public, anon, authenticated;

drop trigger if exists trg_guard_referral_claim on public.profiles;
create trigger trg_guard_referral_claim
  before update of referred_by on public.profiles
  for each row execute function public.guard_referral_claim();

-- Staff-side assignment that is allowed outside the window (still no self,
-- still no 2-cycle). Service-role only; the admin route must check the
-- caller's permission before calling it.
create or replace function public.admin_assign_referrer(p_user uuid, p_inviter uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rows integer;
begin
  if p_user is null or p_inviter is null or p_user = p_inviter then
    raise exception 'REFERRAL_INVALID';
  end if;
  if exists (select 1 from public.profiles where id = p_inviter and referred_by = p_user) then
    raise exception 'REFERRAL_CYCLE';
  end if;

  perform set_config('app.referral_override', 'on', true);
  update public.profiles
     set referred_by = p_inviter, referred_at = now(), updated_at = now()
   where id = p_user
     and referred_by is null;
  get diagnostics v_rows = row_count;
  perform set_config('app.referral_override', 'off', true);
  return v_rows > 0;
end;
$$;

revoke all on function public.admin_assign_referrer(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_assign_referrer(uuid, uuid) to service_role;

-- apply_referral(): latest definition (section 29, ALL_IN_ONE ~7124) plus the
-- referral_claim_refusal() check. Grants are re-stated as in section 29.
create or replace function public.apply_referral(p_user uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inviter uuid;
  v_me public.profiles%rowtype;
  v_refusal text;
begin
  if p_user is null then
    raise exception 'USER_NOT_FOUND';
  end if;

  if not public.is_service_request() and p_user is distinct from (select auth.uid()) then
    raise exception 'REFERRAL_FORBIDDEN';
  end if;

  select * into v_me from public.profiles where id = p_user;
  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_me.referred_by is not null then
    raise exception 'ALREADY_REFERRED';
  end if;

  select id into v_inviter from public.profiles
   where upper(referral_code) = upper(trim(p_code)) and id <> p_user
   limit 1;

  if v_inviter is null then
    raise exception 'REFERRAL_INVALID';
  end if;

  -- 30_commerce: claim window, first-delivered-order and 2-cycle rules
  v_refusal := public.referral_claim_refusal(p_user, v_inviter);
  if v_refusal <> 'OK' then
    raise exception '%', v_refusal;
  end if;

  update public.profiles
     set referred_by = v_inviter, referred_at = now(), updated_at = now()
   where id = p_user;

  return jsonb_build_object('ok', true, 'inviter', v_inviter);
end;
$$;

revoke execute on function public.apply_referral(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_referral(uuid, text) to service_role;


-- ---------------------------------------------------------------------------
-- 5. one site-wide testimonial (product_id is null) per user
-- ---------------------------------------------------------------------------
-- Existing duplicates would make the unique index fail, so every published
-- testimonial except the newest per user is hidden first (reversible from the
-- admin review list; the index only covers published rows, so hidden extras
-- can stay). The API refuses a second testimonial in any status.
update public.reviews r
   set status = 'hidden',
       hidden_reason = coalesce(r.hidden_reason, 'একাধিক মতামত — শুধু সর্বশেষটি দেখানো হচ্ছে'),
       updated_at = now()
 where r.product_id is null
   and r.user_id is not null
   and r.status = 'published'
   and exists (
     select 1 from public.reviews newer
      where newer.user_id = r.user_id
        and newer.product_id is null
        and newer.status = 'published'
        and (newer.created_at, newer.id) > (r.created_at, r.id)
   );

create unique index if not exists reviews_one_testimonial_per_user
  on public.reviews (user_id)
  where product_id is null and user_id is not null and status = 'published';


-- ---------------------------------------------------------------------------
-- 6. place_order() — latest definition + 30_commerce edits
-- ---------------------------------------------------------------------------
create or replace function public.place_order(
  p_user uuid,
  p_customer jsonb,
  p_items jsonb,
  p_payment_method text default 'cod',
  p_coupon text default null,
  p_wallet numeric default 0,
  /* Server-issued combo-builder tokens. A token is the ONLY proof that a line
     came from the builder (or from reordering a saved combo); the browser can
     neither invent one nor widen one. See SECTION 63. */
  p_bundles text[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_lines jsonb := '[]'::jsonb;
  v_item jsonb;
  v_product public.products%rowtype;
  v_combo public.combos%rowtype;
  v_qty integer;
  v_price numeric;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_delivery numeric := 0;
  v_total numeric := 0;
  v_has_combo boolean := false;
  v_line jsonb;
  v_seller uuid;
  v_seller_pct numeric;
  v_group record;
  v_sub_no text;
  v_sub_map jsonb := '{}'::jsonb;
  v_order_id uuid;
  v_order_no text;
  v_method public.payment_methods%rowtype;
  v_coupon public.coupons%rowtype;
  v_have_coupon boolean := false;
  v_refusal   text;
  v_zone public.delivery_charges%rowtype;
  v_scope text;
  v_settings jsonb;
  v_free_over numeric;
  v_eta text := '২-৩ দিন';
  v_admin record;
  v_status public.payment_status := 'pending';
  v_customer jsonb := coalesce(p_customer, '{}'::jsonb);
  v_method_code text := lower(coalesce(nullif(p_payment_method, ''), 'cod'));
  v_remaining integer;
  v_ref jsonb;
  v_wallet_pct numeric;
  v_wallet_use numeric := 0;
  v_wallet_balance numeric := 0;
  v_method_floor numeric := 0;
  v_qty_total integer := 0;
  v_bundle numeric := 0;
  v_bundle_pct integer := 0;
  v_bundle_qty integer := 0;
  v_bundle_base numeric := 0;
  /* `combo_bundles` lives in SECTION 63, after this function is compiled, so
     the row is read through plain variables — %rowtype would resolve now and
     fail on a fresh database. */
  v_bundle_lines jsonb;
  v_bl jsonb;
  v_token text;
  v_pid text;
  v_allow integer;
  v_have integer;
  v_take integer;
  v_unit numeric;
  v_token_take integer;
  v_claimed jsonb := '{}'::jsonb;
  v_used_tokens text[] := '{}';
  -- 30_commerce: normalised order phone for the per-customer coupon count
  v_phone_key text;
begin
  -- ---- authorization (29_security_hardening.sql) ------------------------
  -- A browser may only place an order for ITSELF. Before this, p_user was
  -- trusted verbatim, so an authenticated caller could spend another
  -- customer's wallet balance by passing their id.
  if not public.is_service_request() then
    if p_user is not null and p_user is distinct from auth.uid() then
      raise exception 'ORDER_FORBIDDEN';
    end if;
  end if;

  -- the app posts `phone` too; older callers posted only that — accept both
  v_customer := v_customer || jsonb_build_object(
    'customer_phone',
    coalesce(nullif(v_customer ->> 'customer_phone', ''), v_customer ->> 'phone', '')
  );

  -- -------------------------------------------------------------- customer --
  if nullif(trim(coalesce(v_customer ->> 'customer_name', '')), '') is null
     or nullif(trim(coalesce(v_customer ->> 'customer_phone', '')), '') is null
     or nullif(trim(coalesce(v_customer ->> 'address', '')), '') is null then
    raise exception 'CUSTOMER_INCOMPLETE';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'CART_EMPTY';
  end if;

  /* The payment method must exist AND be enabled. `v_method` is later written
     to orders.payment_method — a NOT NULL column — so this lookup is not
     cosmetic: without it a valid cart dies on a raw constraint error. */
  select * into v_method from public.payment_methods
   where lower(code) = v_method_code and is_active
   limit 1;
  if not found then
    raise exception 'PAYMENT_METHOD_UNAVAILABLE';
  end if;

  -- ------------------------------------------------------------------ lines --
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_qty := greatest(1, least(99, coalesce((v_item ->> 'quantity')::int, 1)));

    if (v_item ->> 'kind') = 'combo' then
      select * into v_combo from public.combos
       where id = nullif(v_item ->> 'id', '')::uuid and is_active
       limit 1;
      if not found then
        raise exception 'COMBO_UNAVAILABLE:%', coalesce(v_item ->> 'name', '');
      end if;
      v_price := v_combo.price;
      v_subtotal := v_subtotal + v_price * v_qty;
      v_has_combo := true;
      v_lines := v_lines || jsonb_build_object(
        'combo_id', v_combo.id, 'product_id', null, 'seller_id', null,
        'name_bn', v_combo.name_bn, 'unit', 'প্যাকেজ',
        'price', v_price, 'quantity', v_qty, 'image', v_combo.image
      );
    else
      -- guarded stock reservation
      update public.products
         set stock = stock - v_qty
       where id = nullif(v_item ->> 'id', '')::uuid
         and is_active and stock >= v_qty
       returning * into v_product;

      if not found then
        if exists (select 1 from public.products where id = nullif(v_item ->> 'id', '')::uuid) then
          raise exception 'OUT_OF_STOCK:%', coalesce(v_item ->> 'name', '');
        end if;
        raise exception 'PRODUCT_UNAVAILABLE:%', coalesce(v_item ->> 'name', '');
      end if;

      v_price := v_product.price;
      v_subtotal := v_subtotal + v_price * v_qty;
      select seller_id into v_seller from public.products where id = v_product.id;
      v_lines := v_lines || jsonb_build_object(
        'combo_id', null, 'product_id', v_product.id, 'seller_id', v_seller,
        'name_bn', v_product.name_bn, 'unit', v_product.unit,
        'price', v_price, 'quantity', v_qty, 'image', v_product.image
      );
    end if;
  end loop;

  if jsonb_array_length(v_lines) = 0 then
    raise exception 'CART_EMPTY';
  end if;

  -- ---------------------------------------------------------------- coupon ---
  if nullif(trim(coalesce(p_coupon, '')), '') is not null then
    /* 30_commerce: FOR UPDATE. Two checkouts with the same code used to read
       the coupon at the same time, both pass the per-user / usage_limit
       checks, and both commit. With the row lock the second one waits, and
       coupon_refusal() below then sees the first one's redemption. */
    select * into v_coupon from public.coupons
     where upper(code) = upper(trim(p_coupon))
     limit 1
       for update;

    if not found then
      raise exception 'COUPON_INVALID';
    end if;

    -- One code, one reason. coupon_refusal() is the same function the
    -- validator uses, so the browser and the transaction agree.
    /* 30_commerce: the 3-argument form also counts redemptions by the
       normalised order phone, so a guest (p_user null) is held to
       per_user_limit too, and signing out no longer resets the count. */
    v_phone_key := public.commerce_phone_key(v_customer ->> 'customer_phone');
    v_refusal := public.coupon_refusal(v_coupon.id, p_user, v_customer ->> 'customer_phone');
    if v_refusal <> 'OK' then
      raise exception '%', v_refusal;
    end if;

    if v_subtotal < v_coupon.min_order then
      raise exception 'COUPON_MIN_ORDER:%', v_coupon.min_order;
    end if;

    v_have_coupon := true;

    /* THE LINK BETWEEN THE TWO: an influencer's coupon and an influencer's
       referral are two different things, but a customer who pays with the
       influencer's code IS a customer the influencer brought. So the first
       time the code is used by a signed-in account that has no referrer yet,
       that account is attached to the influencer — and every later order pays
       them commission (see credit_referral). A customer who came through
       someone else's referral link keeps that referrer; nothing is overwritten. */
    if p_user is not null
       and v_coupon.audience = 'influencer'
       and coalesce(v_coupon.funder_user_id, p_user) <> p_user
       /* 30_commerce: same window / no-cycle rule as apply_referral(); an
          older account still gets the discount, it just is not attached. */
       and public.referral_claim_refusal(p_user, v_coupon.funder_user_id) = 'OK' then
      update public.profiles
         set referred_by = v_coupon.funder_user_id,
             referred_at = now(),
             updated_at  = now()
       where id = p_user
         and referred_by is null;
    end if;

    if v_coupon.type = 'percent' then
      v_discount := round(v_subtotal * v_coupon.value / 100.0, 2);
      if v_coupon.max_discount is not null then
        v_discount := least(v_discount, v_coupon.max_discount);
      end if;
    else
      v_discount := least(v_coupon.value, v_subtotal);
    end if;
  end if;

  -- -------------------------------------------------------------- delivery ---
  select value into v_settings from public.site_settings where key = 'delivery';
  v_settings := coalesce(v_settings, '{}'::jsonb);

  if v_has_combo and coalesce((v_settings ->> 'combo_free_delivery')::boolean, true) then
    v_delivery := 0;
    v_eta := '১ দিন';
  else
    select * into v_zone from public.delivery_charges
     where is_active and (district = trim(coalesce(v_customer ->> 'district', '')))
     limit 1;

    if v_zone.id is not null and v_zone.scope in ('inside_dhaka', 'outside_dhaka') then
      v_scope := v_zone.scope;
    else
      v_scope := case when trim(coalesce(v_customer ->> 'division', '')) = 'ঢাকা' then 'inside_dhaka' else 'outside_dhaka' end;
    end if;

    -- Authoritative free-delivery threshold:
    -- site_settings.delivery.free_over (default ৳2,000) is the store-wide promise;
    -- never charge delivery at or above it, even if a seeded district row has a higher free_over.
    -- If a district row has an explicit LOWER free_over, honour the more generous lower threshold.
    v_free_over := least(
      coalesce((v_settings ->> 'free_over')::numeric, 2000),
      coalesce(v_zone.free_over, 999999999)
    );
    if v_free_over < 0 then
      v_free_over := 0;
    end if;
    v_eta := coalesce(v_zone.eta_days, case when v_scope = 'inside_dhaka' then 'আজকের মধ্যে' else '২-৩ দিন' end);

    if v_subtotal >= v_free_over then
      v_delivery := 0;
    elsif v_zone.id is not null then
      v_delivery := v_zone.charge;
    elsif v_scope = 'inside_dhaka' then
      v_delivery := coalesce((v_settings ->> 'inside_dhaka')::numeric, 60);
    else
      v_delivery := coalesce((v_settings ->> 'outside_dhaka')::numeric, 120);
    end if;
  end if;

  /* ---- bundle (combo-builder) discount — ELIGIBLE LINES ONLY ----------
     The combo builder promises a tier: 5% from 4 items, 8% from 7 items, never
     more than ৳300. That promise belongs to the items the builder produced —
     not to any cart that happens to hold four things. The first version of
     this counted the whole cart, so four packets of rice picked up in the
     normal shop flow also got the combo price: a permanent, unearned discount
     that nobody promised.

     How eligibility is proven without trusting the browser:
       • the builder (and the saved-combo reorder) asks the SERVER to price the
         selection; that call writes a `combo_bundles` row and returns an
         unguessable token,
       • the cart carries those tokens to checkout,
       • here each token is re-read from its own row, FOR UPDATE, so a row
         can be spent by exactly one order even when two checkouts race; its
         stored lines say exactly which products and how many are covered.
     Anything else — a token that belongs to somebody else, one already spent
     on another order, an expired one, a hand-written string — contributes
     nothing. The amount is then computed from the SERVER prices of the
     covered lines, so a client price is irrelevant.

     GUEST RECEIPTS SURVIVE LOGIN. A visitor may build a combo before signing
     in, so the row carries `user_id = null`. Checking only `user_id = p_user`
     made that receipt worthless the moment the same person signed in at
     checkout (place_order() runs with p_user set) — the builder's 5%/8%
     silently vanished on the last screen. So a NULL owner is claimable by
     whoever presents the token, and it is bound to that buyer when the order
     is written (update below). A token issued to a signed-in customer is
     still theirs alone.
     Like a coupon the discount is store-funded: sellers are paid on the gross. */
  v_bundle_qty := 0;
  v_bundle_base := 0;
  v_claimed := '{}'::jsonb;

  if p_bundles is not null and coalesce(array_length(p_bundles, 1), 0) > 0 then
    foreach v_token in array p_bundles
    loop
      v_bundle_lines := null;
      /* FOR UPDATE: the row is read under a lock, so two simultaneous
         checkouts carrying the same token cannot both discount with it (the
         second one re-checks `used_at is null` after the first commits). */
      select b.lines into v_bundle_lines
        from public.combo_bundles b
       where b.token = v_token
         and b.used_at is null
         and b.expires_at > now()
         /* a guest receipt (user_id is null) belongs to whoever holds it —
            including that same guest after they sign in at checkout */
         and (b.user_id is null or b.user_id = p_user)
       limit 1
         for update;

      if v_bundle_lines is null then
        continue;
      end if;

      v_token_take := 0;

      for v_bl in select * from jsonb_array_elements(v_bundle_lines)
      loop
        v_pid   := v_bl ->> 'product_id';
        v_allow := coalesce((v_bl ->> 'qty')::int, 0);
        if v_pid is null or v_allow <= 0 then
          continue;
        end if;

        /* how much of that product is actually in THIS cart */
        select coalesce(sum((l ->> 'quantity')::int), 0)
          into v_have
          from jsonb_array_elements(v_lines) l
         where (l ->> 'product_id') = v_pid;

        /* …minus whatever an earlier token already claimed, so two tokens can
           never discount the same physical item twice */
        v_take := least(v_allow, greatest(0, v_have - coalesce((v_claimed ->> v_pid)::int, 0)));

        if v_take > 0 then
          select (l ->> 'price')::numeric
            into v_unit
            from jsonb_array_elements(v_lines) l
           where (l ->> 'product_id') = v_pid
           limit 1;

          v_bundle_qty  := v_bundle_qty + v_take;
          v_token_take  := v_token_take + v_take;
          v_bundle_base := v_bundle_base + v_take * coalesce(v_unit, 0);
          v_claimed := jsonb_set(
            v_claimed,
            array[v_pid],
            to_jsonb(coalesce((v_claimed ->> v_pid)::int, 0) + v_take),
            true
          );
        end if;
      end loop;

      if v_token_take > 0 then
        v_used_tokens := v_used_tokens || v_token;
      end if;
    end loop;
  end if;

  v_bundle_pct := public.bundle_percent(v_bundle_qty);
  v_bundle := least(
    public.bundle_discount(v_bundle_qty, v_bundle_base),
    greatest(0, v_subtotal + v_delivery - v_discount)
  );

  v_total := greatest(0, v_subtotal + v_delivery - v_discount - v_bundle);

  /* An "online" method (bKash/Nagad/…) usually has a floor — e.g. ৳50. Clamp
     the requested wallet spend by balance and wallet_max_percent FIRST, and
     then respect the payment method's floor so checkout and DB agree. */
  if coalesce(p_wallet, 0) > 0 and p_user is not null then
    select value into v_ref from public.site_settings where key = 'referral';
    v_ref := coalesce(v_ref, '{}'::jsonb);
    v_wallet_pct := coalesce((v_ref ->> 'wallet_max_percent')::numeric, 30);

    select coalesce(wallet_balance, 0) into v_wallet_balance
      from public.profiles where id = p_user for update;

    v_wallet_use := least(
      coalesce(p_wallet, 0),
      v_wallet_balance,
      round(v_total * v_wallet_pct / 100.0, 2)
    );
    if v_wallet_use < 0 then
      v_wallet_use := 0;
    end if;

    select coalesce(min_amount, 0) into v_method_floor
      from public.payment_methods where code = v_method_code;
    v_method_floor := coalesce(v_method_floor, 0);

    if v_method_floor > 0 and (v_total - v_wallet_use) < v_method_floor then
      v_wallet_use := least(v_wallet_use, greatest(0, v_total - v_method_floor));
    end if;
  end if;

  -- ----------------------------------------------------------------- order ---
  v_order_no := public.gen_order_no();
  insert into public.orders (
    order_no, user_id, customer_name, customer_phone, customer_email,
    division, district, upazila, address, delivery_note,
    subtotal, delivery_charge, discount, bundle_discount, bundle_percent,
    total, wallet_used, coupon_code,
    payment_method, payment_status, status, eta_days
  ) values (
    v_order_no, p_user,
    v_customer ->> 'customer_name',
    v_customer ->> 'customer_phone',
    nullif(v_customer ->> 'email', ''),
    coalesce(v_customer ->> 'division', 'ঢাকা'),
    coalesce(v_customer ->> 'district', 'ঢাকা'),
    coalesce(v_customer ->> 'upazila', ''),
    v_customer ->> 'address',
    nullif(v_customer ->> 'delivery_note', ''),
    v_subtotal, v_delivery, v_discount, v_bundle, v_bundle_pct, v_total, v_wallet_use,
    case when v_have_coupon then upper(trim(p_coupon)) else null end,
    v_method.code, v_status, 'received', v_eta
  )
  returning id into v_order_id;

  /* Each token is single-use: the same bundle can never discount two orders.
     A guest receipt is adopted here — it now belongs to the buyer who used it,
     so the same token in somebody else's cart earns nothing. */
  if coalesce(array_length(v_used_tokens, 1), 0) > 0 then
    update public.combo_bundles
       set used_order_id = v_order_id,
           used_at = now(),
           user_id = coalesce(user_id, p_user)
     where token = any (v_used_tokens)
       and used_at is null;
  end if;

  -- --------------------------------------------------------- sub-orders -----
  for v_group in
    select (l ->> 'seller_id')::uuid as seller_id,
           sum((l ->> 'price')::numeric * (l ->> 'quantity')::int) as gross
      from jsonb_array_elements(v_lines) l
     where nullif(l ->> 'seller_id', '') is not null
     group by 1
  loop
    v_seller_pct := null;
    select commission_percent into v_seller_pct from public.sellers where id = v_group.seller_id;
    if v_seller_pct is null then
      v_seller_pct := coalesce(
        (select (value ->> 'default_commission_percent')::numeric
           from public.site_settings where key = 'seller'),
        10
      );
    end if;

    v_sub_no := v_order_no || '-' || upper(substr(replace(v_group.seller_id::text, '-', ''), 1, 4));

    insert into public.sub_orders (
      order_id, sub_no, seller_id, farm_id, seller_name, seller_phone,
      subtotal, commission, seller_earning, status
    )
    select v_order_id, v_sub_no, s.id, s.farm_id, s.name_bn, s.phone,
           v_group.gross,
           round(v_group.gross * coalesce(v_seller_pct, 10) / 100.0, 2),
           v_group.gross - round(v_group.gross * coalesce(v_seller_pct, 10) / 100.0, 2),
           'received'
      from public.sellers s where s.id = v_group.seller_id;

    v_sub_map := v_sub_map || jsonb_build_object(v_group.seller_id::text, v_sub_no);
  end loop;

  -- order_items (each seller line carries the sub-order it belongs to, so the
  -- seller panel, the seller receipt and the payout report can find it)
  for v_line in select * from jsonb_array_elements(v_lines)
  loop
    insert into public.order_items (
      order_id, sub_order_id, product_id, seller_id, name_bn, unit, price, quantity, image
    ) values (
      v_order_id,
      (select id from public.sub_orders
        where order_id = v_order_id
          and seller_id = nullif(v_line ->> 'seller_id', '')::uuid
        limit 1),
      nullif(v_line ->> 'product_id', '')::uuid,
      nullif(v_line ->> 'seller_id', '')::uuid,
      v_line ->> 'name_bn',
      v_line ->> 'unit',
      (v_line ->> 'price')::numeric,
      (v_line ->> 'quantity')::int,
      v_line ->> 'image'
    );
  end loop;

  -- -------------------------------------------------------------- coupon use -
  if v_have_coupon then
    /* 30_commerce: the increment itself enforces usage_limit, so the cap
       holds even if a caller ever reaches here without the row lock. */
    update public.coupons
       set used_count = coalesce(used_count, 0) + 1, updated_at = now()
     where id = v_coupon.id
       and (usage_limit is null or coalesce(used_count, 0) < usage_limit);
    if not found then
      raise exception 'COUPON_INVALID';
    end if;

    -- written for guests too (user_id null) so usage_limit stays exact;
    -- phone_key lets per_user_limit count guest uses (30_commerce)
    insert into public.coupon_redemptions
      (coupon_id, user_id, order_id, order_no, amount, phone_key)
    values
      (v_coupon.id, p_user, v_order_id, v_order_no, v_discount, v_phone_key);
  end if;

  -- ------------------------------------------------------------ wallet debit -
  if v_wallet_use > 0 then
    perform public.wallet_apply(
      p_user, 'order', -v_wallet_use, v_order_id, v_order_no,
      'অর্ডারে ওয়ালেট ব্যবহার', null
    );
  end if;

  -- ----------------------------------------------------------------- parcel --
  insert into public.parcels (order_id, order_no, qr_token)
  values (v_order_id, v_order_no, encode(extensions.gen_random_bytes(16), 'hex'))
  on conflict (order_id) do nothing;

  -- ---------------------------------------------------------- notifications --
  if p_user is not null then
    insert into public.notifications (user_id, audience, kind, title_bn, body_bn, link, meta)
    values (
      p_user, 'user', 'order',
      'অর্ডার #' || v_order_no || ' গ্রহণ করা হয়েছে',
      'আমরা আপনার অর্ডার পেয়েছি। স্ট্যাটাস দেখতে ট্র্যাক পেজে যান।',
      '/track?order=' || v_order_no,
      jsonb_build_object('order_no', v_order_no)
    );
  end if;

  for v_admin in select id from public.profiles where role = 'admin' and is_active
  loop
    insert into public.notifications (user_id, audience, kind, title_bn, body_bn, link, meta)
    values (
      v_admin.id, 'admin', 'order',
      'নতুন অর্ডার #' || v_order_no,
      (v_customer ->> 'customer_name') || ' — ' || greatest(0, v_total - v_wallet_use)::text || ' টাকা' ||
        case when v_wallet_use > 0 then ' (মোট ' || v_total::text || ', ওয়ালেট −' || v_wallet_use::text || ')' else '' end,
      '/foisal/orders',
      jsonb_build_object('order_no', v_order_no, 'total', v_total, 'wallet_used', v_wallet_use, 'payable', greatest(0, v_total - v_wallet_use))
    );
  end loop;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_no', v_order_no,
    'subtotal', v_subtotal,
    'delivery_charge', v_delivery,
    'discount', v_discount,
    'bundle_discount', v_bundle,
    'bundle_percent', v_bundle_pct,
    'bundle_item_count', v_bundle_qty,
    'wallet_used', v_wallet_use,
    'gross_total', v_subtotal + v_delivery,
    'total', v_total,
    'payable', greatest(0, v_total - v_wallet_use),
    'method_code', v_method.code,
    'eta_days', v_eta,
    'item_count', jsonb_array_length(v_lines)
  );
end;
$$;

revoke execute on function public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[])
  from public, anon, authenticated;
grant execute on function public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[])
  to service_role;


-- ############################################################################
-- ## SECTION 69 — 69_stream_infra_hardening.sql
-- ############################################################################
-- Security audit fixes (2026-12-31). Live: short-TTL stream slots, one trial per account, support-chat / storage policies.
-- Idempotent: safe to re-run.

-- ============================================================================
-- 40_stream_infra.sql — live streaming, premium trials, support chat RLS,
-- storage listing, farm-host helper grants (audit part 4 F5 F6 F10 + owner's
-- live-access rules). Idempotent: safe to run more than once.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. stream_reserve_slot(): honour short TTLs
-- ---------------------------------------------------------------------------
-- The app now caps a stream token (and its reserved viewer slot) at
-- min(5 minutes, end of the viewer's trial / subscription). The previous
-- definition forced a 30-second minimum, so a trial with 5 seconds left
-- still held a slot for 30 seconds. The JWT expiry already stops playback
-- on time; this keeps the slot row (checked by /api/stream/auth and
-- /api/cam/live on every request) in step with it.
-- Range is now 1..300 seconds. Body otherwise identical to the latest
-- definition in ALL_IN_ONE.sql (section 6, "CCTV — viewer slot ...").
create or replace function public.stream_reserve_slot(
  p_camera    uuid,
  p_user      uuid,
  p_fingerprint text,
  p_ttl_seconds integer default 300
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cap     integer;
  v_live    integer;
  v_expires timestamptz;
  v_jti     uuid;
begin
  if not public.is_service_request() then
    raise exception 'STREAM_FORBIDDEN';
  end if;
  if p_camera is null then
    raise exception 'STREAM_NO_CAMERA';
  end if;

  perform pg_advisory_xact_lock(hashtext('stream:' || p_camera::text));

  delete from public.stream_tokens where expires_at <= now();

  select coalesce(nullif(c.max_viewers, 0), coalesce(settings.max_viewers_per_camera, 0))
    into v_cap
    from public.cameras c
    left join lateral (
      select (value ->> 'max_viewers_per_camera')::int as max_viewers_per_camera
        from public.site_settings
       where key = 'premium'
       limit 1
    ) settings on true
   where c.id = p_camera;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'camera');
  end if;

  select count(*) into v_live
    from public.stream_tokens
   where camera_id = p_camera and expires_at > now();

  if coalesce(v_cap, 0) > 0 and v_live >= v_cap then
    return jsonb_build_object('ok', false, 'reason', 'cap', 'cap', v_cap, 'live', v_live);
  end if;

  v_expires := now() + make_interval(
    secs => least(greatest(coalesce(p_ttl_seconds, 300), 1), 300)
  );

  insert into public.stream_tokens (camera_id, user_id, fingerprint, expires_at)
  values (p_camera, p_user, p_fingerprint, v_expires)
  returning jti into v_jti;

  return jsonb_build_object('ok', true, 'jti', v_jti, 'expires_at', v_expires);
end;
$$;

revoke all on function public.stream_reserve_slot(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.stream_reserve_slot(uuid, uuid, text, integer) to service_role;


-- ---------------------------------------------------------------------------
-- 2. trials: one per ACCOUNT, race-safe
-- ---------------------------------------------------------------------------
-- lib/premium.ts startTrial() now keys a trial on the account only (the
-- device/IP hash no longer blocks a second account on the same phone) and
-- writes fingerprint = 'user:<uuid>'. A unique index on user_id makes two
-- parallel "start trial" requests unable to create two rows; the loser gets
-- 23505 and reads the winner's row.
--
-- Existing duplicates (possible before, through a race): the EARLIEST trial
-- per account is kept as that account's trial. Later duplicates are detached
-- (user_id set to null) rather than deleted, so no history is lost and the
-- account still counts as "trial used".
with ranked as (
  select id,
         row_number() over (partition by user_id order by started_at asc, created_at asc, id) as rn
    from public.trials
   where user_id is not null
)
update public.trials t
   set user_id = null
  from ranked r
 where t.id = r.id
   and r.rn > 1;

create unique index if not exists trials_user_unique
  on public.trials (user_id)
  where user_id is not null;

comment on column public.trials.fingerprint is
  'Unique key. New rows: ''user:<uuid>'' (one trial per account). Legacy rows: a device hash.';
comment on column public.trials.device_hash is
  'Server-side hash of (IP + User-Agent + Accept-Language). Recorded for analytics; no longer blocks a trial.';


-- ---------------------------------------------------------------------------
-- 3. Support chat read policies require an ACTIVE staff profile (part 4 F5)
-- ---------------------------------------------------------------------------
-- The old policies tested profiles.role directly and ignored is_active, so a
-- suspended staff member kept reading every customer's chat (REST and the
-- Realtime socket) until their JWT expired. private.is_staff() checks
-- is_active. Latest definitions: ALL_IN_ONE.sql "support_chats owner or
-- staff" / "support_messages owner or staff" (section 8. RLS);
-- "messages own chat read" was dropped later as a duplicate and stays dropped.
-- Now `to authenticated`: anon has no table grant here and no EXECUTE on
-- private.is_staff(), and both policies only ever matter for a signed-in user.
drop policy if exists "support_chats owner or staff" on public.support_chats;
create policy "support_chats owner or staff" on public.support_chats
  for select to authenticated using (
    user_id = (select auth.uid())
    or (select private.is_staff())
  );

drop policy if exists "support_messages owner or staff" on public.support_messages;
create policy "support_messages owner or staff" on public.support_messages
  for select to authenticated using (
    exists (
      select 1 from public.support_chats c
       where c.id = support_messages.chat_id
         and c.user_id = (select auth.uid())
    )
    or (select private.is_staff())
  );

drop policy if exists "messages own chat read" on public.support_messages;


-- ---------------------------------------------------------------------------
-- 4. Public buckets: no anonymous LISTING (part 4 F6)
-- ---------------------------------------------------------------------------
-- Public buckets serve files at /storage/v1/object/public/<bucket>/<path>
-- WITHOUT any SELECT policy, so public URLs keep working. A broad SELECT
-- policy only added the ability to LIST: POST /storage/v1/object/list/avatars
-- returned every user's folder (their auth uuid) and file names.
--
-- What still needs SELECT, and keeps it:
--   * a signed-in user, inside their OWN folder of avatars / review-photos
--     (profile-form.tsx uploads with upsert:true and removes the old file;
--     both need to see the row)
--   * sellers in product-images/<seller_id>/ and farm-images/<seller_id>/
--     ("sellers manage own media", FOR ALL, unchanged)
--   * staff (active) on every public app bucket (admin uploader)
--   * the server (service role bypasses RLS: /api/upload, /api/foisal/media)
-- No code calls storage .list() from the browser.
drop policy if exists "public image read" on storage.objects;

drop policy if exists "public buckets staff read" on storage.objects;
create policy "public buckets staff read" on storage.objects
  for select to authenticated
  using (
    bucket_id in (
      'avatars', 'product-images', 'category-images', 'farm-images', 'logos',
      'slides', 'team', 'review-photos', 'blog-images'
    )
    and (select private.is_staff())
  );

drop policy if exists "users read own public images" on storage.objects;
create policy "users read own public images" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('avatars', 'review-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );


-- ---------------------------------------------------------------------------
-- 5. Farm-host helpers: revoke the Supabase default EXECUTE (part 4 F10)
-- ---------------------------------------------------------------------------
-- `revoke ... from public` leaves the grants Supabase gives anon and
-- authenticated directly. The triggers that call these are SECURITY DEFINER,
-- so they keep working.
revoke execute on function public.revalidate_farm_hosts() from public, anon, authenticated;
revoke execute on function public.sync_seller_to_farm()   from public, anon, authenticated;
revoke execute on function public.sync_farm_to_seller()   from public, anon, authenticated;
grant  execute on function public.revalidate_farm_hosts() to service_role;


-- ---------------------------------------------------------------------------
-- 6. /live/plans FAQ: no "grace period with zero interruption" any more
-- ---------------------------------------------------------------------------
-- Access now ends exactly when a plan expires (the grace window only shows
-- the renew banner). Only the untouched seed text is replaced; an answer the
-- owner already edited in the panel is left alone.
update public.faq_items
   set answer_bn = 'মেয়াদ শেষ হওয়ার সাথে সাথে লাইভ দেখা বন্ধ হয়ে যায়। রিনিউ করলে আবার সাথে সাথে চালু হবে, আর আপনার অর্ডার ও অ্যাকাউন্ট আগের মতোই থাকবে।'
 where group_bn = 'প্রিমিয়াম প্ল্যান'
   and answer_bn = 'তিন দিন গ্রেস পিরিয়ড থাকে — এর মধ্যে রিনিউ করলে কোনো বিরতি হবে না। তারপর লাইভ বন্ধ হবে, তবে আপনার অর্ডার ও অ্যাকাউন্ট আগের মতোই থাকবে।';


-- ---------------------------------------------------------------------------
-- VERIFY (run separately; expected values in comments)
-- ---------------------------------------------------------------------------
--   select has_function_privilege('anon', 'public.revalidate_farm_hosts()', 'execute');           -- false
--   select has_function_privilege('authenticated', 'public.revalidate_farm_hosts()', 'execute');  -- false
--   select indexdef from pg_indexes where indexname = 'trials_user_unique';                       -- 1 row
--   select count(*) from pg_policies where tablename = 'objects' and policyname = 'public image read';  -- 0
--   select qual from pg_policies where policyname = 'support_chats owner or staff';               -- mentions is_staff
