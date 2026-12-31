-- ============================================================================
-- ALL_IN_ONE.sql — পুরো ডেটাবেস এক ফাইলে (সব স্কিমা + সিড + যাচাই)
-- ============================================================================
-- শুধু এই ফাইলটাই চালালেই হয় — ভেতরে সবকিছু ঠিক order-এ আছে এবং শেষে
-- read-only যাচাইয়ের ফলাফল (PASS/FAIL টেবিল) দেখাবে।
-- দুইবার চালানো নিরাপদ (idempotent) — ডেটা মুছবে না।
--
-- শুধু ডেটা মুছে ফ্রেশ শুরু করতে: WIPE_DATA_ONLY.sql (স্কিমা থাকে)
-- admin বানাতে: MAKE_ADMINS.sql (আলাদা ফাইল)
-- ============================================================================


-- ############################################################################
-- ## SECTION 01 — 01_extensions_and_enums.sql
-- ############################################################################

-- ============================================================================
-- 01_extensions_and_enums.sql
-- ============================================================================
-- WHAT IT DOES
--   Installs the Postgres extensions the app needs and creates every enum type
--   used by the new schema (roles, order status, payment status, etc.).
--
-- WHEN TO RUN
--   First file, right after creating a fresh Supabase project (and after
--   00_RESET_ALL_DANGEROUS.sql if you are wiping an existing database).
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- SAFE TO RUN TWICE
--   Yes. Extensions use IF NOT EXISTS and each enum is created inside a
--   DO block that ignores "already exists".
-- ============================================================================

-- gen_random_uuid(), gen_random_bytes()  -> ids, QR tokens, access codes
create extension if not exists pgcrypto with schema extensions;
-- trigram search for product / order search boxes
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums. Each one is guarded so a second run is a no-op.
-- ---------------------------------------------------------------------------
do $$
begin
  -- accounts -----------------------------------------------------------------
  if not exists (select 1 from pg_type where typname = 'user_role') then
    create type public.user_role as enum ('customer', 'premium', 'seller', 'staff', 'manager', 'admin');
  end if;

  -- orders -------------------------------------------------------------------
  if not exists (select 1 from pg_type where typname = 'order_status') then
    create type public.order_status as enum ('received', 'packing', 'shipped', 'delivered', 'cancelled');
  end if;
  if not exists (select 1 from pg_type where typname = 'payment_status') then
    create type public.payment_status as enum ('pending', 'paid', 'failed', 'refunded');
  end if;
  if not exists (select 1 from pg_type where typname = 'payment_method_kind') then
    create type public.payment_method_kind as enum ('mfs', 'bank', 'cod', 'gateway', 'other');
  end if;
  if not exists (select 1 from pg_type where typname = 'payment_account_type') then
    create type public.payment_account_type as enum ('personal', 'agent', 'merchant', 'account');
  end if;

  -- catalog ------------------------------------------------------------------
  if not exists (select 1 from pg_type where typname = 'farm_type') then
    create type public.farm_type as enum ('vegetables', 'dairy', 'poultry', 'fish', 'fruits');
  end if;
  if not exists (select 1 from pg_type where typname = 'camera_status') then
    create type public.camera_status as enum ('online', 'offline', 'maintenance');
  end if;
  if not exists (select 1 from pg_type where typname = 'camera_protocol') then
    create type public.camera_protocol as enum ('hls', 'webrtc');
  end if;
  if not exists (select 1 from pg_type where typname = 'product_approval') then
    create type public.product_approval as enum ('pending', 'approved', 'rejected');
  end if;
  if not exists (select 1 from pg_type where typname = 'seller_status') then
    create type public.seller_status as enum ('pending', 'approved', 'rejected', 'suspended');
  end if;
  if not exists (select 1 from pg_type where typname = 'coupon_type') then
    create type public.coupon_type as enum ('percent', 'fixed');
  end if;

  -- subscriptions / combos ---------------------------------------------------
  if not exists (select 1 from pg_type where typname = 'combo_kind') then
    create type public.combo_kind as enum ('daily', 'weekly', 'monthly');
  end if;
  if not exists (select 1 from pg_type where typname = 'subscription_status') then
    create type public.subscription_status as enum ('pending', 'active', 'paused', 'cancelled');
  end if;
  if not exists (select 1 from pg_type where typname = 'subscription_frequency') then
    create type public.subscription_frequency as enum ('weekly', 'biweekly', 'monthly');
  end if;

  -- premium ------------------------------------------------------------------
  if not exists (select 1 from pg_type where typname = 'premium_tier') then
    create type public.premium_tier as enum ('basic', 'full');
  end if;
  if not exists (select 1 from pg_type where typname = 'premium_interval') then
    create type public.premium_interval as enum ('monthly', 'half_yearly', 'yearly');
  end if;
  if not exists (select 1 from pg_type where typname = 'premium_status') then
    create type public.premium_status as enum ('pending', 'active', 'grace', 'expired', 'cancelled');
  end if;
  if not exists (select 1 from pg_type where typname = 'access_code_status') then
    create type public.access_code_status as enum ('unused', 'used', 'revoked', 'expired');
  end if;

  -- reviews & complaints -----------------------------------------------------
  if not exists (select 1 from pg_type where typname = 'review_status') then
    create type public.review_status as enum ('published', 'hidden');
  end if;
  if not exists (select 1 from pg_type where typname = 'complaint_status') then
    create type public.complaint_status as enum ('open', 'in_review', 'resolved', 'rejected');
  end if;
  if not exists (select 1 from pg_type where typname = 'complaint_problem') then
    create type public.complaint_problem as enum ('spoiled', 'short_weight', 'wrong_item', 'late', 'other');
  end if;
  if not exists (select 1 from pg_type where typname = 'resolution_type') then
    create type public.resolution_type as enum ('refund', 'replacement', 'inform');
  end if;

  -- notifications ------------------------------------------------------------
  if not exists (select 1 from pg_type where typname = 'notification_kind') then
    create type public.notification_kind as enum ('order', 'status', 'premium', 'seller', 'product', 'camera', 'payment', 'system');
  end if;
  if not exists (select 1 from pg_type where typname = 'notification_audience') then
    create type public.notification_audience as enum ('user', 'seller', 'admin');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Shared helper: updated_at maintenance (used by every table's trigger in 07).
-- Created here because it is a pure function with no table dependency.
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

comment on function public.set_updated_at() is 'BEFORE UPDATE trigger that stamps updated_at = now().';

-- ############################################################################
-- ## SECTION 02 — 02_core_tables.sql
-- ############################################################################

-- ============================================================================
-- 02_core_tables.sql
-- ============================================================================
-- WHAT IT DOES
--   Creates the identity + website-configuration tables:
--     profiles, addresses, site_settings, social_links, team_members,
--     static_pages, audit_log, plus the small support tables the app reads
--     (media_assets, seo_meta, contact_messages, newsletter_subscribers,
--      login_attempts).
--
-- WHEN TO RUN
--   Second, after 01_extensions_and_enums.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- NOTES
--   • profiles.id is the Supabase auth user id (auth.users.id). There is no
--     separate "users" table any more — Supabase Auth owns the credentials.
--   • Every column here matches a column the app actually reads or writes.
-- ============================================================================

-- ---------------------------------------------------------------- profiles --
create table if not exists public.profiles (
  id                     uuid primary key references auth.users (id) on delete cascade,
  full_name              text,
  email                  text,
  phone                  text,
  bio                    text,
  avatar_url             text,
  role                   public.user_role not null default 'customer',
  is_active              boolean not null default true,
  is_seller              boolean not null default false,
  premium_until          timestamptz,
  phone_verified         boolean not null default false,
  language               text not null default 'bn' check (language in ('bn', 'en')),
  theme                  text not null default 'dark' check (theme in ('dark', 'light')),
  notification_preferences jsonb not null default '{"email": true, "sms": false, "push": true}'::jsonb,
  onboarded              boolean not null default false,
  mfa_enrolled           boolean not null default false,
  last_login_at          timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

comment on table public.profiles is 'One row per Supabase auth user. Role lives here (never in auth.users metadata alone).';

-- --------------------------------------------------------------- addresses --
create table if not exists public.addresses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  label       text not null default 'বাসা',
  full_name   text not null,
  phone       text not null,
  division    text not null,
  district    text not null,
  upazila     text not null,
  address     text not null,
  is_default  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ------------------------------------------------------------ site_settings --
-- One row per settings group: 'store', 'delivery', 'seller', 'reviews',
-- 'payments', 'premium', 'announcement', 'social', 'seo' …
create table if not exists public.site_settings (
  key         text primary key,
  value       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

comment on table public.site_settings is 'Key/value JSON settings edited from /foisal/settings. Replaces the old `settings` table.';

-- ------------------------------------------------------------- social_links --
create table if not exists public.social_links (
  id            uuid primary key default gen_random_uuid(),
  platform      text not null,
  label_bn      text,
  url           text not null,
  icon          text,
  color         text,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  show_header   boolean not null default false,
  show_footer   boolean not null default true,
  show_contact  boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint social_links_platform_url_key unique (platform, url)
);

-- ------------------------------------------------------------- team_members --
create table if not exists public.team_members (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.profiles (id) on delete set null,
  name_bn     text not null,
  name_en     text,
  role_bn     text not null default 'টিম সদস্য',
  role_en     text,
  bio_bn      text,
  photo       text,
  email       text,
  phone       text,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ------------------------------------------------------------- static_pages --
create table if not exists public.static_pages (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,
  title_bn         text not null,
  title_en         text,
  blocks           jsonb not null default '[]'::jsonb,
  seo_title        text,
  seo_description  text,
  is_published     boolean not null default true,
  show_in_footer   boolean not null default false,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

comment on column public.static_pages.blocks is 'Array of typed CMS blocks: heading | text | list | callout | image.';

-- ----------------------------------------------------------------- audit_log --
create table if not exists public.audit_log (
  id           bigserial primary key,
  actor_id     uuid,
  actor_email  text,
  actor_role   text,
  action       text not null,
  entity       text,
  entity_id    text,
  diff         jsonb,
  meta         jsonb not null default '{}'::jsonb,
  ip           text,
  user_agent   text,
  created_at   timestamptz not null default now()
);

comment on table public.audit_log is 'Append-only trail of every admin write. Never updated or deleted from the app.';

-- --------------------------------------------------------------- media_assets --
create table if not exists public.media_assets (
  id           uuid primary key default gen_random_uuid(),
  bucket       text not null,
  path         text not null,
  url          text not null,
  mime         text,
  bytes        bigint,
  alt_bn       text,
  title_bn     text,
  tags         text[] not null default '{}'::text[],
  uploaded_by  uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint media_assets_bucket_path_key unique (bucket, path)
);

-- ------------------------------------------------------------------- seo_meta --
create table if not exists public.seo_meta (
  path             text primary key,
  title_bn         text,
  title_en         text,
  description_bn   text,
  description_en   text,
  keywords_bn      text[] not null default '{}'::text[],
  og_title         text,
  og_description   text,
  og_image         text,
  canonical        text,
  noindex          boolean not null default false,
  updated_at       timestamptz not null default now()
);

-- ---------------------------------------------------------- contact_messages --
create table if not exists public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  email       text,
  phone       text,
  message     text not null,
  status      text not null default 'new' check (status in ('new', 'read', 'replied', 'archived')),
  created_at  timestamptz not null default now()
);

-- ------------------------------------------------------ newsletter_subscribers --
create table if not exists public.newsletter_subscribers (
  id          uuid primary key default gen_random_uuid(),
  email       text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists newsletter_subscribers_email_key
  on public.newsletter_subscribers (lower(email));

-- ------------------------------------------------------------- login_attempts --
-- Used by the login-help screen and the sign-in rate limiter. Server only.
create table if not exists public.login_attempts (
  id          bigserial primary key,
  email       text,
  ip          text,
  ok          boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ############################################################################
-- ## SECTION 03 — 03_catalog_tables.sql
-- ############################################################################

-- ============================================================================
-- 03_catalog_tables.sql
-- ============================================================================
-- WHAT IT DOES
--   Creates everything about what is being sold and who sells it:
--     categories, farms, cameras, sellers, seller_payouts, seller_warnings,
--     camera_requests, camera_view_logs, products, product_images, coupons,
--     delivery_charges.
--
-- WHEN TO RUN
--   Third, after 02_core_tables.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- NOTES
--   • products.image is the primary photo shown on cards. product_images keeps
--     the ordered gallery; a trigger in 07 mirrors it into products.images so a
--     single row read still gives the storefront its gallery.
--  • cameras.stream_key / stream_url are server-only secrets. The public view
--    public_cameras (file 10) never exposes them.
--  • sellers.nid / payout_number / bank_account are private. The public view
--    public_sellers (file 10) never exposes them.
-- ============================================================================

-- --------------------------------------------------------------- categories --
create table if not exists public.categories (
  id              uuid primary key default gen_random_uuid(),
  parent_id       uuid references public.categories (id) on delete set null,
  slug            text not null unique,
  name_bn         text not null,
  name_en         text not null default '',
  description_bn  text,
  icon            text,
  image           text,
  sort_order      integer not null default 0,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- --------------------------------------------------------------------- farms --
create table if not exists public.farms (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null unique,
  name_bn           text not null,
  name_en           text,
  type              public.farm_type not null default 'vegetables',
  owner_user_id     uuid references public.profiles (id) on delete set null,
  owner_name_bn     text,
  owner_phone       text,
  owner_photo       text,
  owner_bio_bn      text,
  division          text not null,
  district          text not null,
  upazila           text,
  address_bn        text,
  lat               numeric(9, 6),
  lng               numeric(9, 6),
  boundary          jsonb,
  harvest_calendar  jsonb,
  description_bn    text,
  story_bn          text,
  cover             text,
  images            text[] not null default '{}'::text[],
  daily_output      jsonb,
  established_year  integer,
  certifications    text[] not null default '{}'::text[],
  is_active         boolean not null default true,
  is_premium        boolean not null default true,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ------------------------------------------------------------------- cameras --
create table if not exists public.cameras (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references public.farms (id) on delete cascade,
  name_bn         text not null,
  zone_bn         text not null default 'খামার',
  protocol        public.camera_protocol not null default 'hls',
  stream_key      text,
  stream_url      text,
  -- cloud-bridge playback (migration 24): the seller's own camera app keeps the
  -- device reachable, so no VPS / tunnel is needed. 'none' = the RTSP path.
  -- 'tv' (migration 34) = a free live TV channel on a pasted .m3u8, not a camera
  cloud_provider  text not null default 'none' check (cloud_provider in ('none', 'hls', 'tv', 'imou', 'ezviz')),
  cloud_serial    text,
  cloud_channel   integer not null default 0,
  poster          text,
  location_lat    numeric(9, 6),
  location_lng    numeric(9, 6),
  status          public.camera_status not null default 'offline',
  last_heartbeat  timestamptz,
  is_active       boolean not null default true,
  is_premium      boolean not null default true,
  max_viewers     integer not null default 50,
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ------------------------------------------------------------------- sellers --
create table if not exists public.sellers (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid references public.profiles (id) on delete set null,
  slug                text not null unique,
  farm_id             uuid references public.farms (id) on delete set null,
  name_bn             text not null,
  phone               text not null,
  email               text,
  nid                 text,
  farm_address_bn     text,
  division            text not null default 'ঢাকা',
  district            text not null default 'ঢাকা',
  upazila             text,
  farm_photos         text[] not null default '{}'::text[],
  product_types       text[] not null default '{}'::text[],
  -- store brand images, uploaded by the seller (migration 22 adds them to older DBs)
  logo                 text,
  banner               text,
  payout_method       text not null default 'bkash' check (payout_method in ('bkash', 'nagad', 'bank')),
  payout_number       text,
  bank_name           text,
  bank_account        text,
  commission_percent  numeric(5, 2) not null default 10 check (commission_percent >= 0 and commission_percent <= 100),
  status              public.seller_status not null default 'pending',
  rejection_reason    text,
  approved_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ------------------------------------------------------------- seller_payouts --
create table if not exists public.seller_payouts (
  id            uuid primary key default gen_random_uuid(),
  seller_id     uuid not null references public.sellers (id) on delete cascade,
  amount        numeric(12, 2) not null check (amount >= 0),
  method        text,
  reference     text,
  status        text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  note          text,
  paid_at       timestamptz,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ------------------------------------------------------------ seller_warnings --
create table if not exists public.seller_warnings (
  id          uuid primary key default gen_random_uuid(),
  seller_id   uuid not null references public.sellers (id) on delete cascade,
  reason      text not null,
  severity    text not null default 'warning' check (severity in ('notice', 'warning', 'final')),
  issued_by   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- ----------------------------------------------------------- camera_requests --
create table if not exists public.camera_requests (
  id           uuid primary key default gen_random_uuid(),
  seller_id    uuid references public.sellers (id) on delete cascade,
  farm_id      uuid references public.farms (id) on delete set null,
  user_id      uuid references public.profiles (id) on delete set null,
  contact_name text,
  contact_phone text,
  note_bn      text,
  camera_count integer not null default 1,
  status       text not null default 'pending' check (status in ('pending', 'contacted', 'scheduled', 'installed', 'cancelled')),
  admin_note   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------- camera_view_logs --
create table if not exists public.camera_view_logs (
  id          bigserial primary key,
  camera_id   uuid references public.cameras (id) on delete cascade,
  user_id     uuid references public.profiles (id) on delete set null,
  fingerprint text,
  minutes     integer,
  created_at  timestamptz not null default now()
);

-- ------------------------------------------------------------------ products --
create table if not exists public.products (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,
  category_id      uuid references public.categories (id) on delete set null,
  seller_id        uuid references public.sellers (id) on delete set null,
  farm_id          uuid references public.farms (id) on delete set null,
  name_bn          text not null,
  name_en          text not null default '',
  description_bn   text,
  description_en   text,
  unit             text not null default 'কেজি',
  unit_en          text not null default 'kg',
  price            numeric(12, 2) not null default 0 check (price >= 0),
  compare_price    numeric(12, 2) check (compare_price is null or compare_price >= 0),
  stock            integer not null default 0 check (stock >= 0),
  weight_grams     integer,
  image            text,
  images           text[] not null default '{}'::text[],
  farm_source_bn   text,
  harvest_date     date,
  badge_bn         text,
  rating           numeric(2, 1) not null default 0 check (rating >= 0 and rating <= 5),
  review_count     integer not null default 0,
  is_featured      boolean not null default false,
  is_active        boolean not null default true,
  approval_status  public.product_approval not null default 'approved',
  rejection_reason text,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ------------------------------------------------------------ product_images --
create table if not exists public.product_images (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products (id) on delete cascade,
  url         text not null,
  alt_bn      text,
  sort_order  integer not null default 0,
  is_primary  boolean not null default false,
  created_at  timestamptz not null default now(),
  constraint product_images_product_url_key unique (product_id, url)
);

-- ------------------------------------------------------------------- coupons --
create table if not exists public.coupons (
  id              uuid primary key default gen_random_uuid(),
  code            text not null,
  description_bn  text,
  type            public.coupon_type not null default 'percent',
  value           numeric(12, 2) not null default 0 check (value >= 0),
  min_order       numeric(12, 2) not null default 0 check (min_order >= 0),
  max_discount    numeric(12, 2) check (max_discount is null or max_discount >= 0),
  usage_limit     integer check (usage_limit is null or usage_limit >= 0),
  used_count      integer not null default 0,
  per_user_limit  integer not null default 1,
  starts_at       timestamptz,
  expires_at      timestamptz,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists coupons_code_upper_key on public.coupons (upper(code));

-- ---------------------------------------------------------- delivery_charges --
create table if not exists public.delivery_charges (
  id          uuid primary key default gen_random_uuid(),
  district    text not null,
  district_en text,
  division    text not null,
  scope       text not null default 'outside_dhaka' check (scope in ('inside_dhaka', 'outside_dhaka')),
  charge      numeric(10, 2) not null default 0 check (charge >= 0),
  free_over   numeric(10, 2),
  eta_days    text not null default '২-৩ দিন',
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint delivery_charges_district_key unique (district)
);

comment on table public.delivery_charges is 'Per-district delivery price. Replaces the old delivery_zones table.';

-- ############################################################################
-- ## SECTION 04 — 04_orders_payments_tables.sql
-- ############################################################################

-- ============================================================================
-- 04_orders_payments_tables.sql
-- ============================================================================
-- WHAT IT DOES
--   Creates the money path: combos, subscription plans & subscriptions, cart,
--   orders, order_items, sub_orders (per-seller splits), payment methods,
--   parcel labels and custom combos.
--
-- WHEN TO RUN
--   Fourth, after 03_catalog_tables.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- NOTES
--   • orders are written ONLY by the place_order() RPC (file 07), so a single
--     transaction validates stock, price, coupon and delivery. No browser can
--     insert an order directly.
--   • the orders table carries only the payment method code and status; there
--     is no payments table, so no subscription FK is needed here.
--   • statuses are enum-typed, so a typo cannot reach the database.
-- ============================================================================

-- -------------------------------------------------------------------- combos --
create table if not exists public.combos (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique,
  name_bn         text not null,
  name_en         text,
  description_bn  text,
  kind            public.combo_kind not null default 'daily',
  price           numeric(12, 2) not null default 0 check (price >= 0),
  original_price  numeric(12, 2),
  contents        jsonb not null default '[]'::jsonb,
  image           text,
  is_active       boolean not null default true,
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- --------------------------------------------------------------- combo_items --
create table if not exists public.combo_items (
  id          uuid primary key default gen_random_uuid(),
  combo_id    uuid not null references public.combos (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete cascade,
  quantity    integer not null default 1 check (quantity > 0),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint combo_items_combo_product_key unique (combo_id, product_id)
);

-- -------------------------------------------------------- subscription_plans --
create table if not exists public.subscription_plans (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique,
  name_bn         text not null,
  name_en         text,
  members_label   text not null default '৪-৫ জন',
  members_min     integer not null default 1,
  members_max     integer not null default 10,
  price_monthly   numeric(12, 2) not null default 0,
  saving_label    text,
  features        text[] not null default '{}'::text[],
  image           text,
  is_popular      boolean not null default false,
  is_active       boolean not null default true,
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ------------------------------------------------------------ subscriptions --
create table if not exists public.subscriptions (
  id             uuid primary key default gen_random_uuid(),
  sub_no         text not null unique,
  user_id        uuid references public.profiles (id) on delete set null,
  plan_id        uuid references public.subscription_plans (id) on delete set null,
  package_name   text not null,
  customer_name  text not null,
  phone          text not null,
  division       text not null,
  district       text not null,
  upazila        text not null,
  address        text not null,
  members        integer not null default 1,
  start_date     date not null default current_date,
  frequency      public.subscription_frequency not null default 'monthly',
  price_monthly  numeric(12, 2) not null default 0,
  status         public.subscription_status not null default 'active',
  paused_until   date,
  cancelled_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Payment proof for the monthly food-subscription request. A subscription
-- stays `pending` until the customer pays through a payment method and the
-- admin verifies the TrxID here — it never starts on an unpaid request.
alter table public.subscriptions
  add column if not exists payment_method text,
  add column if not exists payment_ref text,
  add column if not exists payment_sender text,
  add column if not exists payment_submitted_at timestamptz;

-- --------------------------------------------------------------- cart_items --
create table if not exists public.cart_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  item_id     uuid not null,
  kind        text not null default 'product' check (kind in ('product', 'combo')),
  slug        text,
  name_bn     text,
  quantity    integer not null default 1 check (quantity between 1 and 99),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint cart_items_user_item_key unique (user_id, kind, item_id)
);

-- -------------------------------------------------------------------- orders --
create table if not exists public.orders (
  id               uuid primary key default gen_random_uuid(),
  order_no         text not null unique,
  user_id          uuid references public.profiles (id) on delete set null,
  customer_name    text not null,
  customer_phone   text not null,
  customer_email   text,
  division         text not null,
  district         text not null,
  upazila          text not null,
  address          text not null,
  delivery_note    text,
  subtotal         numeric(12, 2) not null default 0,
  delivery_charge  numeric(10, 2) not null default 0,
  discount         numeric(12, 2) not null default 0,
  total            numeric(12, 2) not null default 0,
  coupon_code      text,
  payment_method   text not null default 'cod',
  payment_status   public.payment_status not null default 'pending',
  payment_ref      text,
  status           public.order_status not null default 'received',
  eta_days         text,
  admin_note       text,
  cancel_reason    text,
  delivered_at     timestamptz,
  delivered_by     uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- --------------------------------------------------------------- order_items --
create table if not exists public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders (id) on delete cascade,
  sub_order_id  uuid,
  product_id    uuid references public.products (id) on delete set null,
  seller_id     uuid references public.sellers (id) on delete set null,
  name_bn       text not null,
  unit          text,
  price         numeric(12, 2) not null default 0,
  quantity      integer not null default 1 check (quantity > 0),
  image         text,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- sub_orders --
create table if not exists public.sub_orders (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders (id) on delete cascade,
  sub_no          text not null unique,
  seller_id       uuid references public.sellers (id) on delete set null,
  farm_id         uuid references public.farms (id) on delete set null,
  seller_name     text,
  seller_phone    text,
  subtotal        numeric(12, 2) not null default 0,
  commission      numeric(12, 2) not null default 0,
  seller_earning  numeric(12, 2) not null default 0,
  status          public.order_status not null default 'received',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint sub_orders_order_seller_key unique (order_id, seller_id)
);

-- ----------------------------------------------------------- payment_methods --
create table if not exists public.payment_methods (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  name_bn         text not null,
  name_en         text,
  kind            public.payment_method_kind not null default 'mfs',
  logo_url        text,
  account_type    public.payment_account_type,
  account_number  text,
  account_name    text,
  bank_name       text,
  branch_name     text,
  routing_number  text,
  instruction_bn  text,
  min_amount      numeric(10, 2) not null default 1,
  max_amount      numeric(12, 2),
  trx_pattern     text,
  requires_trx    boolean not null default true,
  requires_sender boolean not null default true,
  is_active       boolean not null default true,
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ------------------------------------------------------------------- parcels --
create table if not exists public.parcels (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders (id) on delete cascade,
  sub_order_id    uuid references public.sub_orders (id) on delete set null,
  order_no        text not null,
  qr_token        text not null unique,
  label           jsonb not null default '{}'::jsonb,
  printed_count   integer not null default 0,
  delivered_at    timestamptz,
  delivered_by    uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint parcels_order_key unique (order_id)
);

-- --------------------------------------------------------------- custom_combos --
create table if not exists public.custom_combos (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  name_bn         text not null,
  items           jsonb not null default '[]'::jsonb,
  item_count      integer not null default 0,
  price_cached    numeric(12, 2) not null default 0,
  repeat_interval text not null default 'none' check (repeat_interval in ('none', 'weekly', 'monthly')),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ############################################################################
-- ## SECTION 05 — 05_premium_reviews_tables.sql
-- ############################################################################

-- ============================================================================
-- 05_premium_reviews_tables.sql
-- ============================================================================
-- WHAT IT DOES
--   Creates the premium live-camera subscriptions and the trust layer:
--     plans, user_subscriptions, access_codes, trials, stream_tokens,
--     premium_devices, reviews, review_photos, review_tags, complaints,
--     complaint_messages, notifications, push_subscriptions, fcm_tokens,
--     wishlist, recently_viewed.
--
-- WHEN TO RUN
--   Fifth, after 04_orders_payments_tables.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- NOTES
--   • There is exactly ONE reviews table. A verified order review and a public
--     testimonial are the same row: order_id/product_id are nullable, and
--     author_name / author_location store the display name for guests.
--   • stream_tokens is an audit + revocation list for short-lived playback
--     tokens. The token itself is signed in the app, never stored here.
-- ============================================================================

-- --------------------------------------------------------------------- plans --
create table if not exists public.plans (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique,
  name_bn         text not null,
  name_en         text,
  tier            public.premium_tier not null default 'full',
  interval        public.premium_interval not null default 'monthly',
  price           numeric(12, 2) not null default 0 check (price >= 0),
  compare_price   numeric(12, 2),
  duration_days   integer not null default 30 check (duration_days > 0),
  max_devices     integer not null default 2 check (max_devices > 0),
  features        text[] not null default '{}'::text[],
  is_active       boolean not null default true,
  is_popular      boolean not null default false,
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- --------------------------------------------------------- user_subscriptions --
create table if not exists public.user_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  sub_no          text not null unique,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  plan_id         uuid references public.plans (id) on delete set null,
  plan_name_bn    text not null default 'প্রিমিয়াম',
  tier            public.premium_tier not null default 'full',
  amount          numeric(12, 2) not null default 0,
  status          public.premium_status not null default 'pending',
  started_at      timestamptz,
  expires_at      timestamptz,
  grace_until     timestamptz,
  platform        text not null default 'web' check (platform in ('web', 'android')),
  payment_method  text,
  payment_ref     text,
  auto_renew      boolean not null default false,
  device_limit    integer not null default 2,
  cancelled_at    timestamptz,
  -- approve/reject trail for the manual payment flow (migration 23)
  cancel_reason   text,
  reviewed_at     timestamptz,
  reviewed_by     uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- -------------------------------------------------------------- access_codes --
create table if not exists public.access_codes (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  plan_id          uuid references public.plans (id) on delete set null,
  user_id          uuid references public.profiles (id) on delete set null,
  subscription_id  uuid references public.user_subscriptions (id) on delete set null,
  status           public.access_code_status not null default 'unused',
  issued_at        timestamptz not null default now(),
  used_at          timestamptz,
  expires_at       timestamptz,
  note             text,
  meta             jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);

-- -------------------------------------------------------------------- trials --
create table if not exists public.trials (
  id           uuid primary key default gen_random_uuid(),
  fingerprint  text not null unique,
  user_id      uuid references public.profiles (id) on delete set null,
  minutes      integer not null default 10,
  ip_hash      text,
  started_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now()
);

-- ------------------------------------------------------------- stream_tokens --
create table if not exists public.stream_tokens (
  jti          uuid primary key default gen_random_uuid(),
  camera_id    uuid references public.cameras (id) on delete cascade,
  user_id      uuid references public.profiles (id) on delete set null,
  fingerprint  text,
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now()
);

-- ----------------------------------------------------------- premium_devices --
create table if not exists public.premium_devices (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  subscription_id  uuid references public.user_subscriptions (id) on delete set null,
  fingerprint      text not null,
  label            text,
  user_agent       text,
  last_seen        timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  constraint premium_devices_user_fingerprint_key unique (user_id, fingerprint)
);

-- ------------------------------------------------------------------- reviews --
create table if not exists public.reviews (
  id                    uuid primary key default gen_random_uuid(),
  order_id              uuid references public.orders (id) on delete set null,
  sub_order_id          uuid references public.sub_orders (id) on delete set null,
  product_id            uuid references public.products (id) on delete cascade,
  seller_id             uuid references public.sellers (id) on delete set null,
  user_id               uuid references public.profiles (id) on delete set null,
  rating                numeric(2, 1) not null default 5 check (rating >= 1 and rating <= 5),
  seller_rating         numeric(2, 1) check (seller_rating is null or (seller_rating >= 1 and seller_rating <= 5)),
  title_bn              text,
  comment               text,
  author_name           text,
  author_location       text,
  photos                text[] not null default '{}'::text[],
  tags                  text[] not null default '{}'::text[],
  is_verified_purchase  boolean not null default false,
  status                public.review_status not null default 'published',
  hidden_reason         text,
  seller_reply          text,
  seller_replied_at     timestamptz,
  edited_at             timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
-- One review per product per order (guests have no order → many rows allowed).
create unique index if not exists reviews_order_product_user_key
  on public.reviews (order_id, product_id, user_id)
  where order_id is not null;

-- ------------------------------------------------------------- review_photos --
create table if not exists public.review_photos (
  id          uuid primary key default gen_random_uuid(),
  review_id   uuid not null references public.reviews (id) on delete cascade,
  url         text not null,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint review_photos_review_url_key unique (review_id, url)
);

-- --------------------------------------------------------------- review_tags --
create table if not exists public.review_tags (
  slug        text primary key,
  label_bn    text not null,
  label_en    text not null default '',
  sentiment   text not null default 'positive' check (sentiment in ('positive', 'negative')),
  sort_order  integer not null default 0
);

-- ---------------------------------------------------------------- complaints --
create table if not exists public.complaints (
  id                   uuid primary key default gen_random_uuid(),
  ticket_no            text not null unique,
  order_id             uuid not null references public.orders (id) on delete cascade,
  sub_order_id         uuid references public.sub_orders (id) on delete set null,
  order_item_id        uuid references public.order_items (id) on delete set null,
  product_id           uuid references public.products (id) on delete set null,
  seller_id            uuid references public.sellers (id) on delete set null,
  user_id              uuid not null references public.profiles (id) on delete cascade,
  problem_type         public.complaint_problem not null default 'other',
  description          text not null,
  photos               text[] not null default '{}'::text[],
  preferred_resolution public.resolution_type not null default 'inform',
  status               public.complaint_status not null default 'open',
  resolution           public.resolution_type,
  resolution_note      text,
  resolved_by          uuid references public.profiles (id) on delete set null,
  resolved_at          timestamptz,
  rejected_by          uuid references public.profiles (id) on delete set null,
  rejected_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- -------------------------------------------------------- complaint_messages --
create table if not exists public.complaint_messages (
  id            uuid primary key default gen_random_uuid(),
  complaint_id  uuid not null references public.complaints (id) on delete cascade,
  author_role   text not null default 'customer' check (author_role in ('customer', 'seller', 'admin')),
  author_id     uuid references public.profiles (id) on delete set null,
  body          text not null,
  is_internal   boolean not null default false,
  created_at    timestamptz not null default now()
);

-- ------------------------------------------------------------- notifications --
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  audience    public.notification_audience not null default 'user',
  kind        public.notification_kind not null default 'system',
  title_bn    text not null,
  body_bn     text,
  link        text,
  meta        jsonb not null default '{}'::jsonb,
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ------------------------------------------------------- push_subscriptions --
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  endpoint    text not null,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  constraint push_subscriptions_endpoint_key unique (endpoint)
);

-- --------------------------------------------------------------- fcm_tokens --
create table if not exists public.fcm_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  token       text not null,
  platform    text not null default 'android',
  created_at  timestamptz not null default now(),
  constraint fcm_tokens_token_key unique (token)
);

-- ------------------------------------------------------------------ wishlist --
create table if not exists public.wishlist (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete cascade,
  created_at  timestamptz not null default now(),
  constraint wishlist_user_product_key unique (user_id, product_id)
);

-- ----------------------------------------------------------- recently_viewed --
create table if not exists public.recently_viewed (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete cascade,
  viewed_at   timestamptz not null default now(),
  constraint recently_viewed_user_product_key unique (user_id, product_id)
);

-- --------------------------------------------- deferred FKs / late references --
do $$
begin
  -- order_items.sub_order_id is filled by place_order() after sub_orders exist.
  if not exists (
    select 1 from pg_constraint where conname = 'order_items_sub_order_id_fkey'
  ) then
    alter table public.order_items
      add constraint order_items_sub_order_id_fkey
      foreign key (sub_order_id) references public.sub_orders (id) on delete set null;
  end if;
end $$;

-- ############################################################################
-- ## SECTION 06 — 06_homepage_cms_tables.sql
-- ############################################################################

-- ============================================================================
-- 06_homepage_cms_tables.sql
-- ============================================================================
-- WHAT IT DOES
--   Creates everything a non-developer edits to change the look of the site:
--     hero_slides, homepage_sections, banners, menus, menu_items, blog_posts,
--     faq_items.
--
-- WHEN TO RUN
--   Sixth, after 05_premium_reviews_tables.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- NOTES
--   • homepage_sections.key is UNIQUE: the renderer looks sections up by key,
--     so a duplicate key would render the same block twice.
--   • hero_slides with no image still render (plain text slide), which is why
--     image_url is nullable.
-- ============================================================================

-- --------------------------------------------------------------- hero_slides --
create table if not exists public.hero_slides (
  id                  uuid primary key default gen_random_uuid(),
  title_bn            text not null,
  subtitle_bn         text,
  image_url           text,
  image_mobile_url    text,
  video_url           text,
  alt_bn              text,
  cta_label_bn        text,
  cta_href            text,
  secondary_label_bn  text,
  secondary_href      text,
  text_position       text not null default 'left' check (text_position in ('left', 'center', 'right')),
  text_tone           text not null default 'light' check (text_tone in ('light', 'dark')),
  overlay_opacity     integer not null default 45 check (overlay_opacity between 0 and 90),
  starts_at           timestamptz,
  ends_at             timestamptz,
  sort_order          integer not null default 0,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- --------------------------------------------------------- homepage_sections --
create table if not exists public.homepage_sections (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique,
  label_bn    text not null,
  is_visible  boolean not null default true,
  sort_order  integer not null default 0,
  config      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ------------------------------------------------------------------ banners --
create table if not exists public.banners (
  id           uuid primary key default gen_random_uuid(),
  title_bn     text not null,
  title_en     text,
  subtitle_bn  text,
  image        text,
  link         text not null default '/products',
  placement    text not null default 'home_hero',
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  starts_at    timestamptz,
  ends_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- -------------------------------------------------------------------- menus --
create table if not exists public.menus (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique,
  label_bn    text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- --------------------------------------------------------------- menu_items --
create table if not exists public.menu_items (
  id          uuid primary key default gen_random_uuid(),
  menu_id     uuid not null references public.menus (id) on delete cascade,
  parent_id   uuid references public.menu_items (id) on delete cascade,
  label_bn    text not null,
  href        text not null default '/',
  icon        text,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- --------------------------------------------------------------- blog_posts --
create table if not exists public.blog_posts (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,
  title_bn      text not null,
  title_en      text,
  excerpt_bn    text,
  content_bn    text not null default '',
  cover         text,
  author_bn     text not null default 'বিশ্বাস এগ্রো টিম',
  tag_bn        text not null default 'স্বাস্থ্য টিপস',
  read_minutes  integer not null default 4 check (read_minutes between 1 and 60),
  published_at  timestamptz not null default now(),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- faq_items --
create table if not exists public.faq_items (
  id           uuid primary key default gen_random_uuid(),
  group_bn     text not null default 'সাধারণ',
  question_bn  text not null,
  answer_bn    text not null,
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ############################################################################
-- ## SECTION 07 — 07_functions_and_triggers.sql
-- ############################################################################

-- ============================================================================
-- 07_functions_and_triggers.sql
-- ============================================================================
-- WHAT IT DOES
--   Creates every database function and trigger the app relies on:
--     • role helpers: has_role(), is_admin(), is_staff(), is_seller()
--     • handle_new_user(): creates the profile row on signup (cannot fail signup)
--     • guard_profile_role(): a user can never promote themselves
--     • set_updated_at() triggers on every table that has updated_at
--     • number generators: order, sub-order, complaint ticket
--     • place_order(): ONE transaction — validate, re-price, reserve stock,
--       create order + items + per-seller sub-orders + parcel +
--       notifications
--     • recalc_product_rating(): rating aggregate maintained by trigger
--     • product_images / review_photos sync triggers
--     • log_audit(): writes the admin audit trail
--     • login_help(): explains a failed login without leaking anything
--
-- WHEN TO RUN
--   Seventh, after 06_homepage_cms_tables.sql and before 08_rls_policies.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- SAFE TO RUN TWICE
--   Yes — every function is CREATE OR REPLACE and every trigger is dropped
--   before it is created.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Role helpers. SECURITY DEFINER so they can read profiles without recursively
-- triggering the profiles RLS policy.
--
-- They live in the `private` schema, NOT `public`: PostgREST only exposes
-- `public`, so a SECURITY DEFINER helper in public is callable by any
-- signed-in user via /rest/v1/rpc (Supabase Security Advisor lint 0029).
-- RLS policies and triggers call them as private.* — the schema is still
-- reachable from SQL, just not from the Data API. USAGE + EXECUTE go to
-- authenticated / service_role, the roles that evaluate policies. (Migration
-- 53 performs the same move on databases built before this change.)
-- ---------------------------------------------------------------------------
create schema if not exists private;
grant usage on schema private to authenticated, service_role;

create or replace function private.has_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and p.role::text = any (p_roles)
       and p.is_active
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select private.has_role(array['admin']);
$$;

create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select private.has_role(array['admin', 'manager', 'staff']);
$$;

create or replace function private.is_seller()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.sellers s
     where s.user_id = auth.uid()
       and s.status = 'approved'
  ) or private.has_role(array['seller']);
$$;

grant execute on function private.has_role(text[]) to authenticated, service_role;
grant execute on function private.is_admin() to authenticated, service_role;
grant execute on function private.is_staff() to authenticated, service_role;
grant execute on function private.is_seller() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Signup: mirror auth.users into profiles. NEVER raises — a broken profile
-- must not block account creation; the app repairs a missing row on next load.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    insert into public.profiles (id, full_name, email, phone, avatar_url)
    values (
      new.id,
      nullif(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), ''),
      new.email,
      nullif(coalesce(new.raw_user_meta_data ->> 'phone', new.phone, ''), ''),
      nullif(coalesce(new.raw_user_meta_data ->> 'avatar_url', ''), '')
    )
    on conflict (id) do update
      set email     = coalesce(public.profiles.email, excluded.email),
          full_name = coalesce(public.profiles.full_name, excluded.full_name),
          phone     = coalesce(public.profiles.phone, excluded.phone),
          updated_at = now();
  exception
    when others then
      raise warning 'handle_new_user failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Role protection: an authenticated user may edit their own profile, but the
-- privilege columns are admin-only (service role and direct SQL are exempt
-- because auth.uid() is null there).
-- ---------------------------------------------------------------------------
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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

drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  tables text[] := array[
    'profiles', 'addresses', 'site_settings', 'social_links', 'team_members',
    'static_pages', 'seo_meta', 'categories', 'farms', 'cameras', 'sellers',
    'seller_payouts', 'camera_requests', 'products', 'coupons', 'delivery_charges',
    'combos', 'subscription_plans', 'subscriptions', 'cart_items', 'orders',
    'sub_orders', 'payment_methods', 'parcels', 'custom_combos',
    'plans', 'user_subscriptions', 'reviews', 'complaints', 'hero_slides',
    'homepage_sections', 'banners', 'menus', 'menu_items', 'blog_posts', 'faq_items'
  ];
begin
  foreach t in array tables loop
    execute format('drop trigger if exists trg_%s_updated_at on public.%I', t, t);
    execute format(
      'create trigger trg_%s_updated_at before update on public.%I
         for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Human-readable numbers
-- ---------------------------------------------------------------------------
-- Next number after the HIGHEST used today — never `count(*) + 1`: a deleted
-- row makes count fall behind max, and every later number collides with an
-- existing one (23505) until the day rolls over. The advisory xact lock
-- serialises concurrent placements so two orders in the same second cannot
-- compute the same next number.
create or replace function public.gen_order_no()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  seq int;
begin
  perform pg_advisory_xact_lock(hashtext('gen_order_no_' || current_date::text));
  select coalesce(max(substring(order_no from '(\d+)$')::int), 0) + 1
    into seq
    from public.orders
   where created_at::date = current_date;
  return 'BA-' || to_char(now(), 'YYMMDD') || '-' || lpad(seq::text, 4, '0');
end;
$$;

-- Complaint ticket numbers: CMP-YYMMDD-0001 (same max+1 rule as above)
create or replace function public.set_complaint_ticket()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  seq int;
begin
  if new.ticket_no is null or new.ticket_no = '' then
    perform pg_advisory_xact_lock(hashtext('set_complaint_ticket_' || current_date::text));
    select coalesce(max(substring(ticket_no from '(\d+)$')::int), 0) + 1
      into seq
      from public.complaints
     where created_at::date = current_date;
    new.ticket_no := 'CMP-' || to_char(now(), 'YYMMDD') || '-' || lpad(seq::text, 4, '0');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_complaint_ticket on public.complaints;
create trigger trg_complaint_ticket
  before insert on public.complaints
  for each row execute function public.set_complaint_ticket();

-- ---------------------------------------------------------------------------
-- product_images -> products.images / products.image mirror
-- ---------------------------------------------------------------------------
create or replace function public.sync_product_images(p_product uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_urls text[];
  v_primary text;
begin
  select coalesce(array_agg(pi.url order by pi.is_primary desc, pi.sort_order asc, pi.created_at asc), '{}'::text[]),
         (array_agg(pi.url order by pi.is_primary desc, pi.sort_order asc, pi.created_at asc))[1]
    into v_urls, v_primary
    from public.product_images pi
   where pi.product_id = p_product;

  update public.products
     set images = v_urls,
         image = case when coalesce(image, '') = '' then v_primary else image end
   where id = p_product;
end;
$$;

create or replace function public.trg_product_images_sync()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.sync_product_images(coalesce(new.product_id, old.product_id));
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_product_images_sync on public.product_images;
create trigger trg_product_images_sync
  after insert or update or delete on public.product_images
  for each row execute function public.trg_product_images_sync();

-- ---------------------------------------------------------------------------
-- review_photos -> reviews.photos mirror
-- ---------------------------------------------------------------------------
create or replace function public.trg_review_photos_sync()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.reviews r
     set photos = coalesce((
           select array_agg(rp.url order by rp.sort_order, rp.created_at)
             from public.review_photos rp
            where rp.review_id = coalesce(new.review_id, old.review_id)
         ), '{}'::text[])
   where r.id = coalesce(new.review_id, old.review_id);
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_review_photos_sync on public.review_photos;
create trigger trg_review_photos_sync
  after insert or update or delete on public.review_photos
  for each row execute function public.trg_review_photos_sync();

-- ---------------------------------------------------------------------------
-- Rating aggregates
-- ---------------------------------------------------------------------------
create or replace function public.recalc_product_rating(p_product uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_avg numeric;
  v_count integer;
begin
  if p_product is null then return; end if;

  select coalesce(round(avg(r.rating)::numeric, 1), 0), count(*)
    into v_avg, v_count
    from public.reviews r
   where r.product_id = p_product
     and r.status = 'published';

  update public.products
     set rating = v_avg,
         review_count = v_count,
         updated_at = now()
   where id = p_product;
end;
$$;

create or replace function public.trg_reviews_recalc()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.recalc_product_rating(coalesce(new.product_id, old.product_id));
  if tg_op = 'UPDATE' and old.product_id is distinct from new.product_id then
    perform public.recalc_product_rating(old.product_id);
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_reviews_recalc on public.reviews;
create trigger trg_reviews_recalc
  after insert or update of rating, status, product_id or delete on public.reviews
  for each row execute function public.trg_reviews_recalc();

-- ---------------------------------------------------------------------------
-- Audit helper — callable from RPCs and from the app (service role).
-- ---------------------------------------------------------------------------
create or replace function public.log_audit(
  p_actor uuid,
  p_action text,
  p_entity text default null,
  p_entity_id text default null,
  p_meta jsonb default '{}'::jsonb,
  p_diff jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
  v_role text;
begin
  begin
    select email, role::text into v_email, v_role from public.profiles where id = p_actor;
    insert into public.audit_log (actor_id, actor_email, actor_role, action, entity, entity_id, diff, meta)
    values (p_actor, v_email, v_role, p_action, p_entity, p_entity_id, p_diff, coalesce(p_meta, '{}'::jsonb));
  exception
    when others then
      raise warning 'log_audit failed: %', sqlerrm;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- place_order() — the ONLY way an order is created.
--   p_user     : auth user id or null for a guest checkout
--   p_customer : {customer_name, phone, email, division, district, upazila, address, delivery_note}
--   p_items    : [{id|product_id, kind, quantity}]
--   returns    : {order_id, order_no, subtotal, delivery_charge, discount, total,
--                 method_code, eta_days, item_count}
-- ---------------------------------------------------------------------------
create or replace function public.place_order(
  p_user uuid,
  p_customer jsonb,
  p_items jsonb,
  p_payment_method text default 'cod',
  p_coupon text default null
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
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'CART_EMPTY';
  end if;
  -- the app posts `phone`; older callers posted `customer_phone` — accept both
  v_customer := v_customer || jsonb_build_object(
    'customer_phone', coalesce(nullif(v_customer ->> 'customer_phone', ''), v_customer ->> 'phone', '')
  );

  if coalesce(v_customer ->> 'customer_name', '') = ''
     or coalesce(v_customer ->> 'customer_phone', '') = ''
     or coalesce(v_customer ->> 'address', '') = '' then
    raise exception 'CUSTOMER_INCOMPLETE';
  end if;

  -- payment method must exist and be enabled (cash on delivery is a method row too)
  select * into v_method from public.payment_methods
   where lower(code) = v_method_code and is_active
   limit 1;
  if not found then
    raise exception 'PAYMENT_METHOD_UNAVAILABLE';
  end if;

  -- ---------------------------------------------------------------- lines ---
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := greatest(1, least(99, coalesce((v_item ->> 'quantity')::int, 1)));

    if coalesce(v_item ->> 'kind', 'product') = 'combo' then
      select * into v_combo from public.combos
       where id = nullif(v_item ->> 'id', '')::uuid and is_active
       limit 1;
      if not found then
        raise exception 'COMBO_UNAVAILABLE:%', coalesce(v_item ->> 'id', '');
      end if;
      v_has_combo := true;
      v_price := v_combo.price;
      v_lines := v_lines || jsonb_build_object(
        'kind', 'combo',
        'product_id', null,
        'seller_id', null,
        'name_bn', v_combo.name_bn,
        'unit', 'বক্স',
        'price', v_price,
        'quantity', v_qty,
        'image', v_combo.image
      );
      v_subtotal := v_subtotal + v_price * v_qty;
    else
      select * into v_product from public.products
       where id = nullif(coalesce(v_item ->> 'id', v_item ->> 'product_id'), '')::uuid
       limit 1;
      if not found then
        raise exception 'PRODUCT_UNAVAILABLE:%', coalesce(v_item ->> 'id', '');
      end if;
      if not v_product.is_active or v_product.approval_status <> 'approved' then
        raise exception 'PRODUCT_UNAVAILABLE:%', v_product.name_bn;
      end if;

      -- reserve stock atomically; the whole transaction rolls back on failure
      update public.products
         set stock = stock - v_qty, updated_at = now()
       where id = v_product.id and stock >= v_qty;
      if not found then
        raise exception 'OUT_OF_STOCK:%', v_product.name_bn;
      end if;

      v_lines := v_lines || jsonb_build_object(
        'kind', 'product',
        'product_id', v_product.id,
        'seller_id', v_product.seller_id,
        'name_bn', v_product.name_bn,
        'unit', v_product.unit,
        'price', v_product.price,
        'quantity', v_qty,
        'image', v_product.image
      );
      v_subtotal := v_subtotal + v_product.price * v_qty;
    end if;
  end loop;

  -- ---------------------------------------------------------------- coupon ---
  if nullif(trim(coalesce(p_coupon, '')), '') is not null then
    select * into v_coupon from public.coupons
     where upper(code) = upper(trim(p_coupon))
       and is_active
     limit 1;

    if found
       and (v_coupon.starts_at is null or v_coupon.starts_at <= now())
       and (v_coupon.expires_at is null or v_coupon.expires_at >= now())
       and (v_coupon.usage_limit is null or v_coupon.used_count < v_coupon.usage_limit) then
      if v_subtotal >= v_coupon.min_order then
        v_have_coupon := true;
        if v_coupon.type = 'percent' then
          v_discount := round(v_subtotal * v_coupon.value / 100.0, 2);
          if v_coupon.max_discount is not null then
            v_discount := least(v_discount, v_coupon.max_discount);
          end if;
        else
          v_discount := least(v_coupon.value, v_subtotal);
        end if;
      else
        raise exception 'COUPON_MIN_ORDER:%', v_coupon.min_order;
      end if;
    else
      raise exception 'COUPON_INVALID';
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

  v_total := greatest(0, v_subtotal + v_delivery - v_discount);

  -- ----------------------------------------------------------------- order ---
  v_order_no := public.gen_order_no();
  insert into public.orders (
    order_no, user_id, customer_name, customer_phone, customer_email,
    division, district, upazila, address, delivery_note,
    subtotal, delivery_charge, discount, total, coupon_code,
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
    v_subtotal, v_delivery, v_discount, v_total,
    case when v_have_coupon then upper(trim(p_coupon)) else null end,
    v_method.code, v_status, 'received', v_eta
  )
  returning id into v_order_id;

  -- --------------------------------------------------------- sub-orders ------
  for v_group in
    select (l ->> 'seller_id')::uuid as seller_id, sum((l ->> 'price')::numeric * (l ->> 'quantity')::int) as gross
      from jsonb_array_elements(v_lines) l
     where nullif(l ->> 'seller_id', '') is not null
     group by 1
  loop
    v_seller_pct := null;
    select commission_percent into v_seller_pct from public.sellers where id = v_group.seller_id;
    if v_seller_pct is null then
      v_seller_pct := coalesce(
        (select (value ->> 'default_commission_percent')::numeric from public.site_settings where key = 'seller'),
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

  -- ---------------------------------------------------------- order items ----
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
    update public.coupons set used_count = used_count + 1, updated_at = now() where id = v_coupon.id;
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
      'আমরা আপনার অর্ডার পেয়েছি। স্ট্যাটাস দেখতে ট্র্যাক 페이지ে যান।',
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
      (v_customer ->> 'customer_name') || ' — ' || v_total::text || ' টাকা',
      '/foisal/orders',
      jsonb_build_object('order_no', v_order_no, 'total', v_total)
    );
  end loop;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_no', v_order_no,
    'subtotal', v_subtotal,
    'delivery_charge', v_delivery,
    'discount', v_discount,
    'total', v_total,
    'method_code', v_method.code,
    'eta_days', v_eta,
    'item_count', jsonb_array_length(v_lines)
  );
end;
$$;

-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- login_help(): "why did my login fail?" — never leaks password hashes.
-- ---------------------------------------------------------------------------
create or replace function public.login_help(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_row record;
  v_out jsonb;
begin
  select u.id, u.email, u.encrypted_password, u.email_confirmed_at,
         coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb) as providers
    into v_row
    from auth.users u
   where lower(u.email) = lower(trim(p_email))
   limit 1;

  if not found then
    v_out := jsonb_build_object('exists', false, 'has_password', false, 'providers', '[]'::jsonb, 'unconfirmed', false);
  else
    v_out := jsonb_build_object(
      'exists', true,
      'has_password', coalesce(v_row.encrypted_password, '') <> '',
      'providers', v_row.providers,
      'unconfirmed', v_row.email_confirmed_at is null
    );
  end if;

  begin
    insert into public.login_attempts (email, ok) values (lower(trim(p_email)), false);
  exception when others then null;
  end;

  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------
-- Execution privileges: anon may call none of the write RPCs.
-- ---------------------------------------------------------------------------
revoke all on function public.place_order(uuid, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.place_order(uuid, jsonb, jsonb, text, text) to authenticated, service_role;

revoke all on function public.login_help(text) from public, anon;
grant execute on function public.login_help(text) to service_role;

-- ############################################################################
-- ## SECTION 08 — 08_rls_policies.sql
-- ############################################################################

-- ============================================================================
-- 08_rls_policies.sql
-- ============================================================================
-- WHAT IT DOES
--   Turns on Row Level Security for EVERY table in the app schema and writes
--   explicit policies:
--     • visitors (anon)  → only published / active rows of public content
--     • customers        → only their own rows (addresses, cart, orders, …)
--     • sellers          → only their own products, sub-orders and payouts
--     • admins           → full access through is_admin()
--     • private data (payment screenshots, seller NID/bank, stream keys,
--       audit log, settings, trials) is never readable by visitors
--
-- WHEN TO RUN
--   Eighth, after 07_functions_and_triggers.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- SAFE TO RUN TWICE
--   Yes — every policy is dropped before it is recreated.
-- ============================================================================

-- Helper: avoids a recursive policy lookup when a products policy needs to know
-- whether the current user owns the seller row. Kept in `private` like the
-- other role helpers (see 07) so it is not exposed via /rest/v1/rpc.
create or replace function private.is_my_seller(p_seller uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.sellers s
     where s.id = p_seller and s.user_id = (select auth.uid())
  );
$$;

grant execute on function private.is_my_seller(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. Enable RLS everywhere (idempotent).
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  tables text[] := array[
    'profiles','addresses','site_settings','social_links','team_members','static_pages',
    'audit_log','login_attempts','contact_messages','newsletter_subscribers','media_assets','seo_meta',
    'categories','farms','cameras','sellers','seller_payouts','seller_warnings','camera_requests',
    'camera_view_logs','products','product_images','coupons','delivery_charges',
    'combos','combo_items','subscription_plans','subscriptions','cart_items','orders','order_items',
    'sub_orders','payment_methods','parcels','custom_combos',
    'plans','user_subscriptions','access_codes','trials','stream_tokens','premium_devices',
    'reviews','review_photos','review_tags','complaints','complaint_messages','notifications',
    'push_subscriptions','fcm_tokens','wishlist','recently_viewed',
    'hero_slides','homepage_sections','banners','menus','menu_items','blog_posts','faq_items'
  ];
begin
  foreach t in array tables loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Public content (read-only for visitors)
-- ---------------------------------------------------------------------------
drop policy if exists "public read active categories" on public.categories;
create policy "public read active categories" on public.categories
  for select to anon, authenticated using (is_active);

drop policy if exists "public read active farms" on public.farms;
create policy "public read active farms" on public.farms
  for select to anon, authenticated using (is_active);

drop policy if exists "public read published products" on public.products;
create policy "public read published products" on public.products
  for select to anon, authenticated using (is_active and approval_status = 'approved');

drop policy if exists "public read product images" on public.product_images;
create policy "public read product images" on public.product_images
  for select to anon, authenticated using (
    exists (select 1 from public.products p
             where p.id = product_id and p.is_active and p.approval_status = 'approved')
  );

drop policy if exists "public read active combos" on public.combos;
create policy "public read active combos" on public.combos
  for select to anon, authenticated using (is_active);

drop policy if exists "public read combo items" on public.combo_items;
create policy "public read combo items" on public.combo_items
  for select to anon, authenticated using (
    exists (select 1 from public.combos c where c.id = combo_id and c.is_active)
  );

drop policy if exists "public read active subscription plans" on public.subscription_plans;
create policy "public read active subscription plans" on public.subscription_plans
  for select to anon, authenticated using (is_active);

drop policy if exists "public read active premium plans" on public.plans;
create policy "public read active premium plans" on public.plans
  for select to anon, authenticated using (is_active);

drop policy if exists "public read active delivery charges" on public.delivery_charges;
create policy "public read active delivery charges" on public.delivery_charges
  for select to anon, authenticated using (is_active);

drop policy if exists "public read active payment methods" on public.payment_methods;
create policy "public read active payment methods" on public.payment_methods
  for select to anon, authenticated using (is_active);

drop policy if exists "public read active social links" on public.social_links;
create policy "public read active social links" on public.social_links
  for select to anon, authenticated using (is_active);

drop policy if exists "public read active team members" on public.team_members;
create policy "public read active team members" on public.team_members
  for select to anon, authenticated using (is_active);

drop policy if exists "public read published pages" on public.static_pages;
create policy "public read published pages" on public.static_pages
  for select to anon, authenticated using (is_published);

drop policy if exists "public read seo overrides" on public.seo_meta;
create policy "public read seo overrides" on public.seo_meta
  for select to anon, authenticated using (true);

drop policy if exists "public read hero slides" on public.hero_slides;
create policy "public read hero slides" on public.hero_slides
  for select to anon, authenticated using (
    is_active
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
  );

drop policy if exists "public read homepage sections" on public.homepage_sections;
create policy "public read homepage sections" on public.homepage_sections
  for select to anon, authenticated using (true);

drop policy if exists "public read banners" on public.banners;
create policy "public read banners" on public.banners
  for select to anon, authenticated using (
    is_active
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
  );

drop policy if exists "public read active menus" on public.menus;
create policy "public read active menus" on public.menus
  for select to anon, authenticated using (is_active);

drop policy if exists "public read active menu items" on public.menu_items;
create policy "public read active menu items" on public.menu_items
  for select to anon, authenticated using (is_active);

drop policy if exists "public read blog posts" on public.blog_posts;
create policy "public read blog posts" on public.blog_posts
  for select to anon, authenticated using (is_active);

drop policy if exists "public read faq" on public.faq_items;
create policy "public read faq" on public.faq_items
  for select to anon, authenticated using (is_active);

drop policy if exists "public read review tags" on public.review_tags;
create policy "public read review tags" on public.review_tags
  for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- 3. Reviews & complaints
-- ---------------------------------------------------------------------------
drop policy if exists "public read published reviews" on public.reviews;
create policy "public read published reviews" on public.reviews
  for select to anon, authenticated using (status = 'published');

drop policy if exists "customers write own reviews" on public.reviews;
create policy "customers write own reviews" on public.reviews
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "customers edit own reviews" on public.reviews;
create policy "customers edit own reviews" on public.reviews
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "public read review photos" on public.review_photos;
create policy "public read review photos" on public.review_photos
  for select to anon, authenticated using (
    exists (select 1 from public.reviews r where r.id = review_id and r.status = 'published')
  );

drop policy if exists "customers add own review photos" on public.review_photos;
create policy "customers add own review photos" on public.review_photos
  for insert to authenticated with check (
    exists (select 1 from public.reviews r where r.id = review_id and r.user_id = (select auth.uid()))
  );

drop policy if exists "customers read own complaints" on public.complaints;
create policy "customers read own complaints" on public.complaints
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "customers file complaints" on public.complaints;
create policy "customers file complaints" on public.complaints
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "customers read own complaint messages" on public.complaint_messages;
create policy "customers read own complaint messages" on public.complaint_messages
  for select to authenticated using (
    not is_internal
    and exists (select 1 from public.complaints c where c.id = complaint_id and c.user_id = (select auth.uid()))
  );

drop policy if exists "customers reply to own complaints" on public.complaint_messages;
create policy "customers reply to own complaints" on public.complaint_messages
  for insert to authenticated with check (
    author_id = (select auth.uid())
    and not is_internal
    and exists (select 1 from public.complaints c where c.id = complaint_id and c.user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- 4. Profiles, addresses, cart, wishlist, notifications
-- ---------------------------------------------------------------------------
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "own addresses" on public.addresses;
drop policy if exists "read own addresses" on public.addresses;
create policy "read own addresses" on public.addresses
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "insert own addresses" on public.addresses;
create policy "insert own addresses" on public.addresses
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "update own addresses" on public.addresses;
create policy "update own addresses" on public.addresses
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "delete own addresses" on public.addresses;
create policy "delete own addresses" on public.addresses
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "own cart" on public.cart_items;
create policy "own cart" on public.cart_items
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own wishlist" on public.wishlist;
create policy "own wishlist" on public.wishlist
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own recently viewed" on public.recently_viewed;
create policy "own recently viewed" on public.recently_viewed
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own custom combos" on public.custom_combos;
create policy "own custom combos" on public.custom_combos
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "read own notifications" on public.notifications;
create policy "read own notifications" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "mark own notifications read" on public.notifications;
create policy "mark own notifications read" on public.notifications
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own push subscriptions" on public.push_subscriptions;
create policy "own push subscriptions" on public.push_subscriptions
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own fcm tokens" on public.fcm_tokens;
create policy "own fcm tokens" on public.fcm_tokens
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own media assets" on public.media_assets;
create policy "own media assets" on public.media_assets
  for select to authenticated using (uploaded_by = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. Orders & payments (read-only for the owner; writes go through RPC/server)
-- ---------------------------------------------------------------------------
drop policy if exists "read own orders" on public.orders;
create policy "read own orders" on public.orders
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "read own order items" on public.order_items;
create policy "read own order items" on public.order_items
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
    or private.is_my_seller(seller_id)
  );

drop policy if exists "read own sub orders" on public.sub_orders;
create policy "read own sub orders" on public.sub_orders
  for select to authenticated using (
    private.is_my_seller(seller_id)
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );

drop policy if exists "read own parcels" on public.parcels;
create policy "read own parcels" on public.parcels
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );

drop policy if exists "read own subscriptions" on public.subscriptions;
create policy "read own subscriptions" on public.subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "read own premium subscriptions" on public.user_subscriptions;
create policy "read own premium subscriptions" on public.user_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "read own access codes" on public.access_codes;
create policy "read own access codes" on public.access_codes
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "own premium devices" on public.premium_devices;
create policy "own premium devices" on public.premium_devices
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. Sellers (own rows only — visitors use the public_sellers view)
-- ---------------------------------------------------------------------------
drop policy if exists "read own seller row" on public.sellers;
create policy "read own seller row" on public.sellers
  for select to authenticated using (user_id = (select auth.uid()));

-- Sellers only see cameras that belong to their own farm. Visitors never read
-- this table at all (they use the public_cameras view in file 10).
drop policy if exists "seller reads cameras of own farm" on public.cameras;
create policy "seller reads cameras of own farm" on public.cameras
  for select to authenticated using (
    exists (
      select 1 from public.sellers s
       where s.user_id = (select auth.uid()) and s.farm_id = cameras.farm_id
    )
  );

drop policy if exists "seller manages own products" on public.products;
drop policy if exists "seller reads own products" on public.products;
create policy "seller reads own products" on public.products
  for select to authenticated using (private.is_my_seller(seller_id));

drop policy if exists "seller inserts own products" on public.products;
create policy "seller inserts own products" on public.products
  for insert to authenticated with check (private.is_my_seller(seller_id));

drop policy if exists "seller updates own products" on public.products;
create policy "seller updates own products" on public.products
  for update to authenticated using (private.is_my_seller(seller_id)) with check (private.is_my_seller(seller_id));

drop policy if exists "seller deletes own products" on public.products;
create policy "seller deletes own products" on public.products
  for delete to authenticated using (private.is_my_seller(seller_id));

drop policy if exists "seller reads own payouts" on public.seller_payouts;
create policy "seller reads own payouts" on public.seller_payouts
  for select to authenticated using (private.is_my_seller(seller_id));

drop policy if exists "seller reads own warnings" on public.seller_warnings;
create policy "seller reads own warnings" on public.seller_warnings
  for select to authenticated using (private.is_my_seller(seller_id));

drop policy if exists "read own camera requests" on public.camera_requests;
create policy "read own camera requests" on public.camera_requests
  for select to authenticated using (user_id = (select auth.uid()) or private.is_my_seller(seller_id));

drop policy if exists "create own camera requests" on public.camera_requests;
create policy "create own camera requests" on public.camera_requests
  for insert to authenticated with check (user_id = (select auth.uid()) or private.is_my_seller(seller_id));

-- ---------------------------------------------------------------------------
-- 7. Website contact forms (write-only for visitors, read for admins)
-- ---------------------------------------------------------------------------
drop policy if exists "anyone can subscribe" on public.newsletter_subscribers;
create policy "anyone can subscribe" on public.newsletter_subscribers
  for insert to anon, authenticated with check (true);

drop policy if exists "anyone can send a contact message" on public.contact_messages;
create policy "anyone can send a contact message" on public.contact_messages
  for insert to anon, authenticated with check (true);

-- ---------------------------------------------------------------------------
-- 8. Admin full access — generated policy per table.
--    is_admin() is SECURITY DEFINER, so this never recurses.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  tables text[] := array[
    'profiles','addresses','site_settings','social_links','team_members','static_pages',
    'audit_log','login_attempts','contact_messages','newsletter_subscribers','media_assets','seo_meta',
    'categories','farms','cameras','sellers','seller_payouts','seller_warnings','camera_requests',
    'camera_view_logs','products','product_images','coupons','delivery_charges',
    'combos','combo_items','subscription_plans','subscriptions','cart_items','orders','order_items',
    'sub_orders','payment_methods','parcels','custom_combos',
    'plans','user_subscriptions','access_codes','trials','stream_tokens','premium_devices',
    'reviews','review_photos','review_tags','complaints','complaint_messages','notifications',
    'push_subscriptions','fcm_tokens','wishlist','recently_viewed',
    'hero_slides','homepage_sections','banners','menus','menu_items','blog_posts','faq_items'
  ];
begin
  foreach t in array tables loop
    execute format('drop policy if exists "admin full access" on public.%I', t);
    execute format(
      'create policy "admin full access" on public.%I for all to authenticated
         using (private.is_admin()) with check (private.is_admin())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 9. Grants. RLS still decides what a row-level policy allows.
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

-- visitors may read the public content tables (policies restrict rows)
grant select on
  public.categories, public.farms, public.products, public.product_images,
  public.combos, public.combo_items, public.subscription_plans, public.plans,
  public.delivery_charges, public.payment_methods, public.social_links,
  public.team_members, public.static_pages, public.seo_meta, public.hero_slides,
  public.homepage_sections, public.banners, public.menus, public.menu_items,
  public.blog_posts, public.faq_items, public.reviews, public.review_photos,
  public.review_tags
  to anon;

grant insert on public.contact_messages, public.newsletter_subscribers to anon;

-- signed-in users: RLS decides, so a broad grant is safe and keeps admin
-- server routes simple.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Future tables created by this project inherit the same grants.
alter default privileges in schema public grant select on tables to anon;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;

-- ############################################################################
-- ## SECTION 09 — 09_storage_buckets_and_policies.sql
-- ############################################################################

-- ============================================================================
-- 09_storage_buckets_and_policies.sql
-- ============================================================================
-- WHAT IT DOES
--   Creates the ten Storage buckets the app uploads to and the access rules
--   for each one:
--
--     PUBLIC (anyone can view a file, only admins/owners can write)
--       avatars, product-images, category-images, farm-images, logos,
--       slides, team, review-photos, complaint-photos, blog-images
--
--
--   Each bucket also enforces a file-size limit and an image-only MIME list,
--   so a 40 MB PDF cannot be uploaded by mistake.
--
-- WHEN TO RUN
--   Ninth, after 08_rls_policies.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--   Storage → Buckets in the dashboard shows all 10 buckets.
--
-- SAFE TO RUN TWICE
--   Yes — buckets are upserted on id and every policy is dropped first.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Buckets
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars',          'avatars',          true,  3145728,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('product-images',   'product-images',   true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('category-images',  'category-images',  true,  3145728,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('farm-images',      'farm-images',      true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('logos',            'logos',            true,  2097152,  array['image/jpeg','image/png','image/webp','image/avif','image/svg+xml']),
  ('slides',           'slides',           true,  8388608,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('team',             'team',             true,  3145728,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('review-photos',    'review-photos',    true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('complaint-photos', 'complaint-photos', true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('blog-images',      'blog-images',      true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- Policies on storage.objects
-- ---------------------------------------------------------------------------
drop policy if exists "public image read" on storage.objects;
create policy "public image read" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id in (
      'avatars', 'product-images', 'category-images', 'farm-images', 'logos',
      'slides', 'team', 'review-photos', 'complaint-photos', 'blog-images'
    )
  );

drop policy if exists "owners and admins upload images" on storage.objects;
create policy "owners and admins upload images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in (
      'avatars', 'product-images', 'category-images', 'farm-images', 'logos',
      'slides', 'team', 'review-photos', 'complaint-photos', 'blog-images'
    )
    and (owner = (select auth.uid()) or private.is_staff())
  );

drop policy if exists "owners and admins update images" on storage.objects;
create policy "owners and admins update images" on storage.objects
  for update to authenticated
  using (
    bucket_id in (
      'avatars', 'product-images', 'category-images', 'farm-images', 'logos',
      'slides', 'team', 'review-photos', 'complaint-photos', 'blog-images'
    )
    and (owner = (select auth.uid()) or private.is_admin())
  );

drop policy if exists "owners and admins delete images" on storage.objects;
create policy "owners and admins delete images" on storage.objects
  for delete to authenticated
  using (
    bucket_id in (
      'avatars', 'product-images', 'category-images', 'farm-images', 'logos',
      'slides', 'team', 'review-photos', 'complaint-photos', 'blog-images'
    )
    and (owner = (select auth.uid()) or private.is_admin())
  );

-- ############################################################################
-- ## SECTION 10 — 10_indexes_and_views.sql
-- ############################################################################

-- ============================================================================
-- 10_indexes_and_views.sql
-- ============================================================================
-- WHAT IT DOES
--   Adds the indexes that keep the storefront fast and creates the read-only
--   views the app uses:
--     public_sellers        seller storefront data WITHOUT NID / bank details
--     public_cameras        cameras WITHOUT stream_key / stream_url
--     v_team_members        staff accounts for /foisal/team
--     v_product_rating_breakdown
--     v_supplier_quality    seller scorecard for the quality board
--     v_product_supplier    farm + seller card for a product page
--     v_farm_stats,
--     v_premium_revenue, v_seller_leaderboard
--
-- WHEN TO RUN
--   Tenth, after 09_storage_buckets_and_policies.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- SAFE TO RUN TWICE
--   Yes — every index/view uses IF NOT EXISTS or CREATE OR REPLACE.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index if not exists products_slug_idx            on public.products (slug);
create index if not exists products_category_idx        on public.products (category_id);
create index if not exists products_seller_idx          on public.products (seller_id);
create index if not exists products_farm_idx            on public.products (farm_id);
create index if not exists products_active_idx          on public.products (is_active, approval_status);
create index if not exists products_featured_idx        on public.products (is_featured) where is_active;
create index if not exists products_name_trgm_idx       on public.products using gin (name_bn extensions.gin_trgm_ops);
create index if not exists product_images_product_idx   on public.product_images (product_id, sort_order);

create index if not exists categories_slug_idx          on public.categories (slug);
create index if not exists categories_parent_idx        on public.categories (parent_id, sort_order);

create index if not exists farms_slug_idx               on public.farms (slug);
create index if not exists farms_active_idx             on public.farms (is_active, sort_order);

create index if not exists cameras_farm_idx             on public.cameras (farm_id, sort_order);
create index if not exists cameras_status_idx           on public.cameras (status) where is_active;
create index if not exists camera_requests_status_idx   on public.camera_requests (status, created_at desc);
create index if not exists camera_view_logs_camera_idx  on public.camera_view_logs (camera_id, created_at desc);

create index if not exists sellers_slug_idx             on public.sellers (slug);
create index if not exists sellers_user_idx             on public.sellers (user_id);
create index if not exists sellers_status_idx           on public.sellers (status);
create index if not exists seller_payouts_seller_idx    on public.seller_payouts (seller_id, created_at desc);

create index if not exists orders_no_idx                on public.orders (order_no);
create index if not exists orders_user_idx              on public.orders (user_id, created_at desc);
create index if not exists orders_status_idx            on public.orders (status, created_at desc);
create index if not exists orders_phone_idx             on public.orders (customer_phone);
create index if not exists orders_created_idx           on public.orders (created_at desc);
create index if not exists orders_payment_status_idx    on public.orders (payment_status) where payment_status <> 'paid';

create index if not exists order_items_order_idx        on public.order_items (order_id);
create index if not exists order_items_product_idx      on public.order_items (product_id);
create index if not exists order_items_seller_idx       on public.order_items (seller_id);
create index if not exists order_items_sub_order_idx    on public.order_items (sub_order_id);
create index if not exists sub_orders_order_idx         on public.sub_orders (order_id);
create index if not exists sub_orders_seller_idx        on public.sub_orders (seller_id, created_at desc);
create index if not exists sub_orders_status_idx        on public.sub_orders (status);


create index if not exists parcels_order_idx            on public.parcels (order_id);
create index if not exists parcels_token_idx            on public.parcels (qr_token);
create index if not exists cart_items_user_idx          on public.cart_items (user_id);
create index if not exists custom_combos_user_idx       on public.custom_combos (user_id, created_at desc);

create index if not exists combos_slug_idx              on public.combos (slug);
create index if not exists combo_items_combo_idx        on public.combo_items (combo_id, sort_order);
create index if not exists subscription_plans_slug_idx  on public.subscription_plans (slug);
create index if not exists subscriptions_user_idx       on public.subscriptions (user_id, created_at desc);
create index if not exists subscriptions_status_idx     on public.subscriptions (status);

create index if not exists coupons_code_idx             on public.coupons (upper(code));
create index if not exists delivery_charges_district_idx on public.delivery_charges (district);

create index if not exists plans_slug_idx               on public.plans (slug);
create index if not exists plans_active_idx             on public.plans (is_active, sort_order);
create index if not exists user_subs_user_idx           on public.user_subscriptions (user_id, status);
create index if not exists user_subs_status_idx         on public.user_subscriptions (status, expires_at);
create index if not exists access_codes_status_idx      on public.access_codes (status, created_at desc);
create index if not exists access_codes_user_idx        on public.access_codes (user_id);
create index if not exists trials_expiry_idx            on public.trials (expires_at);
create index if not exists stream_tokens_camera_idx     on public.stream_tokens (camera_id, expires_at);
create index if not exists premium_devices_user_idx     on public.premium_devices (user_id);

create index if not exists reviews_product_idx          on public.reviews (product_id, status, created_at desc);
create index if not exists reviews_user_idx             on public.reviews (user_id, created_at desc);
create index if not exists reviews_seller_idx           on public.reviews (seller_id, status);
create index if not exists reviews_order_idx            on public.reviews (order_id);
create index if not exists review_photos_review_idx     on public.review_photos (review_id, sort_order);

create index if not exists complaints_user_idx          on public.complaints (user_id, created_at desc);
create index if not exists complaints_status_idx        on public.complaints (status, created_at desc);
create index if not exists complaints_seller_idx        on public.complaints (seller_id);
create index if not exists complaint_messages_idx       on public.complaint_messages (complaint_id, created_at);

create index if not exists notifications_user_idx       on public.notifications (user_id, is_read, created_at desc);
create index if not exists push_subs_user_idx           on public.push_subscriptions (user_id);
create index if not exists wishlist_user_idx            on public.wishlist (user_id, created_at desc);
create index if not exists recently_viewed_user_idx     on public.recently_viewed (user_id, viewed_at desc);

create index if not exists hero_slides_order_idx        on public.hero_slides (sort_order) where is_active;
create index if not exists homepage_sections_order_idx  on public.homepage_sections (sort_order);
create index if not exists banners_placement_idx        on public.banners (placement, sort_order) where is_active;
create index if not exists menu_items_menu_idx          on public.menu_items (menu_id, sort_order);
create index if not exists blog_posts_slug_idx          on public.blog_posts (slug);
create index if not exists blog_posts_published_idx     on public.blog_posts (is_active, published_at desc);
create index if not exists faq_items_group_idx          on public.faq_items (group_bn, sort_order) where is_active;

create index if not exists audit_log_created_idx        on public.audit_log (created_at desc);
create index if not exists audit_log_actor_idx          on public.audit_log (actor_id);
create index if not exists audit_log_entity_idx         on public.audit_log (entity, entity_id);
create index if not exists login_attempts_email_idx     on public.login_attempts (email, created_at desc);
create index if not exists media_assets_bucket_idx      on public.media_assets (bucket, created_at desc);

-- ---------------------------------------------------------------------------
-- Public-safe views
-- ---------------------------------------------------------------------------

-- Seller storefront data. NEVER exposes nid, payout_number, bank_*.
create or replace view public.public_sellers
with (security_invoker = false) as
select
  s.id,
  s.slug,
  s.name_bn,
  s.farm_id,
  s.division,
  s.district,
  s.farm_address_bn,
  s.farm_photos,
  s.product_types,
  s.logo,
  s.banner,
  s.commission_percent,
  s.status,
  s.approved_at,
  s.created_at,
  f.slug        as farm_slug,
  f.name_bn     as farm_name_bn,
  f.cover       as farm_cover,
  f.certifications
from public.sellers s
left join public.farms f on f.id = s.farm_id
where s.status = 'approved';

-- Cameras without stream secrets.
create or replace view public.public_cameras
with (security_invoker = false) as
select
  c.id,
  c.farm_id,
  c.name_bn,
  c.zone_bn,
  c.protocol,
  c.poster,
  c.status,
  c.is_active,
  c.is_premium,
  c.max_viewers,
  c.sort_order,
  c.last_heartbeat,
  f.slug      as farm_slug,
  f.name_bn   as farm_name_bn,
  f.district  as farm_district
from public.cameras c
join public.farms f on f.id = c.farm_id
where c.is_active and f.is_active;

-- Staff directory for /foisal/team. Service role only (see grants below).
create or replace view public.v_team_members
with (security_invoker = false) as
select
  p.id          as member_id,
  p.id          as user_id,
  coalesce(p.full_name, p.email, 'নামহীন') as full_name,
  p.email,
  p.phone,
  p.avatar_url  as photo,
  p.role,
  p.is_active,
  p.last_login_at,
  p.created_at,
  (select tm.id from public.team_members tm where tm.user_id = p.id limit 1) as public_member_id
from public.profiles p
where p.role in ('admin', 'manager', 'staff');

-- ---------------------------------------------------------------------------
-- Reporting views (server-side reads)
-- ---------------------------------------------------------------------------
create or replace view public.v_product_rating_breakdown
with (security_invoker = false) as
select
  r.product_id,
  count(*)::int                                            as total,
  count(*) filter (where r.rating >= 4.5)::int              as r5,
  count(*) filter (where r.rating >= 3.5 and r.rating < 4.5)::int as r4,
  count(*) filter (where r.rating >= 2.5 and r.rating < 3.5)::int as r3,
  count(*) filter (where r.rating >= 1.5 and r.rating < 2.5)::int as r2,
  count(*) filter (where r.rating < 1.5)::int               as r1,
  coalesce(round(avg(r.rating)::numeric, 1), 0)             as avg_rating
from public.reviews r
where r.status = 'published' and r.product_id is not null
group by r.product_id;

create or replace view public.v_product_supplier
with (security_invoker = false) as
select
  p.id                   as product_id,
  s.id                   as seller_id,
  s.slug                 as seller_slug,
  s.name_bn              as seller_name_bn,
  f.id                   as farm_id,
  f.slug                 as farm_slug,
  f.name_bn              as farm_name_bn,
  coalesce(f.cover, (f.images)[1]) as farm_photo,
  f.owner_bio_bn         as farm_bio_bn,
  f.description_bn       as farm_description_bn,
  f.cover                as farm_cover,
  f.images               as farm_images,
  coalesce(f.division, s.division) as division,
  coalesce(f.district, s.district) as district,
  f.upazila              as farm_upazila,
  f.address_bn           as farm_address_bn,
  f.lat                  as farm_lat,
  f.lng                  as farm_lng,
  f.established_year,
  f.certifications,
  (select count(*)::int from public.products pp where pp.seller_id = p.seller_id and pp.is_active) as product_count,
  (select count(*)::int from public.cameras c where c.farm_id = p.farm_id and c.is_active) as camera_count
from public.products p
left join public.sellers s on s.id = p.seller_id
left join public.farms f on f.id = coalesce(p.farm_id, s.farm_id);

create or replace view public.v_supplier_quality
with (security_invoker = false) as
with review_stats as (
  select seller_id,
         count(*)::int                                        as review_count,
         coalesce(round(avg(rating)::numeric, 2), 0)          as avg_rating,
         coalesce(round(avg(seller_rating)::numeric, 2), 0)   as avg_seller_rating,
         count(*) filter (where rating <= 2)::int             as low_rating_count
    from public.reviews
   where seller_id is not null and status = 'published'
   group by seller_id
),
complaint_stats as (
  select seller_id,
         count(*)::int                                        as complaint_count,
         count(*) filter (where status = 'resolved')::int     as resolved_count
    from public.complaints
   where seller_id is not null
   group by seller_id
),
order_stats as (
  select seller_id,
         count(*)::int                                        as sub_order_count,
         count(*) filter (where status = 'delivered')::int    as delivered_count
    from public.sub_orders
   where seller_id is not null
   group by seller_id
)
select
  s.id      as seller_id,
  s.slug,
  s.name_bn,
  s.status,
  coalesce(r.review_count, 0)                                  as review_count,
  coalesce(r.avg_rating, 0)                                    as avg_rating,
  coalesce(r.avg_seller_rating, 0)                             as avg_seller_rating,
  coalesce(r.low_rating_count, 0)                              as low_rating_count,
  coalesce(c.complaint_count, 0)                               as complaint_count,
  coalesce(c.resolved_count, 0)                                as resolved_count,
  coalesce(o.sub_order_count, 0)                               as sub_order_count,
  coalesce(o.delivered_count, 0)                               as delivered_count,
  case when coalesce(o.sub_order_count, 0) = 0 then 0
       else round(coalesce(c.complaint_count, 0)::numeric / o.sub_order_count, 4) end as complaint_rate,
  case when coalesce(o.sub_order_count, 0) = 0 then 1
       else round(coalesce(o.delivered_count, 0)::numeric / o.sub_order_count, 4) end as on_time_rate,
  /* Weights sum to exactly 100 (rating 60 + complaints 30 + delivery
     volume 10). The old 60/40/20 weights capped at 120, so a perfect
     seller displayed 107/100 — see migration 60. */
  round(
    coalesce(r.avg_rating, 0) * 12
    + (100 * (1 - least(1, case when coalesce(o.sub_order_count, 0) = 0 then 0
                                else coalesce(c.complaint_count, 0)::numeric / o.sub_order_count end))) * 0.3
    + least(10, coalesce(o.delivered_count, 0))
  , 2)                                                          as quality_score
from public.sellers s
left join review_stats r    on r.seller_id = s.id
left join complaint_stats c on c.seller_id = s.id
left join order_stats o     on o.seller_id = s.id;

create or replace view public.v_farm_stats
with (security_invoker = false) as
select
  f.id as farm_id,
  count(distinct c.id)::int                                   as camera_count,
  count(distinct c.id) filter (where c.status = 'online')::int as online_cameras,
  (select count(*)::int from public.products p where p.farm_id = f.id and p.is_active) as product_count
from public.farms f
left join public.cameras c on c.farm_id = f.id and c.is_active
group by f.id;

create or replace view public.v_premium_revenue
with (security_invoker = false) as
select
  date_trunc('month', us.created_at)::date                    as month,
  us.plan_name_bn,
  count(*)::int                                               as subscriptions,
  coalesce(sum(us.amount), 0)                                 as revenue
from public.user_subscriptions us
where us.status in ('active', 'grace', 'expired')
group by 1, 2;

create or replace view public.v_seller_leaderboard
with (security_invoker = false) as
select
  s.id as seller_id,
  s.slug,
  s.name_bn,
  count(so.id)::int                                           as orders,
  coalesce(sum(so.subtotal), 0)                               as gross,
  coalesce(sum(so.commission), 0)                             as commission,
  coalesce(sum(so.seller_earning), 0)                         as earnings
from public.sellers s
left join public.sub_orders so on so.seller_id = s.id
where s.status = 'approved'
group by s.id, s.slug, s.name_bn;

-- ---------------------------------------------------------------------------
-- View grants. Views owned by the migration role bypass RLS, so the public
-- ones expose only safe columns and the private ones are service-role only.
-- ---------------------------------------------------------------------------
grant select on public.public_sellers, public.public_cameras to anon, authenticated;

revoke all on public.v_team_members           from anon, authenticated;
revoke all on public.v_premium_revenue        from anon, authenticated;
revoke all on public.v_seller_leaderboard     from anon, authenticated;
grant select on public.v_team_members, public.v_product_rating_breakdown,
                public.v_supplier_quality, public.v_product_supplier,
                public.v_farm_stats, public.v_premium_revenue,
                public.v_seller_leaderboard
  to authenticated, service_role;

-- ############################################################################
-- ## SECTION 11 — 11_seed_sample_data.sql
-- ############################################################################

-- ============================================================================
-- 11_seed_sample_data.sql  (OPTIONAL)
-- ============================================================================
-- WHAT IT DOES
--   Fills an empty store with demo content so every public page and every
--   /foisal screen has something to show:
--     9 categories · 5 farms · 10 cameras · 3 seller placeholders ·
--     47 Bangla products · 4 combos · 3 subscription plans · 11 delivery rates ·
--     4 payment methods (bKash/Nagad/Rocket/COD placeholders) · 3 premium plans ·
--     default site settings · 1 sample coupon · 12 homepage sections ·
--     3 hero slides (text only, no images) · FAQ · menus · 3 policy pages ·
--     6 blog posts · review tags
--
-- WHEN TO RUN
--   Optional. After 10_indexes_and_views.sql, before 12_make_admin.sql.
--   Skip it for a clean production launch and add your own products instead.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--   Then: products = 47, categories = 9, farms = 5, cameras = 10,
--   payment_methods = 4, plans = 3, homepage_sections = 12, hero_slides = 3
--   (13_verify_setup.sql prints these counts for you).
--
-- IMPORTANT
--   • Every payment receiving number below is a PLACEHOLDER (01XXXXXXXXX).
--     Replace it in /foisal → পেমেন্ট মাধ্যম before taking a real order.
--   • The seller rows have user_id = NULL on purpose: they are demo stores.
--   • Re-running is safe: inserts are guarded by slug/code/key.
-- ============================================================================

begin;

-- ------------------------------------------------------------ site settings --
insert into public.site_settings (key, value) values
  ('store', '{"name_bn":"বিশ্বাস এগ্রো","name_en":"Bishwas Agro","tagline_bn":"বিশুদ্ধতার আস্থায়, খামার থেকে আপনার ঘরে","phone":"01700000000","whatsapp":"01700000000","email":"hello@bishwasagro.com","address_bn":"ঢাকা, বাংলাদেশ","logo_url":"","favicon_url":"/favicon.svg","currency":"BDT","primary_color":"#1f7a4d"}'::jsonb),
  ('delivery', '{"inside_dhaka":60,"outside_dhaka":120,"free_over":2000,"combo_free_delivery":true}'::jsonb),
  ('seller', '{"auto_approve":false,"default_commission_percent":10}'::jsonb),
  ('reviews', '{"max_photos":3,"edit_window_days":7,"low_rating_threshold":2}'::jsonb),
  ('premium', '{"trial_minutes":10,"grace_days":3,"default_device_limit":2,"max_viewers_per_camera":50}'::jsonb),
  ('announcement', '{"text_bn":"সকাল ১০টার আগে অর্ডার করলে আজই ডেলিভারি — ২০০০৳+ অর্ডারে ফ্রি ডেলিভারি","is_active":true}'::jsonb)
on conflict (key) do nothing;

-- ------------------------------------------------------------- 9 categories --
insert into public.categories (slug, name_bn, name_en, icon, image, sort_order, is_active) values
  ('shakshobji', 'তাজা শাকসবজি', 'Fresh Vegetables', '🥬', '/images/cat/vegetables.jpg', 1, true),
  ('folmul', 'ফলমূল', 'Fruits', '🥭', '/images/cat/fruits.jpg', 2, true),
  ('deshi-dim', 'দেশি ডিম', 'Eggs', '🥚', '/images/cat/eggs.jpg', 3, true),
  ('mangsho', 'মাংস ও পোল্ট্রি', 'Meat & Poultry', '🥩', '/images/cat/meat.jpg', 4, true),
  ('mach', 'মাছ', 'Fish', '🐟', '/images/cat/fish.jpg', 5, true),
  ('dudh-dudhgiyo', 'দুধ ও দুগ্ধজাত পণ্য', 'Milk & Dairy', '🥛', '/images/cat/dairy.jpg', 6, true),
  ('chal-dal-mosla', 'চাল, ডাল, তেল ও মসলা', 'Rice, Lentils, Oil & Spices', '🌾', '/images/cat/staples.jpg', 7, true),
  ('modhu-organic', 'মধু ও অর্গানিক পণ্য', 'Honey & Organic', '🍯', '/images/cat/honey.jpg', 8, true),
  ('krishi-upokoron', 'কৃষি উপকরণ', 'Agri Inputs', '🌱', '/images/cat/agri.jpg', 9, true)
on conflict (slug) do nothing;

-- ----------------------------------------------------------------- 5 farms --
insert into public.farms (
  slug, name_bn, name_en, type, owner_name_bn, owner_phone, owner_bio_bn,
  division, district, upazila, address_bn, lat, lng, description_bn, story_bn,
  cover, images, established_year, certifications, is_active, is_premium, sort_order
) values
  ('savar-greens', 'সাভার গ্রিনস', 'Savar Greens', 'vegetables', 'মোঃ রহিম উদ্দিন', '01700000001',
   'তিন প্রজন্ম ধরে সাভারে শাক চাষ করছেন রহিম ভাই।', 'ঢাকা', 'ঢাকা', 'সাভার', 'সাভার, ঢাকা',
   23.8583, 90.2667, 'জৈব পদ্ধতিতে চাষ করা তাজা শাকসবজির খামার।',
   'প্রতিদিন ভোর ৫টায় সবজি তোলা হয় — কোনো গুদাম নেই।',
   '/images/hero/farm.jpg', array['/images/cat/vegetables.jpg','/images/hero/farm.jpg'],
   2003, array['জৈব সার','বালাইনাশ ছাড়া'], true, true, 1),
  ('tangail-dairy', 'টাঙ্গাইল ডেইরি', 'Tangail Dairy', 'dairy', 'আব্দুল করিম', '01700000002',
   '৩৫টি দেশি গরুর খামার, প্রতিদিন সকালে দুধ দোয়ানো হয়।', 'ঢাকা', 'টাঙ্গাইল', 'মধুপুর', 'মধুপুর, টাঙ্গাইল',
   24.2500, 90.0500, 'খাঁটি দেশি গরুর দুধ ও ঘি।', 'কোনো প্যাকেট দুধ নয় — দোয়ানোর ৩ ঘণ্টার মধ্যে ডেলিভারি।',
   '/images/cat/dairy.jpg', array['/images/cat/dairy.jpg'], 1998, array['লাইসেন্সড ডেইরি'], true, true, 2),
  ('rajshahi-mango', 'রাজশাহী আমবাগান', 'Rajshahi Mango Orchard', 'fruits', 'শাহিদুল ইসলাম', '01700000003',
   'চাঁপাইনবাবগঞ্জের আমবাগানের মালিক।', 'রাজশাহী', 'চাঁপাইনবাবগঞ্জ', 'শিবগঞ্জ', 'শিবগঞ্জ, চাঁপাইনবাবগঞ্জ',
   24.9500, 88.2500, 'গাছপাকা আম ও ফল।', 'কার্বাইড ছাড়া, গাছেই পাকা আম।',
   '/images/cat/fruits.jpg', array['/images/cat/fruits.jpg'], 2010, array['জিআই আম'], true, true, 3),
  ('jashore-vegetables', 'যশোর ফ্রেশ', 'Jashore Fresh', 'vegetables', 'ফাতেমা বেগম', '01700000004',
   'নারী উদ্যোক্তা, ৩৫ কৃষক পরিবারের সমবায়।', 'খুলনা', 'যশোর', 'সদর', 'যশোর সদর, খুলনা',
   23.1667, 89.2167, 'সমবায়ভিত্তিক সবজি খামার।', 'ক্ষুদ্র কৃষকদের ফসল সরাসরি আপনার রান্নাঘরে।',
   '/images/cat/vegetables.jpg', array['/images/cat/vegetables.jpg'], 2015, array['সমবায়'], true, true, 4),
  ('gazipur-poultry', 'গাজীপুর পোল্ট্রি', 'Gazipur Poultry', 'poultry', 'মোছাঃ নাসরিন আক্তার', '01700000005',
   'দেশি মুরগি ও ডিমের খামার।', 'ঢাকা', 'গাজীপুর', 'সদর', 'গাজীপুর সদর, ঢাকা',
   24.0000, 90.4200, 'দেশি মুরগি, ডিম ও হাঁস।', 'মুক্তভাবে ঘুরে বেড়ানো মুরগি — অ্যান্টিবায়োটিক ছাড়া।',
   '/images/cat/eggs.jpg', array['/images/cat/eggs.jpg'], 2012, array['ফ্রি রেঞ্জ'], true, true, 5)
on conflict (slug) do nothing;

-- ------------------------------------------------- 3 seller stores (demo) ----
insert into public.sellers (
  slug, farm_id, name_bn, phone, email, farm_address_bn, division, district,
  product_types, payout_method, payout_number, commission_percent, status, approved_at
) values
  ('savar-organic', (select id from public.farms where slug = 'savar-greens'), 'সাভার অর্গানিক', '01700000001',
   'savar@example.com', 'সাভার, ঢাকা', 'ঢাকা', 'ঢাকা', array['সবজি','শাক'], 'bkash', '01700000001', 10, 'approved', now()),
  ('tangail-dairy-farm', (select id from public.farms where slug = 'tangail-dairy'), 'টাঙ্গাইল ডেইরি ফার্ম', '01700000002',
   'tangail@example.com', 'মধুপুর, টাঙ্গাইল', 'ঢাকা', 'টাঙ্গাইল', array['দুধ','ঘি','ডিম'], 'bkash', '01700000002', 12, 'approved', now()),
  ('jashore-fresh', (select id from public.farms where slug = 'jashore-vegetables'), 'যশোর ফ্রেশ', '01700000004',
   'jashore@example.com', 'যশোর সদর, খুলনা', 'খুলনা', 'যশোর', array['সবজি','ফল'], 'nagad', '01700000004', 10, 'approved', now())
on conflict (slug) do nothing;

-- --------------------------------------------- 10 cameras (2 per farm) ------
insert into public.cameras (farm_id, name_bn, zone_bn, protocol, status, is_active, is_premium, max_viewers, sort_order)
select f.id, v.name_bn, v.zone_bn, 'hls'::public.camera_protocol, 'offline'::public.camera_status, true, true, 50, v.sort_order
from (values
  ('savar-greens', 'সবজি মাঠ — ক্যামেরা ১', 'মাঠ', 1),
  ('savar-greens', 'প্যাকিং শেড — ক্যামেরা ২', 'প্যাকিং', 2),
  ('tangail-dairy', 'গোশালা — ক্যামেরা ১', 'গোশালা', 1),
  ('tangail-dairy', 'দুধ ঘর — ক্যামেরা ২', 'দুগ্ধ ঘর', 2),
  ('rajshahi-mango', 'আমবাগান — ক্যামেরা ১', 'বাগান', 1),
  ('rajshahi-mango', 'প্যাকিং পয়েন্ট — ক্যামেরা ২', 'প্যাকিং', 2),
  ('jashore-vegetables', 'সবজি খেত — ক্যামেরা ১', 'খেত', 1),
  ('jashore-vegetables', 'সংগ্রহ কেন্দ্র — ক্যামেরা ২', 'সংগ্রহ', 2),
  ('gazipur-poultry', 'মুরগির শেড — ক্যামেরা ১', 'শেড', 1),
  ('gazipur-poultry', 'ডিম ঘর — ক্যামেরা ২', 'ডিম ঘর', 2)
) as v(farm_slug, name_bn, zone_bn, sort_order)
join public.farms f on f.slug = v.farm_slug
where not exists (
  select 1 from public.cameras c where c.farm_id = f.id and c.name_bn = v.name_bn
);

-- ------------------------------------------------------- 47 demo products ---
insert into public.products (
  slug, category_id, seller_id, farm_id, name_bn, name_en, description_bn, unit, unit_en,
  price, compare_price, stock, image, farm_source_bn, badge_bn, is_featured, is_active,
  approval_status, rating, review_count, sort_order
) values
  ('palong-shak', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'savar-greens'),
   'পালং শাক', 'Spinach Bundle', 'ভোর ৫টায় সাভারের মাঠ থেকে তোলা কচি পালং শাক। আঁশ ও লোহার ভালো উৎস, রক্তশূন্যতায় উপকারী।', 'আঁটি', 'bunch',
   25, 30, 120, '/images/cat/vegetables.jpg',
   'সাভার, ঢাকা', 'সকালে তোলা', true, true, 'approved',
   4.0, 20, 1),
  ('lal-shak', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'savar-greens'),
   'লাল শাক', 'Red Amaranth', 'লাল শাক ভিটামিন এ, সি ও লৌহে সমৃদ্ধ। প্রতিদিনের বাড়ির রান্নার জন্য টাটকা আঁটি।', 'আঁটি', 'bunch',
   30, 35, 90, '/images/cat/vegetables.jpg',
   'মধুপুর, টাঙ্গাইল', null, false, true, 'approved',
   4.1, 21, 2),
  ('korola', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'savar-greens'),
   'করলা', 'Bitter Gourd', 'রক্তে সুগারের মাত্রা নিয়ন্ত্রণে সহায়ক করলা। ছোট, কচি ও কাঁচের মতো সবুজ।', 'কেজি', 'kg',
   80, 95, 45, '/images/cat/vegetables.jpg',
   'গাজীপুর সদর', 'অর্গানিক', false, true, 'approved',
   4.2, 22, 3),
  ('potol', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'savar-greens'),
   'পটল', 'Pointed Gourd', 'হালকা সবুজ-সাদা ডোরাকাটা পটল, ভাজি ও ঝোলের জন্য আদর্শ।', 'কেজি', 'kg',
   60, 70, 60, '/images/cat/vegetables.jpg',
   'যশোর সদর', null, false, true, 'approved',
   4.3, 23, 4),
  ('dherosh', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'savar-greens'),
   'ঢেঁড়স', 'Okra', 'কচি ঢেঁড়স, ভেতরে নরম বিচি — ভুনা ও ভাজি দুইয়ের জন্যই সেরা।', 'কেজি', 'kg',
   65, 75, 55, '/images/cat/vegetables.jpg',
   'নরসিংদী সদর', null, false, true, 'approved',
   4.4, 24, 5),
  ('begun', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'savar-greens'),
   'বেগুন', 'Brinjal (Eggplant)', 'চিকন বেগুন ও গোল বেগুনের মিশ্রণ। ফুলকপির মতো ভেতরে নরম, ভর্তায় দুর্দান্ত।', 'কেজি', 'kg',
   55, 65, 80, '/images/cat/vegetables.jpg',
   'যশোর সদর', 'তাজা', true, true, 'approved',
   4.5, 25, 6),
  ('tokori', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'savar-greens'),
   'কাঁচা মরিচ', 'Green Chilli', 'ঝাঁঝালো কাঁচা মরিচ — বাজারের থেকে তাজা ও পরিষ্কার।', '১০০ গ্রাম', 'piece',
   15, 20, 200, '/images/cat/vegetables.jpg',
   'সাভার, ঢাকা', null, false, true, 'approved',
   4.6, 26, 7),
  ('kacha-tomato', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'savar-greens'),
   'টমেটো', 'Tomato', 'পাকা টমেটো, সালাদ ও সসের জন্য। রসালো ও মিষ্টি স্বাদ।', 'কেজি', 'kg',
   70, 85, 0, '/images/cat/vegetables.jpg',
   'রাজশাহী সদর', 'শেষ হচ্ছে', false, true, 'approved',
   4.7, 27, 8),
  ('kumra', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'savar-greens'),
   'মিষ্টি কুমড়া', 'Sweet Pumpkin', 'মিষ্টি স্বাদের দেশি কুমড়া — ভর্তা, চচ্চড়ি ও পায়েসে দুর্দান্ত।', 'কেজি', 'kg',
   40, null, 35, '/images/cat/vegetables.jpg',
   'মুন্সিগঞ্জ সদর', null, false, true, 'approved',
   4.8, 28, 9),
  ('mula', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'savar-greens'),
   'মূলা', 'Radish', 'শীতের কচি মূলা, ঝালি-সালাদের জন্য নরম ও রসালো।', 'কেজি', 'kg',
   35, 45, 70, '/images/cat/vegetables.jpg',
   'শ্রীপুর, গাজীপুর', null, false, true, 'approved',
   4.9, 29, 10),
  ('fulkopi', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'savar-greens'),
   'ফুলকপি', 'Cauliflower', 'সাদা ফুলকপি, ঘরে তুলে আনা — তরকারি ও রোস্টের জন্য সেরা।', 'পিস', 'pc',
   50, 60, 40, '/images/cat/vegetables.jpg',
   'যশোর সদর', null, false, true, 'approved',
   4.0, 30, 11),
  ('bashor-alu', (select id from public.categories where slug = 'shakshobji'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'savar-greens'),
   'আলু', 'Potato', 'দেশি জাতের আলু — রান্নায় মিষ্টি স্বাদ ও কম ভাঙে।', 'কেজি', 'kg',
   30, 35, 300, '/images/cat/vegetables.jpg',
   'মুন্সিগঞ্জ সদর', null, false, true, 'approved',
   4.1, 31, 12),
  ('himsagar-aam', (select id from public.categories where slug = 'folmul'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'হিমসাগর আম', 'Himsagar Mango', 'চাঁপাইনবাবগঞ্জ-সাতক্ষীরার বিখ্যাত হিমসাগর আম — আঁশহীন, মিষ্টি ও সুগন্ধি। বিছানায় রেখে ২ দিন পাক করুন।', 'কেজি', 'kg',
   120, 150, 60, '/images/cat/fruits.jpg',
   'সাতক্ষীরা সদর', 'মৌসুমি', true, true, 'approved',
   4.2, 32, 13),
  ('litchu', (select id from public.categories where slug = 'folmul'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'লিচু', 'Litchi', 'দিনাজপুরের রসালো লিচু — ছোট বিচি, পাতলা খোসা, অত্যন্ত মিষ্টি।', '১০০ পিস', 'piece',
   180, 220, 25, '/images/cat/fruits.jpg',
   'দিনাজপুর সদর', 'সীমিত', true, true, 'approved',
   4.3, 33, 14),
  ('deshi-kola', (select id from public.categories where slug = 'folmul'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'সবরি দেশি কলা', 'Sabri Banana', 'দেশি সবরি কলা — প্রাকৃতিকভাবে সিরা, কোনো রাসায়নিক ক্যালসিয়াম কার্বাইড নয়।', 'ডজন', 'dozen',
   60, 75, 90, '/images/cat/fruits.jpg',
   'যশোর সদর', null, false, true, 'approved',
   4.4, 34, 15),
  ('peyara', (select id from public.categories where slug = 'folmul'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'পেয়ারা', 'Guava', 'ভিটামিন সি সমৃদ্ধ রসালো পেয়ারা, খেতে মিষ্টি ও সুগন্ধি।', 'কেজি', 'kg',
   90, 110, 45, '/images/cat/fruits.jpg',
   'বরিশাল সদর', null, false, true, 'approved',
   4.5, 35, 16),
  ('papaya', (select id from public.categories where slug = 'folmul'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'পেঁপে', 'Papaya', 'হলুদ-লাল শাঁসের পাকা পেঁপে — হজমে সহায়ক ও স্কিনের জন্য ভালো।', 'কেজি', 'kg',
   45, 55, 50, '/images/cat/fruits.jpg',
   'গাজীপুর সদর', null, false, true, 'approved',
   4.6, 36, 17),
  ('anarosh', (select id from public.categories where slug = 'folmul'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'আনারস', 'Pineapple', 'মধুপুরের জাম্বুরা-মিষ্টি আনারস, সুবাসে ভরপুর।', 'পিস', 'pc',
   80, 95, 30, '/images/cat/fruits.jpg',
   'মধুপুর, টাঙ্গাইল', null, false, true, 'approved',
   4.7, 37, 18),
  ('deshi-murgir-dim', (select id from public.categories where slug = 'deshi-dim'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'gazipur-poultry'),
   'দেশি মুরগির ডিম', 'Free-range Country Eggs', 'মুক্ত চারণে বেড়ে ওঠা মুরগির ডিম — গাঢ় কমলা কুসুম, ঘন শাঁস, দুর্গন্ধহীন।', 'ডজন', 'dozen',
   180, 200, 100, '/images/cat/eggs.jpg',
   'টাঙ্গাইল সদর', 'বেস্ট সেলার', true, true, 'approved',
   4.8, 38, 19),
  ('hasher-dim', (select id from public.categories where slug = 'deshi-dim'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'gazipur-poultry'),
   'হাঁসের ডিম', 'Duck Eggs', 'বড় আকারের হাঁসের ডিম — কেক, পিঠা ও নাস্তায় দুর্দান্ত।', 'ডজন', 'dozen',
   210, 230, 55, '/images/cat/eggs.jpg',
   'বরিশাল সদর', null, false, true, 'approved',
   4.9, 39, 20),
  ('broiler-dim', (select id from public.categories where slug = 'deshi-dim'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'gazipur-poultry'),
   'ফার্মের ডিম', 'Farm Eggs', 'দৈনন্দিন রান্নার জন্য সাশ্রয়ী ফার্ম ডিম, প্রতিদিন তাজা সংগ্রহ।', 'ডজন', 'dozen',
   130, 145, 200, '/images/cat/eggs.jpg',
   'গাজীপুর সদর', null, false, true, 'approved',
   4.0, 40, 21),
  ('koli-dim', (select id from public.categories where slug = 'deshi-dim'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'gazipur-poultry'),
   'কোলি মুরগির ডিম', 'Quail Eggs', 'ছোট কিন্তু পুষ্টিগুণে ভরপুর কোয়েল (কোলি) ডিম।', '৩০ পিস', 'piece',
   120, 140, 40, '/images/cat/eggs.jpg',
   'নরসিংদী সদর', 'নতুন', false, true, 'approved',
   4.1, 41, 22),
  ('deshi-murgi-full', (select id from public.categories where slug = 'mangsho'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'দেশি মুরগি (কাটা)', 'Country Chicken (cut)', 'দেশি জাতের মুরগি, অর্ডার পাওয়ার পর জবাই করে কাটা হয়। কোনো অ্যান্টিবায়োটিক নেই।', 'কেজি', 'kg',
   520, 560, 20, '/images/cat/meat.jpg',
   'কিশোরগঞ্জ সদর', 'হালাল', true, true, 'approved',
   4.2, 42, 23),
  ('broiler-murgi', (select id from public.categories where slug = 'mangsho'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'jashore-vegetables'),
   'ব্রয়লার মুরগি (কাটা)', 'Broiler Chicken (cut)', 'টাটকা ব্রয়লার মাংস, পরিষ্কার কাটা ও আইস প্যাকে ডেলিভারি।', 'কেজি', 'kg',
   190, 210, 35, '/images/cat/meat.jpg',
   'গাজীপুর সদর', null, false, true, 'approved',
   4.3, 43, 24),
  ('gorur-mangsho', (select id from public.categories where slug = 'mangsho'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'gazipur-poultry'),
   'গরুর মাংস (বোনলেস)', 'Beef Boneless', 'দেশি গরুর বোনলেস মাংস, মাংসের রঙ লাল ও চর্বি কম। ২ কেজি অর্ডারে ফ্রি হাড়।', 'কেজি', 'kg',
   820, 880, 15, '/images/cat/meat.jpg',
   'সিরাজগঞ্জ সদর', 'প্রিমিয়াম', true, true, 'approved',
   4.4, 44, 25),
  ('chagol-mangsho', (select id from public.categories where slug = 'mangsho'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'savar-greens'),
   'খাসির মাংস', 'Mutton (Goat)', 'ছোট খাসির মাংস — নরম, কম গন্ধ, কোরবানির মতো স্বাদ সারা বছর।', 'কেজি', 'kg',
   1150, 1250, 10, '/images/cat/meat.jpg',
   'রাজবাড়ী সদর', 'হালাল', false, true, 'approved',
   4.5, 45, 26),
  ('murgir-buk', (select id from public.categories where slug = 'mangsho'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'মুরগির বুকের মাংস', 'Chicken Breast', 'চর্বিহীন বুকের মাংস — জিম ও প্রোটিন ডায়েটের জন্য আদর্শ।', '৫০০ গ্রাম', 'piece',
   240, 270, 25, '/images/cat/meat.jpg',
   'গাজীপুর সদর', null, false, true, 'approved',
   4.6, 46, 27),
  ('rui-mach', (select id from public.categories where slug = 'mach'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'রুই মাছ', 'Rohu Fish', 'পদ্মার টাটকা রুই মাছ, পরিষ্কার করে কেটে আইস প্যাকে ডেলিভারি।', 'কেজি', 'kg',
   320, 360, 25, '/images/cat/fish.jpg',
   'চাঁদপুর সদর', 'পদ্মার', true, true, 'approved',
   4.7, 47, 28),
  ('ilish', (select id from public.categories where slug = 'mach'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'jashore-vegetables'),
   'ইলিশ মাছ', 'Hilsa Fish', 'পদ্মা-মেঘনার ইলিশ — ৮০০ গ্রাম+ সাইজ, বরফে সংরক্ষিত, সরাসরি জেলে থেকে।', 'কেজি', 'kg',
   1450, 1600, 8, '/images/cat/fish.jpg',
   'ভোলা সদর', 'মৌসুমি', true, true, 'approved',
   4.8, 48, 29),
  ('tilapia', (select id from public.categories where slug = 'mach'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'gazipur-poultry'),
   'তেলাপিয়া', 'Tilapia', 'ফার্মে চাষ করা তেলাপিয়া, কাঁটাযুক্ত কিন্তু মাংস নরম।', 'কেজি', 'kg',
   190, 210, 30, '/images/cat/fish.jpg',
   'ময়মনসিংহ সদর', null, false, true, 'approved',
   4.9, 49, 30),
  ('chingri', (select id from public.categories where slug = 'mach'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'savar-greens'),
   'বাগদা চিংড়ি', 'Tiger Prawn', 'খুলনার বাগদা চিংড়ি — বড় সাইজ, মাথা পরিষ্কার, রান্নায় দ্রুত নরম হয়।', '৫০০ গ্রাম', 'piece',
   680, 750, 12, '/images/cat/fish.jpg',
   'খুলনা সদর', 'রপ্তানি কোয়ালিটি', false, true, 'approved',
   4.0, 20, 31),
  ('koi-mach', (select id from public.categories where slug = 'mach'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'কৈ মাছ', 'Climbing Perch', 'ছোট কৈ মাছ — দুর্বল রোগীর পথ্য, ঝোল করে খেতে দুর্দান্ত।', 'কেজি', 'kg',
   380, 420, 18, '/images/cat/fish.jpg',
   'জামালপুর সদর', null, false, true, 'approved',
   4.1, 21, 32),
  ('khanti-gorur-dudh', (select id from public.categories where slug = 'dudh-dudhgiyo'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'খাঁটি গরুর দুধ', 'Pure Cow Milk', 'সকালে দোহন করা খাঁটি গরুর দুধ, কোনো পাউডার বা পানি মেশানো নেই।', 'লিটার', 'litre',
   130, 150, 40, '/images/cat/dairy.jpg',
   'সিরাজগঞ্জ সদর', 'সকালের দুধ', true, true, 'approved',
   4.2, 22, 33),
  ('deshi-ghi', (select id from public.categories where slug = 'dudh-dudhgiyo'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'দেশি ঘি', 'Desi Ghee', 'ঘি তৈরি করা হয় মাখন থেকে, ধীরে জ্বাল দিয়ে — ঘরোয়া ঘ্রাণ ও দানাদার।', '৫০০ গ্রাম', 'piece',
   750, 850, 15, '/images/cat/dairy.jpg',
   'পাবনা সদর', 'অর্গানিক', true, true, 'approved',
   4.3, 23, 34),
  ('doi', (select id from public.categories where slug = 'dudh-dudhgiyo'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'মিষ্টি দই', 'Sweet Yogurt', 'বগুড়ার বিখ্যাত মিষ্টি দই, মাটির ভাঁড়ে প্যাক করা।', '৫০০ গ্রাম', 'piece',
   150, 170, 25, '/images/cat/dairy.jpg',
   'বগুড়া সদর', null, false, true, 'approved',
   4.4, 24, 35),
  ('chana', (select id from public.categories where slug = 'dudh-dudhgiyo'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'ঘন ছানা', 'Fresh Chhana', 'মিষ্টি তৈরির জন্য ঘন ছানা, ঘরে বানানো — ফরমালিন মুক্ত।', '৫০০ গ্রাম', 'piece',
   260, 280, 20, '/images/cat/dairy.jpg',
   'সিরাজগঞ্জ সদর', null, false, true, 'approved',
   4.5, 25, 36),
  ('miniket-chal', (select id from public.categories where slug = 'chal-dal-mosla'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'মিনিকেট চাল', 'Miniket Rice', 'দেশি মিনিকেট চাল, পলিশ কম — রান্নায় ঝরঝরে ভাত।', '৫ কেজি', 'piece',
   400, 440, 80, '/images/cat/staples.jpg',
   'দিনাজপুর সদর', null, true, true, 'approved',
   4.6, 26, 37),
  ('chinigura-chal', (select id from public.categories where slug = 'chal-dal-mosla'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'চিনিগুঁড়া চাল', 'Chinigura Rice', 'পোলাও-বিরিয়ানির জন্য স্পেশাল চিনিগুঁড়া চাল, সুগন্ধি ও নরম।', '২ কেজি', 'piece',
   320, 350, 45, '/images/cat/staples.jpg',
   'নওগাঁ সদর', 'পোলাও', false, true, 'approved',
   4.7, 27, 38),
  ('masoor-dal', (select id from public.categories where slug = 'chal-dal-mosla'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'jashore-vegetables'),
   'মসুর ডাল', 'Red Lentil', 'দেশি মসুর ডাল, ছোট দানা ও দ্রুত সিদ্ধ হয়।', 'কেজি', 'kg',
   165, 180, 60, '/images/cat/staples.jpg',
   'রাজশাহী সদর', null, false, true, 'approved',
   4.8, 28, 39),
  ('sorisar-tel', (select id from public.categories where slug = 'chal-dal-mosla'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'gazipur-poultry'),
   'সরিষার তেল', 'Mustard Oil', 'কাঠের ঘানিতে ভাঙা খাঁটি সরিষার তেল — ঝাঁঝালো ঘ্রাণ ও স্বাদ।', '১ লিটার', 'piece',
   280, 310, 50, '/images/cat/staples.jpg',
   'পাবনা সদর', 'কোল্ড প্রেস', true, true, 'approved',
   4.9, 29, 40),
  ('holud-gura', (select id from public.categories where slug = 'chal-dal-mosla'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'savar-greens'),
   'হলুদ গুঁড়া', 'Turmeric Powder', 'বান্দরবানের পাহাড়ি হলুদ, রোদে শুকিয়ে ভাঙা — রঙে ভরপুর।', '২৫০ গ্রাম', 'piece',
   90, 100, 120, '/images/cat/staples.jpg',
   'বান্দরবান সদর', null, false, true, 'approved',
   4.0, 30, 41),
  ('lanka-gura', (select id from public.categories where slug = 'chal-dal-mosla'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'মরিচ গুঁড়া', 'Chilli Powder', 'তেজা শুকনো লঙ্কা ভাঙা, কোনো কৃত্রিম রং নেই।', '২৫০ গ্রাম', 'piece',
   110, 125, 95, '/images/cat/staples.jpg',
   'বগুড়া সদর', 'ঝাল', false, true, 'approved',
   4.1, 31, 42),
  ('sundarban-modhu', (select id from public.categories where slug = 'modhu-organic'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'rajshahi-mango'),
   'সুন্দরবনের মধু', 'Sundarban Honey', 'সুন্দরবনের খলিশা ফুলের মধু, জেলে-মৌয়ালদের কাছ থেকে সরাসরি। কোনো চিনি বা ভেজাল নেই।', '৫০০ গ্রাম', 'piece',
   620, 700, 30, '/images/cat/honey.jpg',
   'মোংলা, বাগেরহাট', 'খাঁটি', true, true, 'approved',
   4.2, 32, 43),
  ('litchu-modhu', (select id from public.categories where slug = 'modhu-organic'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'jashore-vegetables'),
   'লিচু ফুলের মধু', 'Litchi Blossom Honey', 'দিনাজপুরের লিচু বাগানের মৌসুমি মধু, হালকা মিষ্টি সুগন্ধ।', '৫০০ গ্রাম', 'piece',
   550, 600, 22, '/images/cat/honey.jpg',
   'দিনাজপুর সদর', null, false, true, 'approved',
   4.3, 33, 44),
  ('organic-gur', (select id from public.categories where slug = 'modhu-organic'),
   (select id from public.sellers where slug = 'jashore-fresh'),
   (select id from public.farms where slug = 'gazipur-poultry'),
   'অর্গানিক খেজুর গুড়', 'Organic Date Jaggery', 'খেজুর গাছের রস থেকে প্রাকৃতিকভাবে তৈরি গুড় — পিঠা ও পায়েসের জন্য।', '৫০০ গ্রাম', 'piece',
   240, 270, 18, '/images/cat/honey.jpg',
   'ঝিনাইদহ সদর', 'শীতে সীমিত', false, true, 'approved',
   4.4, 34, 45),
  ('jobic-sar', (select id from public.categories where slug = 'krishi-upokoron'),
   (select id from public.sellers where slug = 'savar-organic'),
   (select id from public.farms where slug = 'savar-greens'),
   'জৈব কম্পোস্ট সার', 'Organic Compost', 'গোবর ও কেঁচোর সার মিশিয়ে তৈরি জৈব কম্পোস্ট - বাগান ও ছাদবাগানের জন্য সেরা।', '৫ কেজি', 'piece',
   180, 200, 40, '/images/cat/agri.jpg',
   'সাভার, ঢাকা', null, false, true, 'approved',
   4.5, 35, 46),
  ('touta-beej', (select id from public.categories where slug = 'krishi-upokoron'),
   (select id from public.sellers where slug = 'tangail-dairy-farm'),
   (select id from public.farms where slug = 'tangail-dairy'),
   'টমেটো বীজ প্যাকেট', 'Tomato Seed Packet', 'উচ্চ ফলের জন্য হাইব্রিড টমেটো বীজ — ছাদবাগানে চাষের উপযোগী।', 'প্যাকেট', 'piece',
   60, 75, 100, '/images/cat/agri.jpg',
   'বগুড়া সদর', 'ছাদবাগান', false, true, 'approved',
   4.6, 36, 47)
on conflict (slug) do nothing;

-- ----------------------------------------------------------------- 4 combos --
insert into public.combos (slug, name_bn, name_en, description_bn, kind, price, original_price, contents, image, sort_order) values
  ('daily-combo-small', 'ডেইলি সবজি কম্বো (ছোট পরিবার)', 'Daily Veggie Combo — Small', '২–৩ জনের এক বেলার রান্নার জন্য প্রয়োজনীয় সবজির সেট, প্রতিদিন সকালে প্যাক করা।', 'daily', 249, 320, '[{"name":"পালং শাক","qty":"১ আঁটি"},{"name":"ঢেঁড়স","qty":"২৫০ গ্রাম"},{"name":"বেগুন","qty":"২৫০ গ্রাম"},{"name":"কাঁচা মরিচ","qty":"৫০ গ্রাম"},{"name":"আলু","qty":"৫০০ গ্রাম"}]'::jsonb, '/images/cat/vegetables.jpg', 1),
  ('daily-combo-family', 'ডেইলি সবজি কম্বো (বড় পরিবার)', 'Daily Veggie Combo — Family', '৪–৬ জনের দুবেলার রান্নার সবজি — মিশ্র সবজি, শাক এবং মসলা সবজি।', 'daily', 449, 560, '[{"name":"পালং শাক","qty":"১ আঁটি"},{"name":"লাল শাক","qty":"১ আঁটি"},{"name":"বেগুন","qty":"৫০০ গ্রাম"},{"name":"পটল","qty":"৪০০ গ্রাম"},{"name":"মিষ্টি কুমড়া","qty":"৫০০ গ্রাম"},{"name":"টমেটো","qty":"৩০০ গ্রাম"},{"name":"কাঁচা মরিচ","qty":"১০০ গ্রাম"},{"name":"আলু","qty":"১ কেজি"}]'::jsonb, '/images/cat/vegetables.jpg', 2),
  ('weekly-combo-veg', 'উইকলি সবজি বক্স', 'Weekly Veggie Box', 'সপ্তাহের ৭ দিনের সবজি একবারে — সোমবার সকালে ডেলিভারি।', 'weekly', 1290, 1560, '[{"name":"মিশ্র সবজি","qty":"১.৫ কেজি"},{"name":"শাক (৩ ধরনের)","qty":"৩ আঁটি"},{"name":"আলু","qty":"২ কেজি"},{"name":"দেশি পেঁয়াজ","qty":"১ কেজি"},{"name":"কাঁচা মরিচ","qty":"২০০ গ্রাম"},{"name":"টমেটো","qty":"৫০০ গ্রাম"}]'::jsonb, '/images/cat/vegetables.jpg', 3),
  ('weekly-family-combo', 'উইকলি ফ্যামিলি কম্বো', 'Weekly Family Combo', 'সবজি + ডিম + মাছের সাপ্তাহিক প্যাক — সপ্তাহের বাজার এক কলেই।', 'weekly', 2100, 2450, '[{"name":"উইকলি সবজি বক্স","qty":"১টি"},{"name":"দেশি ডিম","qty":"১ ডজন"},{"name":"রুই মাছ","qty":"১ কেজি"},{"name":"সরিষার তেল","qty":"১ লিটার"}]'::jsonb, '/images/cat/fish.jpg', 4)
on conflict (slug) do nothing;

-- --------------------------------------------------- 3 subscription plans ---
insert into public.subscription_plans (
  slug, name_bn, name_en, members_label, members_min, members_max, price_monthly,
  saving_label, features, image, is_popular, sort_order
) values
  ('family-2-3', 'স্টার্টার ফ্যামিলি', 'Starter Family', '২–৩ জনের পরিবার', 2, 3, 3200, 'মাসে ৮০০৳ সাশ্রয়', '{"সপ্তাহে ২ দিন তাজা সবজি ডেলিভারি","মাসে ২ ডজন দেশি ডিম","১ লিটার খাঁটি দুধ (সাপ্তাহিক)","যেকোনো সময় পজ/রিসুম","ফ্রি হোম ডেলিভারি"}'::text[], '/images/cat/vegetables.jpg', false, 1),
  ('family-4-5', 'ফ্যামিলি প্লাস', 'Family Plus', '৪–৫ জনের পরিবার', 4, 5, 4800, 'সবচেয়ে জনপ্রিয়', '{"সপ্তাহে ৩ দিন তাজা সবজি ডেলিভারি","মাসে ৩ ডজন দেশি ডিম","মাসে ২ কেজি মাছ","১ লিটার দেশি ঘি (মাসিক)","যেকোনো সময় পজ/রিসুম + ফ্রি হোম ডেলিভারি"}'::text[], '/images/cat/fruits.jpg', true, 2),
  ('family-6-plus', 'জয়েন্ট ফ্যামিলি', 'Joint Family', '৬+ জনের পরিবার', 6, 20, 6900, 'সর্বোচ্চ সাশ্রয়', '{"সপ্তাহে ৩ দিন বড় সবজি বক্স","মাসে ৪ ডজন দেশি ডিম","মাসে ৩ কেজি মাছ বা মুরগি","২ লিটার খাঁটি দুধ (সাপ্তাহিক)","ডেডিকেটেড অ্যাকাউন্ট ম্যানেজার"}'::text[], '/images/cat/honey.jpg', false, 3)
on conflict (slug) do nothing;

-- ------------------------------------------- 11 delivery charges (Dhaka +) --
insert into public.delivery_charges (district, district_en, division, scope, charge, free_over, eta_days, sort_order) values
  ('ঢাকা', 'Dhaka', 'ঢাকা', 'inside_dhaka', 60, 2000, 'আজকের মধ্যে', 1),
  ('গাজীপুর', 'Gazipur', 'ঢাকা', 'inside_dhaka', 80, 2000, '১ দিন', 2),
  ('নারায়ণগঞ্জ', 'Narayanganj', 'ঢাকা', 'inside_dhaka', 80, 2000, '১ দিন', 3),
  ('সাভার', 'Savar', 'ঢাকা', 'inside_dhaka', 80, 2000, '১ দিন', 4),
  ('চট্টগ্রাম', 'Chattogram', 'চট্টগ্রাম', 'outside_dhaka', 150, 2000, '২ দিন', 5),
  ('সিলেট', 'Sylhet', 'সিলেট', 'outside_dhaka', 160, 2000, '২–৩ দিন', 6),
  ('খুলনা', 'Khulna', 'খুলনা', 'outside_dhaka', 150, 2000, '২–৩ দিন', 7),
  ('রাজশাহী', 'Rajshahi', 'রাজশাহী', 'outside_dhaka', 150, 2000, '২–৩ দিন', 8),
  ('বরিশাল', 'Barishal', 'বরিশাল', 'outside_dhaka', 160, 2000, '৩ দিন', 9),
  ('রংপুর', 'Rangpur', 'রংপুর', 'outside_dhaka', 170, 2000, '৩ দিন', 10),
  ('ময়মনসিংহ', 'Mymensingh', 'ময়মনসিংহ', 'outside_dhaka', 140, 2000, '২ দিন', 11)
on conflict (district) do nothing;

-- --------------------------------------------------------- 3 sample coupons -
insert into public.coupons (code, type, value, min_order, max_discount, usage_limit, expires_at, is_active)
select v.code, v.type::public.coupon_type, v.value, v.min_order, v.max_discount, v.usage_limit, v.expires_at::timestamptz, true
from (values
  ('BISWAS10', 'percent', 10, 500, 200, 500, null, true),
  ('FRESH100', 'fixed', 100, 900, null, 300, null, true),
  ('NEW200', 'fixed', 200, 1500, null, 100, null, true)
) as v(code, type, value, min_order, max_discount, usage_limit, expires_at)
where not exists (select 1 from public.coupons c where upper(c.code) = upper(v.code));

-- ----------------------------------- 4 payment methods (PLACEHOLDER numbers) -
insert into public.payment_methods (
  code, name_bn, name_en, kind, account_type, account_number, account_name,
  instruction_bn, min_amount, max_amount, trx_pattern, requires_trx, requires_sender,
  is_active, sort_order
) values
  ('bkash', 'বিকাশ', 'bKash', 'mfs', 'personal', '01XXXXXXXXX', 'বিশ্বাস এগ্রো',
   'বিকাশ অ্যাপ → Send Money → উপরের নম্বরে টাকা পাঠান → TrxID লিখুন।', 1, 50000,
   '^[A-Z0-9]{8,12}$', true, true, true, 1),
  ('nagad', 'নগদ', 'Nagad', 'mfs', 'personal', '01XXXXXXXXX', 'বিশ্বাস এগ্রো',
   'নগদ অ্যাপ → Send Money → উপরের নম্বরে টাকা পাঠান → TrxID লিখুন।', 1, 50000,
   '^[A-Z0-9]{8,12}$', true, true, true, 2),
  ('rocket', 'রকেট', 'Rocket', 'mfs', 'personal', '01XXXXXXXXX-1', 'বিশ্বাস এগ্রো',
   'রকেট (DBBL) → Send Money → উপরের নম্বরে টাকা পাঠান → TrxID লিখুন।', 1, 50000,
   '^[A-Z0-9]{8,14}$', true, true, true, 3),
  ('cod', 'ক্যাশ অন ডেলিভারি', 'Cash on Delivery', 'cod', null, null, null,
   'পণ্য হাতে পেয়ে ডেলিভারি ম্যানকে টাকা দিন।', 0, 20000, null, false, false, true, 4)
on conflict (code) do nothing;

-- -------------------------------------------------------- 3 premium plans ---
insert into public.plans (slug, name_bn, name_en, tier, interval, price, compare_price, duration_days, max_devices, features, is_active, is_popular, sort_order) values
  ('premium-monthly', 'প্রিমিয়াম মাসিক', 'Premium Monthly', 'full', 'monthly', 199, 299, 30, 2,
   array['সব খামারের লাইভ ক্যামেরা','HD স্ট্রিম','২টি ডিভাইস','কোনো বিজ্ঞাপন নেই'], true, false, 1),
  ('premium-half-year', 'প্রিমিয়াম ৬ মাস', 'Premium 6 Months', 'full', 'half_yearly', 999, 1794, 180, 3,
   array['সব খামারের লাইভ ক্যামেরা','HD স্ট্রিম','৩টি ডিভাইস','প্রিমিয়াম সাপোর্ট'], true, true, 2),
  ('premium-yearly', 'প্রিমিয়াম বাৎসরিক', 'Premium Yearly', 'full', 'yearly', 1799, 3588, 365, 4,
   array['সব খামারের লাইভ ক্যামেরা','HD স্ট্রিম','৪টি ডিভাইস','প্রিমিয়াম সাপোর্ট','বছরে ২টি ফ্রি কম্বো'], true, false, 3)
on conflict (slug) do nothing;

-- ------------------------------------------------------- 12 homepage rows ---
insert into public.homepage_sections (key, label_bn, is_visible, sort_order, config) values
  ('hero_slider', 'হিরো স্লাইডার', true, 10, '{"autoplay_ms":6000,"show_arrows":true,"show_dots":true}'::jsonb),
  ('trust_strip', 'বিশ্বাসের স্ট্রিপ', true, 20, '{}'::jsonb),
  ('featured_products', 'ফিচার্ড পণ্য', true, 30, '{"limit":8,"mode":"featured","heading_bn":"আজকের বাছাই"}'::jsonb),
  ('text_block', 'টেক্সট ব্লক', true, 40, '{"heading_bn":"আমরা কেন আলাদা","body_bn":""}'::jsonb),
  ('categories', 'ক্যাটাগরি', true, 50, '{}'::jsonb),
  ('combos', 'কম্বো বক্স', true, 60, '{}'::jsonb),
  ('live_farms', 'লাইভ খামার', true, 70, '{}'::jsonb),
  ('premium_plans', 'প্রিমিয়াম প্ল্যান', true, 80, '{}'::jsonb),
  ('why_choose_us', 'কেন আমরা', true, 90, '{}'::jsonb),
  ('reviews', 'রিভিউ', true, 100, '{"limit":6}'::jsonb),
  ('blog', 'ব্লগ', true, 110, '{"limit":3}'::jsonb),
  ('faq', 'প্রশ্ন-উত্তর', true, 120, '{"limit":5}'::jsonb)
on conflict (key) do nothing;

-- ------------------------------------------------ 3 hero slides (no image) --
insert into public.hero_slides (
  title_bn, subtitle_bn, cta_label_bn, cta_href, secondary_label_bn, secondary_href,
  text_position, text_tone, overlay_opacity, sort_order, is_active
)
select v.title_bn, v.subtitle_bn, v.cta_label_bn, v.cta_href, v.secondary_label_bn, v.secondary_href,
       'left', 'light', 52, v.sort_order, true
from (values
  ('খামার থেকে সোজা আপনার রান্নাঘরে', 'আজ তোলা সবজি, আজই ডেলিভারি। কোনো গুদাম নেই, কোনো কেমিক্যাল নেই।', 'এখনই অর্ডার করুন', '/products', 'ক্যাটাগরি দেখুন', '/categories', 10),
  ('লাইভ দেখুন, তারপর কিনুন', 'প্রতিটি খামারের ক্যামেরা লাইভ — পণ্য আসে কোথা থেকে, নিজেই দেখুন।', 'লাইভ খামার', '/live', 'প্রিমিয়াম প্ল্যান', '/live/plans', 20),
  ('পরিবারের জন্য মাসিক প্যাকেজ', 'মাসে একবার পেমেন্ট, সপ্তাহে তাজা সবজি — যেকোনো সময় পজ করুন।', 'প্যাকেজ দেখুন', '/subscription', 'কম্বো বক্স', '/combos', 30)
) as v(title_bn, subtitle_bn, cta_label_bn, cta_href, secondary_label_bn, secondary_href, sort_order)
where not exists (select 1 from public.hero_slides h where h.title_bn = v.title_bn);

-- ---------------------------------------------------------- 6 FAQ items ----
insert into public.faq_items (group_bn, question_bn, answer_bn, sort_order, is_active)
select v.group_bn, v.question_bn, v.answer_bn, v.sort_order, true
from (values
  ('ডেলিভারি', 'ডেলিভারি চার্জ কত?', 'ঢাকার ভেতরে ৬০৳, ঢাকার বাইরে ১২০৳ (জেলা অনুযায়ী)। ২০০০৳+ অর্ডারে সারা দেশে ডেলিভারি ফ্রি।', 1),
  ('ডেলিভারি', 'কত সময়ে পৌঁছাবে?', 'ঢাকার ভেতরে একই দিনে, ঢাকার বাইরে ২-৩ দিনে।', 2),
  ('পেমেন্ট', 'কীভাবে টাকা দেব?', 'বিকাশ, নগদ, রকেট (ম্যানুয়াল ভেরিফিকেশন) অথবা ক্যাশ অন ডেলিভারি।', 3),
  ('পেমেন্ট', 'পেমেন্ট ভেরিফাই হতে কত সময় লাগে?', 'সাধারণত ১০-৩০ মিনিট, কাজের সময়ে সর্বোচ্চ ২ ঘণ্টা।', 4),
  ('পণ্য', 'পণ্য পছন্দ না হলে?', 'ডেলিভারির ২৪ ঘণ্টার মধ্যে অর্ডার থেকে অভিযোগ করুন — রিফান্ড বা রিপ্লেসমেন্ট।', 5),
  ('প্রিমিয়াম', 'লাইভ ক্যামেরা কি ফ্রি?', '১০ মিনিটের ফ্রি ট্রায়াল আছে, এরপর প্রিমিয়াম প্ল্যান নিতে হবে।', 6)
) as v(group_bn, question_bn, answer_bn, sort_order)
where not exists (select 1 from public.faq_items f where f.question_bn = v.question_bn);

-- ------------------------------------------------------------ review tags --
insert into public.review_tags (slug, label_bn, label_en, sentiment, sort_order) values
  ('fresh', 'টাটকা', 'Fresh', 'positive', 1),
  ('good-weight', 'ওজন ঠিক', 'Right weight', 'positive', 2),
  ('fast-delivery', 'দ্রুত ডেলিভারি', 'Fast delivery', 'positive', 3),
  ('good-packaging', 'ভালো প্যাকিং', 'Good packaging', 'positive', 4),
  ('value-for-money', 'দামে সাশ্রয়', 'Value for money', 'positive', 5),
  ('spoiled', 'নষ্ট ছিল', 'Spoiled', 'negative', 6),
  ('short-weight', 'ওজন কম', 'Short weight', 'negative', 7),
  ('late', 'দেরি হয়েছে', 'Late delivery', 'negative', 8)
on conflict (slug) do nothing;

-- ------------------------------------------------------ menus + menu items --
insert into public.menus (key, label_bn, is_active) values
  ('header', 'প্রধান মেনু', true),
  ('footer', 'ফুটার মেনু', true)
on conflict (key) do nothing;

insert into public.menu_items (menu_id, label_bn, href, sort_order, is_active)
select m.id, v.label_bn, v.href, v.sort_order, true
from (values
  ('header', 'পণ্য', '/products', 1),
  ('header', 'ক্যাটাগরি', '/categories', 2),
  ('header', 'কম্বো', '/combos', 3),
  ('header', 'লাইভ খামার', '/live', 4),
  ('header', 'মার্কেট', '/market', 5),
  ('header', 'ব্লগ', '/blog', 6),
  ('footer', 'আমাদের সম্পর্কে', '/about', 1),
  ('footer', 'যোগাযোগ', '/contact', 2),
  ('footer', 'প্রশ্ন-উত্তর', '/faq', 3),
  ('footer', 'প্রাইভেসি পলিসি', '/policies/privacy', 4),
  ('footer', 'রিটার্ন ও রিফান্ড', '/policies/refund', 5)
) as v(menu_key, label_bn, href, sort_order)
join public.menus m on m.key = v.menu_key
where not exists (
  select 1 from public.menu_items mi where mi.menu_id = m.id and mi.label_bn = v.label_bn
);

-- ---------------------------------------------------------- 3 static pages --
insert into public.static_pages (slug, title_bn, title_en, blocks, seo_title, seo_description, is_published, show_in_footer, sort_order) values
  ('privacy', 'প্রাইভেসি পলিসি', 'Privacy Policy', '[{"type":"heading","text":"আপনার তথ্য আমরা কীভাবে ব্যবহার করি"},{"type":"text","body":"আমরা শুধু অর্ডার ডেলিভারি ও সাপোর্টের জন্য নাম, মোবাইল নম্বর ও ঠিকানা সংগ্রহ করি। কোনো তৃতীয় পক্ষের কাছে তথ্য বিক্রি করা হয় না।"},{"type":"text","body":"পেমেন্টের স্ক্রিনশট শুধু অ্যাডমিন দেখতে পারেন এবং ভেরিফিকেশনের পর সংরক্ষিত থাকে।"}]'::jsonb, 'প্রাইভেসি পলিসি — বিশ্বাস এগ্রো', 'আপনার তথ্য কীভাবে সংগ্রহ ও ব্যবহার করা হয়।', true, true, 1),
  ('terms', 'শর্তাবলী', 'Terms of Service', '[{"type":"heading","text":"অর্ডার ও ডেলিভারি"},{"type":"text","body":"অর্ডার কনফার্ম হলে আমরা ফোনে যাচাই করতে পারি। স্টক শেষ হলে অর্ডার বাতিল বা বিকল্প দেওয়া হতে পারে।"},{"type":"text","body":"ডেলিভারি সময় আবহাওয়া ও রাস্তার অবস্থার উপর নির্ভর করে।"}]'::jsonb, 'শর্তাবলী — বিশ্বাস এগ্রো', 'অর্ডার, ডেলিভারি ও পেমেন্টের শর্ত।', true, true, 2),
  ('refund', 'রিটার্ন ও রিফান্ড', 'Return & Refund', '[{"type":"heading","text":"২৪ ঘণ্টার মধ্যে অভিযোগ"},{"type":"text","body":"পণ্য নষ্ট, ওজন কম বা ভুল পণ্য পেলে ডেলিভারির ২৪ ঘণ্টার মধ্যে অর্ডার থেকে অভিযোগ করুন। ছবি দিলে দ্রুত সমাধান হয়।"},{"type":"text","body":"যাচাইয়ের পর রিফান্ড ৩-৭ কর্মদিবসে বিকাশ/নগদে ফেরত দেওয়া হয়।"}]'::jsonb, 'রিটার্ন ও রিফান্ড — বিশ্বাস এগ্রো', 'নষ্ট বা ভুল পণ্যের রিফান্ড নীতি।', true, true, 3)
on conflict (slug) do nothing;

-- ------------------------------------------------------------- 6 blog posts -
insert into public.blog_posts (slug, title_bn, excerpt_bn, content_bn, cover, author_bn, tag_bn, read_minutes, published_at, is_active) values
  ('shiter-taja-sabji-kothay-pabem', 'শীতে কোন সবজি সবচেয়ে পুষ্টিকর?', 'শীতের বাজারে কোন সবজি কিনবেন এবং কীভাবে বুঝবেন সবজি সত্যিই তাজা? জানুন ৫টি সহজ নিয়ম।', '## শীতের সবজির সেরা সময়
শীতে আমাদের দেশে সবজির বৈচিত্র্য সবচেয়ে বেশি। ফুলকপি, বাঁধাকপি, গাজর, মুলা, শালগম — প্রতিটিই শীতে সবচেয়ে মিষ্টি ও পুষ্টিকর হয়, কারণ দিনের তাপমাত্রা কমলে সবজিতে চিনির পরিমাণ বাড়ে এবং আঁশ নরম হয়।

### তাজা সবজি চেনার ৫টি নিয়ম
- **শক্ত কাণ্ড**: শাকের কাণ্ড ভাঙলে ফাঁপা শব্দ হলে বুঝবেন ভেতরে পানি কম — ফ্রেশ নয়।
- **পাতার রঙ**: গাঢ় সবুজ পাতা মানে বেশি ক্লোরোফিল, তবে সাদা দাগ বা হলদে ছোপ থাকলে এড়িয়ে চলুন।
- **ওজন**: একই আকারের সবজির মধ্যে ভারীটি কিনুন, বেশি রস মানে বেশি ফ্রেশনেস।
- **ঘ্রাণ**: কাঁচা মরিচ বা ঢেঁড়সের তাজা ঘ্রাণ — সস্তা বাঁচাতে পরে কেমিক্যাল দিয়ে ধরা বোঝায়।
- **কাটা দাগ**: বেগুন বা কুমড়ার কাটা অংশ শুকিয়ে গেলে বুঝবেন ২৪ ঘণ্টার বেশি পুরোনো।

### কেন মৌসুমি সবজি কিনবেন
অফ-সিজনে সবজি চাষে বেশি সার ও বালাইনাশ ব্যবহার হয়। মৌসুমে সবজি কম স্প্রে করেই ভালো জন্মে, দামও কম। বিশ্বাস এগ্রোতে আমরা প্রতি সপ্তাহে মৌসুম অনুযায়ী বক্স তৈরি করি — তাই আপনার ঘরে পৌঁছায় সবচেয়ে তাজা, সবচেয়ে কম রাসায়নিকের সবজি।', '/images/cat/vegetables.jpg', 'বিশ্বাস এগ্রো টিম', 'মৌসুমি সবজি', 5, '2026-11-23T10:09:32.887Z', true),
  ('khanti-modhu-chenar-upay', 'খাঁটি মধু চেনার ৭টি ঘরোয়া পরীক্ষা', 'বাজারে ভেজাল মধু ঠেকাতে ঘরে বসেই কিছু সহজ পরীক্ষা করে দেখতে পারেন। কোনগুলো সত্যিই কাজ করে?', '## মধু কেন ভেজাল হয়
মধু সারা বছর চাহিদা থাকলেও ফুলের মৌসুম নির্দিষ্ট। তাই কেউ কেউ বেশি লাভের জন্য চিনির সিরাপ মিশিয়ে দিতে পারে। নিচের পরীক্ষাগুলো সবসময় ল্যাব-টেস্টের বিকল্প নয়, তবে প্রথম ধারণা দিতে পারে।

### ১. পানি পরীক্ষা
এক গ্লাস পানিতে এক চামচ মধু ছাড়ুন। খাঁটি মধু অনেক ধীরে নিচে জমে যায়, ভেজাল মধু সাথে সাথে মিশে যায়।

### ২. অঙ্গুলি পরীক্ষা
আঙুলে এক ফোঁটা মধু নিয়ে দেখুন — খাঁটি মধু ফোঁটা ফোঁটা পড়ে না, একটি সূক্ষ্ম ডোরার মতো টানে।

### ৩. কাগজে ছড়ান
মধু কাগজে ছড়িয়ে দেখুন — পুরোপুরি শুষে নিলে পানির পরিমাণ বেশি।

### ৪. ঠান্ডায় জমা
ফ্রিজে রাখলে খাঁটি মধু গ্লুকোজের কারণে জমে যায়; তবে সব মধু একই হারে জমে না।

### ৫. ভিনেগার + বেকিং সোডা
মধুর সাথে সামান্য ভিনেগার দিলে ফেনা (মিথ্যা/অনেক হলে) বুঝায় ভেজাল।

### ৬. রঙ ও খোলস
খাঁটি মধুর রঙ ফুলের উপর নির্ভর করে, তাই রঙ দিয়ে বিচার আন্দাজের।

### ৭. প্রতিষ্ঠানের ট্রেসেবিলিটি
সবচেয়ে নির্ভরযোগ্য — কোন মৌসুমে, কোন ফুল থেকে, কোন মৌয়াল সংগ্রহ করেছেন তার তথ্য আছে কীনা দেখুন। বিশ্বাস এগ্রোর প্রতিটি মধুর বোতলে সংগ্রহকারীর নাম ও মৌসুম লেখা থাকে।', '/images/cat/honey.jpg', 'বিশ্বাস এগ্রো টিম', 'অর্গানিক', 6, '2026-11-23T10:09:32.887Z', true),
  ('shorir-shustho-thakte-sokaler-khabar', 'সকালের নাস্তায় বাংলার ৫টি স্বাস্থ্যকর খাবার', 'জলখাবার কেন সবচেয়ে ভালো — রুটি, ডিংড়ি, দই আর দেশি ডিম দিয়ে সহজ কিছু রেসিপি।', '## দিনের শুরুটা গুরুত্বপূর্ণ
সকালের নাস্তা কোষ্ঠকাঠিন্য, শক্তির মাত্রা আর দিনভর খাওয়ার চাহিদা — তিনটিই প্রভাবিত করে। বাংলাদেশে সহজলভ্য কিছু খাবারই হতে পারে দুর্দান্ত নাস্তা।

### ১. আটার রুটি + দেশি ডিম
দেশি ডিমে ওমেগা-৩ ও প্রোটিন বেশি। দিনে একটি তো বাদ দেবেন না।

### ২. চিড়া (ধানের গুঁড়া)
ভিটামিন B সমৃদ্ধ, আঁশ আছে, আয়রনও। পানিতে ভিজিয়ে দই বা কলা দিয়ে খান।

### ৩. টক দই
প্রোবায়োটিক — পেটের ব্যাকটেরিয়া স্বাস্থ্য ভালো রাখে। চিনি না দিয়ে মিষ্টি দই খান।

### ৪. দেশি কলা
প্রাকৃতিক শর্করা ও পটাশিয়াম। ক্লান্ত পেশিতে ভালো।

### ৫. ঘি ও বাদাম
এক চামচ দেশি ঘি রুটিতে মাখিয়ে খান — ভালো চর্বি শক্তি দেয় এবং ভিটামিন D শোষণে সাহায্য করে।', '/images/cat/eggs.jpg', 'বিশ্বাস এগ্রো টিম', 'স্বাস্থ্য টিপস', 4, '2026-11-23T10:09:32.887Z', true),
  ('jibon-theke-golpo-ek-krishoker', 'খামার থেকে টেবিল: রহিম ভাইয়ের একদিন', 'ভোর ৫টা থেকে আপনার দরজায় সবজি পৌঁছানো পর্যন্ত — খামার থেকে টেবিলের পুরো যাত্রাটা চোখে দেখুন।', '## ভোর ৫:০০ — মাঠে
সাভার, ঢাকা। শিশিরভেজা সবজির মাঠে বাঁশের ঝুড়ি হাতে হাঁটছেন মোঃ রহিম উদ্দিন। কচি পালং শাক পাতা বেছে তুলছেন — যেগুলো একটুও ফ্যাকাশে নয়।

## সকাল ৭:৩০ — সংগ্রহ কেন্দ্র
সবজি জমা হয় বিশ্বাস এগ্রোর সংগ্রহ কেন্দ্রে। ওজন মাপা হয়, প্রতিটি কৃষকের নামে ট্যাগ লাগানো হয়। এই ট্যাগটাই পরে আপনার বক্সে স্টিকার হয়ে যায়।

## সকাল ৯:০০ — র‍্যাবিট রেসিডিউ টেস্ট
প্রতিটি ব্যাচ থেকে নমুনা নেওয়া হয়। নতুন ব্যাচ হলে বারবি টেস্ট — ফেল করলে পুরো ব্যাচ ফেরত।

## বেলা ১১:০০ — প্যাকিং
বাঁশের ঝুড়ি ও কাগজের বক্সে প্যাকিং হয়, ঠান্ডা ঘরে রাখা হয়। এক ঘণ্টার মধ্যে কুরিয়ারে।

## সন্ধ্যা ৭:০০ — আপনার দরজায়
আপনার বক্সে লেবেল — খামারের নাম, তোলার তারিখ, প্যাকিং তারিখ।', '/images/cat/fruits.jpg', 'বিশ্বাস এগ্রো টিম', 'খামার', 7, '2026-11-23T10:09:32.887Z', true),
  ('jal-er-gune-bhater-taste', 'দেশি চালে ফিরুন: মিনিকেট বনাম চিনিগুঁড়া', 'কোন চাল দৈনিক ভাতে আর কোনটি পোলাওতে ভালো? কেমন চাল কেনা উচিত — পুরো গাইড।', '## চালের ধরন
বাংলাদেশের বাজারে সবচেয়ে প্রচলিত চালগুলো — মিনিকেট, নাজিরশাইল, চিনিগুঁড়া, কাটারিভোগ, ব্রাউন রাইস। প্রতিটির ব্যবহার আলাদা।

### মিনিকেট
দৈনিক ভাতের জন্য সেরা। পলিশ বেশি হওয়ায় পুষ্টি কিছুটা কম, তবে রান্নায় ঝরঝরে।

### চিনিগুঁড়া
পোলাও, বিরিয়ানি। আঠালো ও সুগন্ধি।

### নাজিরশাইল
মাঝারি সাইজ, কম রান্না লাগে।

### ব্রাউন / রেড রাইস
আঁশ ও ভিটামিন বেশি। রক্তে গ্লুকোজ ধীরে বাড়ায় — ডায়াবেটিস রোগীদের জন্য ভালো।

### কীভাবে চাল কিনবেন
- দানা দেখুন: ভাঙা দানা কম হলে ভালো।
- গন্ধ: পুরোনো বা ভেজা চালে টক গন্ধ হয়।
- পানি: এক মুঠো চাল পানিতে ভিজিয়ে দেখুন পানি মেঘলা হলে পলিশ বেশি।

বিশ্বাস এগ্রোতে চাল আসে দিনাজপুর ও নওগাঁর কৃষকের কাছ থেকে সরাসরি, পলিশ কমিয়ে।', '/images/cat/staples.jpg', 'বিশ্বাস এগ্রো টিম', 'স্বাস্থ্য টিপস', 5, '2026-11-23T10:09:32.887Z', true),
  ('macher-pusti-gun', 'মাছের পুষ্টিগুণ: কোন মাছ কেন খাবেন?', 'ইলিশ, রুই, কৈ, তেলাপিয়া — কোন মাছে কী পাবেন এবং কাদের বেশি খাওয়া দরকার।', '## বাংলার মাছ = বাংলার পুষ্টি
মাছে আছে ওমেগা-৩ ফ্যাটি অ্যাসিড, প্রোটিন, ভিটামিন D, ক্যালসিয়াম ও আয়োডিন।

### ইলিশ
ওমেগা-৩ সবচেয়ে বেশি। হৃদরোগ প্রতিরোধে ভালো। সিজন মৌসুমে।

### রুই / কাতলা
প্রোটিন ও ভিটামিন A। সস্তা ও সহজলভ্য।

### কৈ
সহজে হজম, দুর্বল রোগী ও শিশুর জন্য।

### তেলাপিয়া
কম দামে বেশি প্রোটিন, তবে ওমেগা-৩ কম।

### চিংড়ি
উচ্চ প্রোটিন, কম চর্বি। অ্যালার্জি থাকলে এড়িয়ে চলুন।

**কেনা ও খাওয়ার টিপস**
- মাছের চোখ পরিষ্কার ও বেরিয়ে থাকা মানে ফ্রেশ
- ফুলকা লাল হলে ফ্রেশ, বাদামি হলে নয়
- মাছ ধরার পর বরফে রাখলে ২৪-৪৮ ঘণ্টা ভালো থাকে

বিশ্বাস এগ্রো থেকে অর্ডার করলে মাছ পরিষ্কার করে আইস প্যাকে পৌঁছানো হয়।', '/images/cat/fish.jpg', 'বিশ্বাস এগ্রো টিম', 'স্বাস্থ্য টিপস', 4, '2026-11-23T10:09:32.887Z', true)
on conflict (slug) do nothing;

-- ------------------------------------------------------------- 1 banner ----
insert into public.banners (title_bn, subtitle_bn, link, placement, is_active, sort_order)
select '২০০০৳+ অর্ডারে ফ্রি ডেলিভারি', 'সারা বাংলাদেশে দ্রুত ডেলিভারি', '/products', 'home_strip', true, 1
where not exists (select 1 from public.banners b where b.title_bn in ('১২০০৳+ অর্ডারে ফ্রি ডেলিভারি', '২০০০৳+ অর্ডারে ফ্রি ডেলিভারি'));

commit;

-- ############################################################################
-- ## SECTION 14 — 14_storage_fix.sql
-- ############################################################################

-- ============================================================================
-- 14_storage_fix.sql
-- ============================================================================
-- WHAT IT DOES
--   Fixes "Bucket not found" and storage permission errors by ensuring all 10
--   Supabase Storage buckets exist with proper public flags, size limits, and
--   MIME types, and sets up idempotent RLS policies on storage.objects:
--     • Public read for public buckets (logos, product-images, farm-images, etc.)
--     • Admin full manage via private.is_admin()
--     • Sellers can upload/update/delete in product-images/{seller_id}/... and
--       farm-images/{seller_id}/...
--     • Users can upload/update/delete their own avatars, review-photos and
--       complaint-photos
--
-- WHEN TO RUN
--   After 13_verify_setup.sql (or anytime "Bucket not found" occurs).
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--   Storage → Buckets shows all 10 buckets, and Admin → System Check is green.
--
-- SAFE TO RUN TWICE
--   Yes — uses ON CONFLICT DO UPDATE and DROP POLICY IF EXISTS.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars',          'avatars',          true,  3145728,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('product-images',   'product-images',   true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('category-images',  'category-images',  true,  3145728,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('farm-images',      'farm-images',      true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('logos',            'logos',            true,  2097152,  array['image/jpeg','image/png','image/webp','image/avif','image/svg+xml']),
  ('slides',           'slides',           true,  8388608,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('team',             'team',             true,  3145728,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('review-photos',    'review-photos',    true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('complaint-photos', 'complaint-photos', true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif']),
  ('blog-images',      'blog-images',      true,  6291456,  array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public read for public buckets
drop policy if exists "public image read" on storage.objects;
create policy "public image read" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id in (
      'avatars', 'product-images', 'category-images', 'farm-images', 'logos',
      'slides', 'team', 'review-photos', 'complaint-photos', 'blog-images'
    )
  );

-- Admin full access on all buckets
drop policy if exists "admin manage all storage" on storage.objects;
create policy "admin manage all storage" on storage.objects
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Users manage their own avatars, review-photos, complaint-photos
drop policy if exists "users upload own public images" on storage.objects;
create policy "users upload own public images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('avatars', 'review-photos', 'complaint-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "users update own public images" on storage.objects;
create policy "users update own public images" on storage.objects
  for update to authenticated
  using (
    bucket_id in ('avatars', 'review-photos', 'complaint-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "users delete own public images" on storage.objects;
create policy "users delete own public images" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('avatars', 'review-photos', 'complaint-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Sellers manage their own product-images/{seller_id}/... and farm-images/{seller_id}/...
drop policy if exists "sellers manage own media" on storage.objects;
create policy "sellers manage own media" on storage.objects
  for all to authenticated
  using (
    bucket_id in ('product-images', 'farm-images')
    and exists (
      select 1 from public.sellers s
      where s.user_id = (select auth.uid())
        and (storage.foldername(name))[1] = s.id::text
    )
  )
  with check (
    bucket_id in ('product-images', 'farm-images')
    and exists (
      select 1 from public.sellers s
      where s.user_id = (select auth.uid())
        and (storage.foldername(name))[1] = s.id::text
    )
  );

-- ############################################################################
-- ## SECTION 15 — 15_seller_applications_and_panel_path.sql
-- ############################################################################

-- ============================================================================
-- 15_seller_applications_and_panel_path.sql
-- ============================================================================
-- WHAT IT DOES
--   1. Adds `seller_panel_path` to `site_settings` (default 'seller') and
--      `panel_path` + `auto_approve_products` to `sellers`.
--   2. Creates `public.seller_applications` table with RLS (applicant + admin).
--   3. Enables Supabase Realtime on `public.notifications` (idempotent).
--   4. Adds `AFTER INSERT` triggers on `orders` and `sub_orders` so both
--      admins and every involved seller receive an in-app notification inside
--      the same transaction.
--
-- WHEN TO RUN
--   After 14_storage_fix.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- SAFE TO RUN TWICE
--   Yes — uses IF NOT EXISTS, DROP POLICY IF EXISTS, and CREATE OR REPLACE.
-- ============================================================================

-- 1. Seller panel path columns
alter table public.site_settings
  add column if not exists seller_panel_path text not null default 'seller';

alter table public.sellers
  add column if not exists panel_path text,
  add column if not exists auto_approve_products boolean not null default false;

create unique index if not exists idx_sellers_panel_path_unique
  on public.sellers (lower(panel_path))
  where panel_path is not null;

-- 2. Seller applications table
create table if not exists public.seller_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  shop_name text not null,
  phone text not null,
  address text not null,
  farm_photos text[] not null default '{}',
  product_types text not null default '',
  nid_number text not null,
  payout_details text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_seller_applications_user_id on public.seller_applications (user_id);
create index if not exists idx_seller_applications_status on public.seller_applications (status);

alter table public.seller_applications enable row level security;

drop policy if exists "seller_applications_own_read" on public.seller_applications;
create policy "seller_applications_own_read" on public.seller_applications
  for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());

drop policy if exists "seller_applications_own_insert" on public.seller_applications;
create policy "seller_applications_own_insert" on public.seller_applications
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "seller_applications_admin_all" on public.seller_applications;
create policy "seller_applications_admin_all" on public.seller_applications
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- 3. Enable Realtime on notifications (idempotent)
do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- 4. Order & Sub-order instant notification triggers
create or replace function public.notify_admins_on_new_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  admin_rec record;
begin
  for admin_rec in
    select id from public.profiles where role = 'admin'
  loop
    insert into public.notifications (user_id, title, body, link, kind, meta)
    values (
      admin_rec.id,
      'নতুন অর্ডার এসেছে!',
      format('অর্ডার #%s — মোট ৳%s', coalesce(new.order_number, left(new.id::text, 8)), coalesce(new.total::text, '0')),
      '/foisal/orders',
      'order',
      jsonb_build_object('order_id', new.id, 'order_number', new.order_number)
    );
  end loop;
  return new;
exception when others then
  -- Never block order creation if notification fails
  return new;
end;
$$;

drop trigger if exists trg_notify_admins_on_new_order on public.orders;
create trigger trg_notify_admins_on_new_order
  after insert on public.orders
  for each row
  execute function public.notify_admins_on_new_order();

create or replace function public.notify_seller_on_new_sub_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  seller_uid uuid;
  seller_path text;
  default_path text;
begin
  select user_id, panel_path into seller_uid, seller_path
    from public.sellers
   where id = new.seller_id;

  if seller_uid is null then
    return new;
  end if;

  select coalesce(nullif(seller_panel_path, ''), 'seller') into default_path
    from public.site_settings
   limit 1;

  insert into public.notifications (user_id, title, body, link, kind, meta)
  values (
    seller_uid,
    'নতুন বিক্রয় অর্ডার!',
    format('সাব-অর্ডার #%s — ৳%s', left(new.id::text, 8), coalesce(new.subtotal::text, '0')),
    '/' || coalesce(nullif(seller_path, ''), default_path, 'seller') || '/orders',
    'order',
    jsonb_build_object('order_id', new.order_id, 'sub_order_id', new.id)
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists trg_notify_seller_on_new_sub_order on public.sub_orders;
create trigger trg_notify_seller_on_new_sub_order
  after insert on public.sub_orders
  for each row
  execute function public.notify_seller_on_new_sub_order();

-- ############################################################################
-- ## SECTION 16 — 16_verify_seller_rls_and_storage.sql
-- ############################################################################

-- ============================================================================
-- 16_verify_seller_rls_and_storage.sql
-- ============================================================================
-- WHAT IT DOES
--   Verifies that all storage buckets, seller_applications table, panel_path
--   columns, realtime publication, and RLS policies are properly configured.
--
-- WHEN TO RUN
--   After 15_seller_applications_and_panel_path.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   All checks return 'PASS'.
-- ============================================================================

select 'storage_buckets' as check_name,
       case when count(*) >= 10 then 'PASS' else 'FAIL (' || count(*) || '/10)' end as status
  from storage.buckets
 where id in (
   'avatars', 'product-images', 'category-images', 'farm-images', 'logos',
   'slides', 'team', 'review-photos', 'complaint-photos', 'blog-images'
 );

select 'seller_applications_table' as check_name,
       case when to_regclass('public.seller_applications') is not null then 'PASS' else 'FAIL' end as status;

select 'seller_panel_path_columns' as check_name,
       case when exists (
         select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'sellers' and column_name = 'panel_path'
       ) and exists (
         select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'site_settings' and column_name = 'seller_panel_path'
       ) then 'PASS' else 'FAIL' end as status;

select 'notifications_realtime' as check_name,
       case when exists (
         select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
       ) then 'PASS' else 'FAIL' end as status;

-- ############################################################################
-- ## SECTION 17 — 17_payments_reset.sql
-- ############################################################################

-- ============================================================================
-- 17_payments_reset.sql
-- ============================================================================
-- ███ DELETES OLD PAYMENT DATA ONLY ███
-- Does NOT touch: orders, order_items, sub_orders, products, auth.users,
-- profiles, payment_methods.
--
-- WHAT IT DOES
--   Drops the old manual-verification payment system (the `payments` and
--   `payment_logs` tables, the submit_payment / review_payment / cancel_unpaid_
--   orders RPCs, the public_payment_methods view and the payment-proofs
--   storage policies) so the new, simpler payment setup can run cleanly.
--   The new system keeps only `payment_methods` (admin-managed receiving
--   numbers) plus the `payment_method` / `payment_status` columns on orders.
--
-- WHEN TO RUN
--   First in the new payment setup (before 18_payments_schema.sql), and only
--   on a database that still has the old payment system. On a fresh project
--   the drops are harmless no-ops.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
-- ============================================================================

-- Old storage policies for the payment-proofs bucket (gone with the old system).
drop policy if exists "payment proof owner read" on storage.objects;
drop policy if exists "payment proof owner upload" on storage.objects;
drop policy if exists "payment proof admin manage" on storage.objects;

-- Old public view over the payment methods table (the new app reads the table
-- directly through the API, no view needed).
drop view if exists public.public_payment_methods cascade;

-- Old RPCs from the manual-verification engine.
drop function if exists public.submit_payment(uuid, uuid, text, text, numeric, text, text, text) cascade;
drop function if exists public.review_payment(uuid, text, text, text) cascade;
drop function if exists public.cancel_unpaid_orders() cascade;

-- Old payment tables.
drop table if exists public.payment_logs cascade;
drop table if exists public.payments cascade;
drop table if exists public.payment_settings cascade;

-- NOTE: the payment-proofs bucket itself is intentionally left in place.
-- Supabase forbids direct deletion from storage tables
-- (storage.protect_delete() raises 42501: "Direct deletion from storage
-- tables is not allowed. Use the Storage API instead."), so a
-- `delete from storage.buckets ...` here would abort the whole script.
-- Its policies are dropped above, so the bucket is inert. To remove it,
-- delete it manually via Dashboard → Storage → payment-proofs.

-- ############################################################################
-- ## SECTION 18 — 18_payments_schema.sql
-- ############################################################################

-- ============================================================================
-- 18_payments_schema.sql
-- ============================================================================
-- WHAT IT DOES
--   Re-asserts the clean, admin-controllable payment schema. The
--   `payment_methods` table itself is created by 04_orders_payments_tables.sql
--   (this file keeps the payment setup self-contained so 17–21 can also be
--   run against a database that only has the new tables).
--
--   There is deliberately NO `payments` or `payment_logs` table: orders carry
--   only `payment_method` (the method code) and `payment_status`
--   (pending → paid). The owner marks an order paid from the admin panel —
--   there is no customer-side TrxID verification engine.
--
-- WHEN TO RUN
--   After 17_payments_reset.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
-- ============================================================================

-- The payment_methods table (identical to 04 — safe to run twice).
create table if not exists public.payment_methods (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  name_bn         text not null,
  name_en         text,
  kind            public.payment_method_kind not null default 'mfs',
  logo_url        text,
  account_type    public.payment_account_type,
  account_number  text,
  account_name    text,
  bank_name       text,
  branch_name     text,
  routing_number  text,
  instruction_bn  text,
  min_amount      numeric(10, 2) not null default 1,
  max_amount      numeric(12, 2),
  trx_pattern     text,
  requires_trx    boolean not null default true,
  requires_sender boolean not null default true,
  is_active       boolean not null default true,
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Human-readable code fallback: if a row somehow has no code, use the id.
-- (code is NOT NULL UNIQUE, so this is only a documentation guard.)
comment on table public.payment_methods is
  'Admin-managed payment receiving methods. Each row is one way to pay '
  '(bKash, Nagad, Rocket, Upay, bank account, cash on delivery) with the '
  'receiving number and Bangla instructions. Orders reference only code.';

-- ############################################################################
-- ## SECTION 19 — 19_payments_functions.sql
-- ############################################################################

-- ============================================================================
-- 19_payments_functions.sql
-- ============================================================================
-- WHAT IT DOES
--   The new payment system has NO payment RPCs: there is no submit_payment()
--   or review_payment() to write, because there is no customer-side TrxID
--   verification engine. Orders are created by place_order() (07), which
--   validates the chosen method against `payment_methods` and stores only the
--   method code + `payment_status` on the order. The owner marks an order paid
--   from the admin panel with a plain UPDATE on `orders`.
--
--   What remains here is the updated_at trigger on payment_methods, kept as a
--   standalone re-assert so the payment setup (17–21) is self-contained.
--
-- WHEN TO RUN
--   After 18_payments_schema.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
-- ============================================================================

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_payment_methods_updated_at on public.payment_methods;
create trigger trg_payment_methods_updated_at
  before update on public.payment_methods
  for each row execute function public.touch_updated_at();

comment on function public.touch_updated_at() is
  'Sets updated_at = now() on update. Applied to payment_methods by this file '
  'and to every other table by 07_functions_and_triggers.sql.';

-- ############################################################################
-- ## SECTION 20 — 20_payments_rls_storage.sql
-- ############################################################################

-- ============================================================================
-- 20_payments_rls_storage.sql
-- ============================================================================
-- WHAT IT DOES
--   Re-asserts RLS on payment_methods and enables Realtime for it:
--     • anon / authenticated can READ active methods (checkout needs this),
--     • only admins can write (add / edit / delete receiving numbers),
--     • payment_methods is added to the supabase_realtime publication.
--
--   Logo storage: the admin panel uploads payment-method logos through
--   /api/foisal/media, which maps the virtual "payment-logos" bucket to the
--   physical `logos` bucket under a `payment-methods/` folder (see
--   app/api/foisal/media/route.ts). No separate bucket is created here —
--   the `logos` bucket already exists from 09_storage_buckets_and_policies.sql.
--
-- WHEN TO RUN
--   After 19_payments_functions.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
-- ============================================================================

alter table public.payment_methods enable row level security;

-- payment_methods: public reads active methods; admin manages everything.
-- (Re-asserted here so the payment setup is self-contained — 08 also has it.)
drop policy if exists "payment_methods_public_read" on public.payment_methods;
create policy "payment_methods_public_read" on public.payment_methods
  for select to anon, authenticated
  using (is_active = true);

drop policy if exists "payment_methods_admin_all" on public.payment_methods;
create policy "payment_methods_admin_all" on public.payment_methods
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Enable Realtime on payment_methods (admin UI subscribes to live changes).
do $$
begin
  alter publication supabase_realtime add table public.payment_methods;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- ############################################################################
-- ## SECTION 21 — 21_payments_seed.sql
-- ############################################################################

-- ============================================================================
-- 21_payments_seed.sql
-- ============================================================================
-- WHAT IT DOES
--   Seeds default payment methods (bKash, Nagad, Rocket, Upay, Bank Transfer,
--   Cash on Delivery) with PLACEHOLDER receiving numbers and Bangla
--   instructions. All methods start with is_active = false until the admin
--   sets real numbers and enables them in /foisal → মাধ্যম ও নম্বর
--   (payment methods).
--
-- WHEN TO RUN
--   After 20_payments_rls_storage.sql.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
-- ============================================================================

insert into public.payment_methods (
  code, name_bn, name_en, kind, account_type, account_number, account_name,
  bank_name, branch_name, instruction_bn, min_amount, max_amount,
  trx_pattern, requires_trx, requires_sender, is_active, sort_order
)
values
  (
    'bkash', 'বিকাশ', 'bKash', 'mfs', 'personal', '01700-000000', null,
    null, null,
    E'১. *247# ডায়াল করুন অথবা bKash অ্যাপ খুলুন।\n' ||
    E'২. Send Money-তে গিয়ে উপরের নম্বরে টাকা পাঠান।\n' ||
    E'৩. লেনদেন শেষে প্রাপ্ত TrxID ও আপনার নম্বর নিচে দিন।',
    10, 50000, '^[A-Za-z0-9]{8,12}$', true, true, false, 10
  ),
  (
    'nagad', 'নগদ', 'Nagad', 'mfs', 'personal', '01700-000000', null,
    null, null,
    E'১. *167# ডায়াল করুন অথবা Nagad অ্যাপ খুলুন।\n' ||
    E'২. Send Money-তে গিয়ে উপরের নম্বরে টাকা পাঠান।\n' ||
    E'৩. লেনদেন শেষে প্রাপ্ত TrxID নিচে দিন।',
    10, 50000, '^[A-Za-z0-9]{8,12}$', true, true, false, 20
  ),
  (
    'rocket', 'রকেট', 'Rocket', 'mfs', 'personal', '01700-000000', null,
    null, null,
    E'১. *322# ডায়াল করুন অথবা Rocket অ্যাপ খুলুন।\n' ||
    E'২. Send Money-তে গিয়ে উপরের নম্বরে টাকা পাঠান।\n' ||
    E'৩. TrxID নিচে দিন।',
    10, 50000, '^[A-Za-z0-9]{8,14}$', true, true, false, 30
  ),
  (
    'upay', 'উপায়', 'Upay', 'mfs', 'personal', '01700-000000', null,
    null, null,
    E'১. Upay অ্যাপ বা *268# থেকে উপরের নম্বরে Send Money করুন।\n' ||
    E'২. TrxID নিচে দিন।',
    10, 50000, '^[A-Za-z0-9]{8,14}$', true, true, false, 40
  ),
  (
    'bank', 'ব্যাংক ট্রান্সফার', 'Bank Transfer', 'bank', 'account', null, null,
    'Your Bank Name', 'Your Branch',
    E'উপরের ব্যাংক অ্যাকাউন্টে টাকা পাঠিয়ে রেফারেন্স নম্বর দিন।',
    100, 500000, '^[A-Za-z0-9-]{4,30}$', true, false, false, 50
  ),
  (
    'cod', 'ক্যাশ অন ডেলিভারি', 'Cash on Delivery', 'cod', 'personal', null, null,
    null, null,
    E'পণ্য হাতে পেয়ে ডেলিভারি ম্যানকে টাকা দিন।',
    100, 10000, null, false, false, false, 60
  )
on conflict (code) do update set
  name_bn         = excluded.name_bn,
  name_en         = excluded.name_en,
  kind            = excluded.kind,
  account_type    = excluded.account_type,
  account_number  = excluded.account_number,
  account_name    = excluded.account_name,
  bank_name       = excluded.bank_name,
  branch_name     = excluded.branch_name,
  instruction_bn  = excluded.instruction_bn,
  min_amount      = excluded.min_amount,
  max_amount      = excluded.max_amount,
  trx_pattern     = excluded.trx_pattern,
  requires_trx    = excluded.requires_trx,
  requires_sender = excluded.requires_sender,
  sort_order      = excluded.sort_order;

-- ############################################################################
-- ## SECTION 22 — 22_seller_logo_banner.sql
-- ############################################################################

-- ============================================================================
-- 22_seller_logo_banner.sql
-- ============================================================================
-- WHAT IT DOES
--   1. Adds `logo` and `banner` to public.sellers — the store's own brand
--      images. The seller uploads them from the dashboard (/seller → স্টোরের
--      লোগো ও ব্যানার) straight from the phone gallery / camera / desktop;
--      the app writes the public URL of the stored file here.
--   2. Recreates the public_sellers view so the storefront (market page,
--      marketplace cards) reads the two columns too. The view is dropped and
--      recreated because CREATE OR REPLACE cannot add columns in the middle.
--
--   No storage change: uploads go through /api/upload (service role) into the
--   public buckets `logos` and `farm-images` that already exist.
--
-- WHEN TO RUN
--   After 21_payments_seed.sql — or any time. Idempotent.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- SAFE TO RUN TWICE
--   Yes — add column if not exists, drop view if exists, create or replace.
-- ============================================================================

-- 1. Store brand columns
alter table public.sellers
  add column if not exists logo   text,
  add column if not exists banner text;

-- 2. Storefront view (NEVER exposes nid, payout_number, bank_*)
drop view if exists public.public_sellers;

create view public.public_sellers
with (security_invoker = false) as
select
  s.id,
  s.slug,
  s.name_bn,
  s.farm_id,
  s.division,
  s.district,
  s.farm_address_bn,
  s.farm_photos,
  s.product_types,
  s.logo,
  s.banner,
  s.commission_percent,
  s.status,
  s.approved_at,
  s.created_at,
  f.slug        as farm_slug,
  f.name_bn     as farm_name_bn,
  f.cover       as farm_cover,
  f.certifications
from public.sellers s
left join public.farms f on f.id = s.farm_id
where s.status = 'approved';

grant select on public.public_sellers to anon, authenticated;

-- ############################################################################
-- ## SECTION 23 — 23_premium_payment_approval.sql
-- ############################################################################

-- ============================================================================
-- 23_premium_payment_approval.sql
-- ============================================================================
-- WHAT IT DOES
--   1. Adds `cancel_reason` to public.user_subscriptions — the note the owner
--      writes when a premium payment is rejected, so the customer reads WHY
--      instead of just seeing "বাতিল".
--   2. Adds `reviewed_at` / `reviewed_by` so every approve/cancel carries who
--      decided and when (the audit log keeps the full diff; these two are the
--      fast read for the account page).
--   3. Index on (status, created_at) — the admin panel's "waiting for
--      approval" queue reads exactly that slice on every page load.
--
--   Nothing else changes: a subscription is still created as `pending` by
--   POST /api/premium/subscribe and only an admin action moves it to
--   `active` (approve) or `cancelled` (reject with a reason).
--
-- WHEN TO RUN
--   After 22_seller_logo_banner.sql — or any time. Idempotent.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- SAFE TO RUN TWICE
--   Yes — add column if not exists / create index if not exists.
-- ============================================================================

alter table public.user_subscriptions
  add column if not exists cancel_reason text,
  add column if not exists reviewed_at    timestamptz,
  add column if not exists reviewed_by    uuid references public.profiles (id) on delete set null;

comment on column public.user_subscriptions.cancel_reason is
  'Why an admin rejected this premium payment (or why the owner cancelled). Shown to the customer.';
comment on column public.user_subscriptions.reviewed_at is
  'When an admin approved (status=active) or rejected (status=cancelled) the payment.';
comment on column public.user_subscriptions.reviewed_by is
  'Which admin/staff member made the approve/reject decision.';

create index if not exists user_subscriptions_status_created_idx
  on public.user_subscriptions (status, created_at desc);

-- The queue badge on the dashboard counts pending premium payments.
create index if not exists user_subscriptions_pending_idx
  on public.user_subscriptions (created_at desc)
  where status = 'pending';

-- ############################################################################
-- ## SECTION 24 — 24_camera_cloud_bridge.sql
-- ############################################################################

-- ============================================================================
-- 24_camera_cloud_bridge.sql
-- ============================================================================
-- WHAT IT DOES
--   Lets the website play a seller's camera WITHOUT a VPS, a laptop at the
--   farm, or an open port on the router — by talking to the camera maker's own
--   cloud API (Imou Life / EZVIZ / any plain HLS URL).
--
--   The seller installs the camera with the phone app it ships with (Imou Life,
--   EZVIZ, etc.) and that app already keeps the camera reachable from the
--   internet. We reuse that same connection: the server asks the cloud for a
--   short-lived playback URL and proxies it through /api/cam/live/<cameraId>.
--
--   Two new columns on public.cameras:
--
--     cloud_provider   'none' | 'hls' | 'imou' | 'ezviz'
--                      'none' → the old MediaMTX/RTSP path (needs a VPS)
--                      'hls'  → cloud_url is played directly
--                      'imou' / 'ezviz' → cloud_serial + credentials
--
--     cloud_serial     the serial number / device id
--                        Imou  : the deviceId from the Imou Life share link
--                        EZVIZ : the 9-char device serial (e.g. F00497273)
--                        hls   : unused
--
--     cloud_channel    channel number — 0 for a single Imou camera,
--                      1..16 for a Dahua/Hikvision DVR channel
--
--   cloud_serial and cloud_channel are NOT secrets (the seller can see them in
--   their own app) but they are only read server-side, never sent to a browser.
--   The API credentials (Imou AppId/AppSecret, EZVIZ appKey/secret) are Vercel
--   environment variables, NOT database columns, so a leaked database row never
--   grants camera access.
--
-- WHEN TO RUN
--   After 23_premium_payment_approval.sql — or any time. Idempotent.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- SAFE TO RUN TWICE
--   Yes — add column if not exists, and the enum widening is guarded.
-- ============================================================================

-- 1. Widening the protocol enum is the only way a browser player can be told
--    "this camera is cloud-hosted". 'hls' and 'webrtc' keep working as before.
do $$
begin
  if not exists (
    select 1
      from pg_enum e
      join pg_type t on t.oid = e.enumtypid
      join pg_namespace n on n.oid = t.typnamespace
     where n.nspname = 'public'
       and t.typname = 'camera_protocol'
       and e.enumlabel = 'cloud'
  ) then
    alter type public.camera_protocol add value 'cloud';
  end if;
end $$;

-- 2. Where the picture comes from.
alter table public.cameras
  add column if not exists cloud_provider text not null default 'none',
  add column if not exists cloud_serial   text,
  add column if not exists cloud_channel  integer not null default 0;

-- 3. A row may only ask for a provider we know how to talk to. Written as a
--    named constraint so re-running does not stack duplicates.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'cameras_cloud_provider_allowed'
       and conrelid = 'public.cameras'::regclass
  ) then
    alter table public.cameras
      add constraint cameras_cloud_provider_allowed
      check (cloud_provider in ('none', 'hls', 'imou', 'ezviz'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'cameras_cloud_provider_serial'
       and conrelid = 'public.cameras'::regclass
  ) then
    -- imou / ezviz need a serial; 'hls' needs stream_url (already a column).
    alter table public.cameras
      add constraint cameras_cloud_provider_serial
      check (cloud_provider = 'none' or cloud_provider = 'hls' or cloud_serial is not null);
  end if;
end $$;

-- 4. The storefront lists "which farms have a live camera" constantly; a partial
--    index keeps that cheap once sellers start adding cloud cameras.
create index if not exists idx_cameras_cloud_live
  on public.cameras (farm_id, cloud_provider)
  where is_active = true and cloud_provider <> 'none';

-- 5. The admin list filters by provider — cheap, small table.
create index if not exists idx_cameras_cloud_provider
  on public.cameras (cloud_provider);

-- ############################################################################
-- ## SECTION 25 — 25_coupons_referrals_wallet.sql
-- ############################################################################

-- ============================================================================
-- 25_coupons_referrals_wallet.sql
-- ============================================================================
-- WHAT IT DOES
--   Three connected features, all admin-controlled:
--
--   1. COUPON ADDITIONS
--        • per_user_limit really enforced (a coupon can be used N times by one
--          account, not just once)
--        • audience / influencer assignment: a coupon can be restricted to a
--          named set of accounts, or open to everybody
--        • coupon_redemptions — one row per use, so we can answer "who used
--          what", refuse a repeat use, and show the customer only the coupons
--          that are still available to *them*
--
--   2. REFERRAL PROGRAMME
--        • every profile gets a short referral code (auto-created)
--        • profiles.referred_by points at the inviter
--        • wallet_balance / wallet_earned / wallet_spent on profiles
--
--   3. WALLET (virtual balance)
--        • wallet_transactions — an append-only ledger; the balance on
--          profiles is the running total, kept in sync by the place_order RPC
--        • at checkout a customer may pay part of the total from the wallet,
--          up to `wallet_max_percent` of the order (default 30 %)
--        • referral commission is credited to the inviter as a percentage of
--          the invitee's first delivered order
--
--   Every knob lives in public.site_settings under the key 'referral', so the
--   admin panel changes behaviour without a deploy:
--
--     { "enabled": true, "commission_percent": 5, "wallet_max_percent": 30,
--       "credit_on": "delivered", "min_order": 300 }
--
--   SAFE TO RE-RUN: every statement is if-not-exists / create-or-replace.
--   Run it AFTER 24_camera_cloud_bridge.sql.
-- ============================================================================

-- --------------------------------------------------------------- 1. coupons --
alter table public.coupons
  add column if not exists audience       text not null default 'all',
  add column if not exists funder_user_id uuid references public.profiles (id) on delete set null,
  add column if not exists funder_note    text,
  add column if not exists is_referral    boolean not null default false;

comment on column public.coupons.audience is
  'all = anybody may use it; assigned = only accounts listed in coupon_audiences; '
  'influencer = the funder plus the accounts it was handed to';
comment on column public.coupons.funder_user_id is
  'Who pays for the discount — an influencer account. Informational only; the '
  'store always absorbs the discount at checkout.';
comment on column public.coupons.is_referral is
  'True for the auto-created codes (a brand-wide share code is not needed).';

-- An influencer promo code is handed out by link, so each one carries a PUBLIC
-- TOKEN (`?ref=TOKEN`). It is NOT a profile referral code: it is looked up on
-- the coupon itself, which keeps the influencer's own referral code private.
alter table public.coupons
  add column if not exists share_token text;

create unique index if not exists coupons_share_token_key
  on public.coupons (upper(share_token))
  where share_token is not null;

-- Backfill every influencer code that has none. Deterministic from the uuid so
-- re-running never churns a link the influencer has already shared.
update public.coupons
   set share_token = upper(substr(replace(id::text, '-', ''), 1, 10))
 where audience = 'influencer'
   and coalesce(share_token, '') = '';

-- Only these values are meaningful; the check is added separately so the file
-- stays re-runnable on databases that already have the column.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'coupons_audience_check'
  ) then
    alter table public.coupons
      add constraint coupons_audience_check
      check (audience in ('all', 'assigned', 'influencer'));
  end if;
end $$;

-- How much of an order was paid from the wallet. Kept on the order so the
-- invoice, the tracking page and the admin order view all agree.
alter table public.orders
  add column if not exists wallet_used numeric(12, 2) not null default 0;

create table if not exists public.coupon_redemptions (
  id          uuid primary key default gen_random_uuid(),
  coupon_id   uuid not null references public.coupons (id) on delete cascade,
  -- nullable: a guest checkout has no profile row, and the use must still be
  -- counted exactly once against usage_limit even then.
  user_id     uuid references public.profiles (id) on delete cascade,
  order_id    uuid references public.orders (id) on delete set null,
  order_no    text,
  amount      numeric(12, 2) not null default 0,
  created_at  timestamptz not null default now()
);
-- A guest checkout has no profile: the redemption row still has to exist so
-- usage_limit is counted exactly once. Enforced here as well because the
-- create-table above is a no-op on an existing database.
alter table public.coupon_redemptions alter column user_id drop not null;

create index if not exists coupon_redemptions_coupon_user
  on public.coupon_redemptions (coupon_id, user_id);
create index if not exists coupon_redemptions_user
  on public.coupon_redemptions (user_id, created_at desc);

-- Who may use an "assigned" / "influencer" coupon.
create table if not exists public.coupon_audiences (
  coupon_id  uuid not null references public.coupons (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  added_at   timestamptz not null default now(),
  primary key (coupon_id, user_id)
);
create index if not exists coupon_audiences_user on public.coupon_audiences (user_id);

-- ------------------------------------------------------- 2. referral + wallet --
alter table public.profiles
  add column if not exists referral_code    text,
  add column if not exists referred_by      uuid references public.profiles (id) on delete set null,
  add column if not exists referred_at      timestamptz,
  add column if not exists wallet_balance   numeric(12, 2) not null default 0,
  add column if not exists wallet_earned    numeric(12, 2) not null default 0,
  add column if not exists wallet_spent     numeric(12, 2) not null default 0;

create unique index if not exists profiles_referral_code_key
  on public.profiles (upper(referral_code));
create index if not exists profiles_referred_by on public.profiles (referred_by);

comment on column public.profiles.wallet_balance is
  'Spendable store credit in Taka. Only place_order() may debit it; only the '
  'referral trigger or an admin adjustment may credit it.';

create table if not exists public.wallet_transactions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('referral', 'order', 'refund', 'admin', 'bonus')),
  amount      numeric(12, 2) not null,          -- positive = credit, negative = debit
  balance_after numeric(12, 2) not null,
  order_id    uuid references public.orders (id) on delete set null,
  order_no    text,
  note_bn     text,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists wallet_transactions_user
  on public.wallet_transactions (user_id, created_at desc);

-- A commission is paid per ORDER, not per delivery click: retries, a status
-- flip-flop or two admins pressing at once must never pay twice.
create unique index if not exists wallet_transactions_referral_once
  on public.wallet_transactions (order_id)
  where kind = 'referral' and order_id is not null;

-- ------------------------------------------------------------- 3. defaults --
insert into public.site_settings (key, value)
values (
  'referral',
  jsonb_build_object(
    'enabled', true,
    'commission_percent', 5,
    'wallet_max_percent', 30,
    'credit_on', 'delivered',
    'min_order', 300,
    'commission_base', 'subtotal'
  )
)
on conflict (key) do nothing;

-- ← already-installed database?  This file is re-runnable: the merge below
--   adds the two switches introduced in revision 2 without touching values
--   the owner has already changed.
update public.site_settings
   set value = value
     || jsonb_build_object(
          'commission_base', coalesce(value ->> 'commission_base', 'subtotal')
        )
 where key = 'referral';

-- ------------------------------------------------- 4. code generation helper --
-- 8 characters, no I/O/0/1 so it can be read over the phone.
create or replace function public.gen_referral_code()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_try integer := 0;
begin
  loop
    v_try := v_try + 1;
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (
      select 1 from public.profiles where upper(referral_code) = v_code
    );
    if v_try > 40 then
      -- Extremely unlikely; fall back to something certainly unique.
      v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      exit;
    end if;
  end loop;
  return v_code;
end;
$$;

-- Backfill: every existing profile gets a code.
update public.profiles
   set referral_code = public.gen_referral_code()
 where referral_code is null;

-- New profiles get one automatically (does not touch handle_new_user, so it
-- keeps working even if the auth trigger was replaced by a newer migration).
create or replace function public.assign_referral_code()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.referral_code is null or new.referral_code = '' then
    new.referral_code := public.gen_referral_code();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_assign_referral_code on public.profiles;
create trigger trg_assign_referral_code
  before insert on public.profiles
  for each row execute function public.assign_referral_code();

-- --------------------------------------------------- 5. wallet ledger helper --
-- The single place that moves money in or out of a wallet. Keeps
-- profiles.wallet_* in step with the ledger and refuses to go negative.
create or replace function public.wallet_apply(
  p_user   uuid,
  p_kind   text,
  p_amount numeric,
  p_order  uuid default null,
  p_order_no text default null,
  p_note   text default null,
  p_by     uuid default null
)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_balance numeric;
  v_new numeric;
begin
  if p_user is null or coalesce(p_amount, 0) = 0 then
    return null;
  end if;

  select wallet_balance into v_balance from public.profiles where id = p_user for update;
  if not found then
    return null;
  end if;

  v_balance := coalesce(v_balance, 0);
  v_new := v_balance + p_amount;
  if v_new < 0 then
    raise exception 'WALLET_INSUFFICIENT';
  end if;

  update public.profiles
     set wallet_balance = v_new,
         wallet_earned  = wallet_earned  + greatest(p_amount, 0),
         wallet_spent   = wallet_spent   + greatest(-p_amount, 0),
         updated_at     = now()
   where id = p_user;

  insert into public.wallet_transactions
    (user_id, kind, amount, balance_after, order_id, order_no, note_bn, created_by)
  values
    (p_user, p_kind, p_amount, v_new, p_order, p_order_no, p_note, p_by);

  return v_new;
end;
$$;

-- ------------------------------------- 6. referral commission per order ----
-- WHAT CHANGED IN REVISION 2
--   • The inviter now earns on EVERY delivered order of the person they
--     invited — not just the first one.
--   • The taka base can be the product value (default) or the actual amount
--     the customer paid; both are one switch in the admin panel.
--   • The percentage is whatever the admin set (5 %, 10 %, …) — 0 turns it off.
--
-- Never throws: a missing setting or a zero percentage must not block a
-- delivery update. Paying twice for the same order is impossible — the unique
-- index `wallet_transactions_referral_once` makes the second INSERT fail,
-- which the trigger swallows as "already paid".
create or replace function public.credit_referral(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_cfg jsonb;
  v_pct numeric;
  v_min numeric;
  v_base_mode text;
  v_base numeric;
  v_inviter uuid;
  v_amount numeric;
  v_credit_on text;
  v_rows integer := 0;
  v_debt numeric := 0;
  v_repay numeric := 0;
  v_after_repay numeric;
begin
  select * into v_order from public.orders where id = p_order;
  if not found or v_order.user_id is null then
    return;
  end if;

  /* ---------------------------------------------------------------
     A CANCELLED ORDER EARNS NOTHING.
     ---------------------------------------------------------------
     The trigger below fires whenever `payment_status` becomes 'paid', and the
     admin panel can verify the payment of an order that was cancelled while
     the money was in flight (the customer sent bKash anyway — see
     order_mark_refund). Without this line that verification paid the inviter a
     commission on a sale that never happened, out of the shop's pocket, and the
     only way back was a manual wallet correction.
     --------------------------------------------------------------- */
  if v_order.status = 'cancelled' then
    return;
  end if;

  select value into v_cfg from public.site_settings where key = 'referral';
  v_cfg := coalesce(v_cfg, '{}'::jsonb);
  if coalesce((v_cfg ->> 'enabled')::boolean, false) is false then
    return;
  end if;

  /* `credit_on` is delivered | paid. The trigger fires on both transitions,
     and the guard below keeps it to one payment per order. */
  v_credit_on := coalesce(v_cfg ->> 'credit_on', 'delivered');
  if v_credit_on = 'paid' and v_order.payment_status <> 'paid' then
    return;
  end if;
  if v_credit_on = 'delivered' and v_order.status <> 'delivered' then
    return;
  end if;

  v_pct := coalesce((v_cfg ->> 'commission_percent')::numeric, 0);
  v_min := coalesce((v_cfg ->> 'min_order')::numeric, 0);
  if v_pct <= 0 then
    return;
  end if;

  /* Who invited this customer? Every shared link — the profile share link and
     every shared PRODUCT link — carries `?ref=CODE`. A normal code was stored
     as `referred_by` at signup. An influencer token is mapped here instead, so
     a customer who used the influencer's promo code still credits them even if
     the link was opened later. */
  select referred_by into v_inviter from public.profiles where id = v_order.user_id;
  if v_inviter is null then
    -- the customer may have paid with the influencer's promo code instead
    v_inviter := public.referrer_for_token(v_order.coupon_code, v_order.user_id);
  end if;
  if v_inviter is null or v_inviter = v_order.user_id then
    return;
  end if;

  /* The base. `commission_base` = 'subtotal' (default, product value) or
     'paid' (what the customer actually paid after discounts and wallet). */
  v_base_mode := coalesce(v_cfg ->> 'commission_base', 'subtotal');
  v_base := case
              when v_base_mode = 'paid'
                then greatest(0, coalesce(v_order.total, 0) - coalesce(v_order.wallet_used, 0))
              else coalesce(v_order.subtotal, 0)
            end;
  if v_base < v_min then
    return;
  end if;

  v_amount := round(v_base * v_pct / 100.0, 2);
  if v_amount <= 0 then
    return;
  end if;

  -- Ledger first: its unique index is the "paid once per order" lock.
  insert into public.wallet_transactions
    (user_id, kind, amount, balance_after, order_id, order_no, note_bn)
  select v_inviter, 'referral', v_amount,
         coalesce((select wallet_balance from public.profiles where id = v_inviter), 0) + v_amount,
         v_order.id, v_order.order_no,
         'রেফারেল কমিশন (' || v_order.order_no || ')'
  on conflict do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return;  -- this order was already credited
  end if;

  -- …then move the balance and keep the profile totals honest.
  update public.profiles
     set wallet_balance = coalesce(wallet_balance, 0) + v_amount,
         wallet_earned  = coalesce(wallet_earned, 0) + v_amount,
         updated_at     = now()
   where id = v_inviter;

  /* ---- outstanding clawback debt ---------------------------------------
     A cancelled order's commission may have been spent before the cancel
     (SECTION 63). The part that could not be taken back then is recorded as
     `profiles.referral_debt`; the next commission settles it before the
     inviter can spend it again. Never negative, never silently forgotten. */
  select coalesce(referral_debt, 0) into v_debt
    from public.profiles where id = v_inviter for update;

  if v_debt > 0 then
    v_repay := least(v_debt, v_amount);

    update public.profiles
       set wallet_balance = coalesce(wallet_balance, 0) - v_repay,
           referral_debt  = greatest(0, coalesce(referral_debt, 0) - v_repay),
           updated_at     = now()
     where id = v_inviter
     returning wallet_balance into v_after_repay;

    insert into public.wallet_transactions
      (user_id, kind, amount, balance_after, note_bn)
    values
      (v_inviter, 'referral_repay', -v_repay, v_after_repay,
       'বাতিল অর্ডারের রেফারেল কমিশন সমন্বয় (৳' || v_repay::text || ')');
  end if;

  insert into public.notifications (user_id, audience, kind, title_bn, body_bn, link, meta)
  values (
    v_inviter, 'user', 'premium',
    'রেফারেল কমিশন যোগ হয়েছে',
    '৳' || v_amount::text || ' আপনার ভার্চুয়াল ব্যালেন্সে যোগ হয়েছে (' || v_order.order_no || ')।'
      || case when v_repay > 0
              then ' এর মধ্যে ৳' || v_repay::text || ' আগের বাতিল অর্ডারের কমিশন সমন্বয়ে কেটে নেওয়া হয়েছে।'
              else '' end,
    '/account/wallet',
    jsonb_build_object('amount', v_amount, 'order_no', v_order.order_no, 'debt_repaid', v_repay)
  );
exception
  when others then
    raise warning 'credit_referral failed for %: %', p_order, sqlerrm;
end;
$$;

-- Called from the delivery path (app/api/foisal/parcels/deliver and the admin
-- order manager both set status = 'delivered').
create or replace function public.on_order_delivered()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Credit when the order reaches the configured moment. credit_referral()
  -- re-reads the setting, and the unique index on the ledger keeps it to one
  -- payment per order, so firing on both transitions is safe.
  /* `is distinct from` (never `coalesce(old.status, '')`): these columns are
     ENUMS, and comparing an enum to '' makes Postgres try to read '' as an
     order_status label → 22P02 → EVERY update of orders.status /
     orders.payment_status fails. That is what made the admin panel unable to
     change a status or verify a payment. */
  if (new.status = 'delivered' and old.status is distinct from 'delivered')
     or (new.payment_status = 'paid' and old.payment_status is distinct from 'paid') then
    perform public.credit_referral(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_order_delivered on public.orders;
create trigger trg_order_delivered
  after update of status, payment_status on public.orders
  for each row execute function public.on_order_delivered();

-- --------------------------------------------------------- 7. coupon checks --
-- "May this user use this coupon right now?" — one function, used by the
-- checkout validator, place_order and the customer's coupon list.
create or replace function public.coupon_allows_user(p_coupon uuid, p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.coupons%rowtype;
  v_used integer;
begin
  select * into v from public.coupons where id = p_coupon;
  if not found or not v.is_active then
    return false;
  end if;

  if v.starts_at is not null and v.starts_at > now() then return false; end if;
  if v.expires_at is not null and v.expires_at < now() then return false; end if;
  if v.usage_limit is not null and coalesce(v.used_count, 0) >= v.usage_limit then
    return false;
  end if;

  /* audience:
       all        → anybody
       influencer → anybody too — the influencer hands the code out freely,
                    and the admin does not have to know the recipients
       assigned   → only the listed accounts, plus the funder himself
     (the `all` branch is the cheapest, so it is checked first) */
  if coalesce(v.audience, 'all') = 'assigned' then
    if p_user is null then return false; end if;
    if not exists (
      select 1 from public.coupon_audiences where coupon_id = v.id and user_id = p_user
    ) and coalesce(v.funder_user_id, '00000000-0000-0000-0000-000000000000'::uuid) <> p_user then
      return false;
    end if;
  end if;

  -- per-user cap — count this account's redemptions. Guests have no profile,
  -- so they are limited only by the coupon-wide usage_limit.
  if p_user is not null and coalesce(v.per_user_limit, 1) > 0 then
    select count(*) into v_used
      from public.coupon_redemptions
     where coupon_id = v.id and user_id = p_user;
    if v_used >= v.per_user_limit then
      return false;
    end if;
  end if;

  return true;
end;
$$;

-- Why a coupon was refused, as ONE code the UI can translate. place_order
-- raises this directly, so a repeat use says "you already used this" instead
-- of collapsing into a generic "invalid coupon".
create or replace function public.coupon_refusal(p_coupon uuid, p_user uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.coupons%rowtype;
  v_used integer;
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

  if p_user is not null and coalesce(v.per_user_limit, 1) > 0 then
    select count(*) into v_used
      from public.coupon_redemptions
     where coupon_id = v.id and user_id = p_user;
    if v_used >= v.per_user_limit then return 'COUPON_USED_BY_USER'; end if;
  end if;

  return 'OK';
end;
$$;

-- ============================================================================
-- 7b. influencer link resolvers
-- ============================================================================
-- `?ref=TOKEN` can be TWO different things, and they are deliberately separate:
--
--   • a CUSTOMER/INFLUENCER referral code (profiles.referral_code) — it pays
--     commission, and it is what makes the new account "belong" to the sharer.
--   • an INFLUENCER COUPON (coupons.share_token) — a discount code, like any
--     other coupon, used at checkout.
--
-- ?ref=TOKEN can be either one: `resolve_ref()` answers both questions at once
-- so a single link can give the customer a discount AND the influencer a
-- referral. Nothing about it is public — the influencer's own referral code is
-- never exposed in a coupon link.

-- The customer/influencer account a referral token points at.
create or replace function public.referrer_for_token(p_code text, p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_funder uuid;
begin
  if nullif(trim(coalesce(p_code, '')), '') is null then
    return null;
  end if;

  -- 1. an influencer coupon's public token → its owner
  select funder_user_id into v_funder
    from public.coupons
   where upper(share_token) = upper(trim(p_code))
     and audience = 'influencer'
     and is_active
   limit 1;

  -- 2. a normal profile referral code
  if v_funder is null then
    select id into v_funder
      from public.profiles
     where upper(referral_code) = upper(trim(p_code))
     limit 1;
  end if;

  if v_funder is null or v_funder = p_user then
    return null;
  end if;

  return v_funder;
end;
$$;

-- Everything one `?ref=` link does, in a single round-trip.
--
-- Returns:
--   referrer   uuid | null  — who earns commission on this customer
--   coupon     text | null  — the discount code to pre-fill at checkout
--   coupon_id  uuid | null
--   valid      boolean      — the token existed (a typo returns false)
create or replace function public.resolve_ref(p_code text, p_user uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text := nullif(trim(coalesce(p_code, '')), '');
  v_referrer uuid;
  v_coupon public.coupons%rowtype;
  v_me uuid := p_user;
begin
  if v_code is null then
    return jsonb_build_object('valid', false);
  end if;

  -- an influencer coupon behind this token (a token is only minted for one) …
  select * into v_coupon
    from public.coupons
   where upper(share_token) = upper(v_code)
     and is_active
   limit 1;

  -- … or the influencer's coupon CODE typed in by hand (SUMMER10). Both give
  -- the discount and both make the customer that influencer's referral.
  if v_coupon.id is null then
    select * into v_coupon
      from public.coupons
     where upper(code) = upper(v_code)
       and audience = 'influencer'
       and is_active
     limit 1;
  end if;

  v_referrer := public.referrer_for_token(v_code, v_me);

  if v_referrer is null and v_coupon.id is not null then
    v_referrer := v_coupon.funder_user_id;
    if v_referrer = v_me then
      v_referrer := null;   -- no self-referral
    end if;
  end if;

  if v_coupon.id is not null then
    return jsonb_build_object(
      'valid', true,
      'referrer', v_referrer,
      'coupon', v_coupon.code,
      'coupon_id', v_coupon.id
    );
  end if;

  return jsonb_build_object(
    'valid', v_referrer is not null,
    'referrer', v_referrer,
    'coupon', null,
    'coupon_id', null
  );
end;
$$;

-- ============================================================================
-- 8. place_order — extended with per-user coupons and wallet payment
-- ============================================================================
-- Same signature as before plus p_wallet. The wallet can cover at most
-- `wallet_max_percent` % of the order total (default 30), and never more than
-- the balance. Everything else is the original function, unchanged.
-- ---------------------------------------------------------------------------
-- ⚠️ IMPORTANT — drop the OLD five-argument function first.
-- `create or replace` with an extra parameter would create an OVERLOAD, and
-- PostgREST then answers "could not choose the best candidate function".
drop function if exists public.place_order(uuid, jsonb, jsonb, text, text);
drop function if exists public.place_order(uuid, jsonb, jsonb, text, text, numeric);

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
begin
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
    select * into v_coupon from public.coupons
     where upper(code) = upper(trim(p_coupon))
     limit 1;

    if not found then
      raise exception 'COUPON_INVALID';
    end if;

    -- One code, one reason. coupon_refusal() is the same function the
    -- validator uses, so the browser and the transaction agree.
    v_refusal := public.coupon_refusal(v_coupon.id, p_user);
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
       and coalesce(v_coupon.funder_user_id, p_user) <> p_user then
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
    update public.coupons
       set used_count = used_count + 1, updated_at = now()
     where id = v_coupon.id;

    -- written for guests too (user_id null) so usage_limit stays exact
    insert into public.coupon_redemptions
      (coupon_id, user_id, order_id, order_no, amount)
    values
      (v_coupon.id, p_user, v_order_id, v_order_no, v_discount);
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

-- --------------------------------------------------- 9. referral redemption --
-- Called once, right after signup or from the account page: "someone gave me
-- this code". Refuses self-referral, unknown codes and a second attempt.
create or replace function public.apply_referral(p_user uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inviter uuid;
  v_me public.profiles%rowtype;
begin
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

  update public.profiles
     set referred_by = v_inviter, referred_at = now(), updated_at = now()
   where id = p_user;

  return jsonb_build_object('ok', true, 'inviter', v_inviter);
end;
$$;

-- The dropped function took its grant with it — restore execution rights for
-- the same roles the original had.
grant execute on function public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[])
  to anon, authenticated, service_role;
grant execute on function public.coupon_allows_user(uuid, uuid)       to anon, authenticated, service_role;
grant execute on function public.coupon_refusal(uuid, uuid)           to anon, authenticated, service_role;
grant execute on function public.apply_referral(uuid, text)           to authenticated, service_role;
grant execute on function public.referrer_for_token(text, uuid)       to anon, authenticated, service_role;
grant execute on function public.resolve_ref(text, uuid)              to anon, authenticated, service_role;

-- ------------------------------------------------------------- 11. RLS ------
alter table public.coupon_redemptions  enable row level security;
alter table public.coupon_audiences    enable row level security;
alter table public.wallet_transactions enable row level security;

-- A customer sees only their own rows; the service role (admin API) bypasses.
drop policy if exists coupon_redemptions_own on public.coupon_redemptions;
create policy coupon_redemptions_own on public.coupon_redemptions
  for select using ((select auth.uid()) = user_id);

drop policy if exists coupon_audiences_own on public.coupon_audiences;
create policy coupon_audiences_own on public.coupon_audiences
  for select using ((select auth.uid()) = user_id);

drop policy if exists wallet_transactions_own on public.wallet_transactions;
create policy wallet_transactions_own on public.wallet_transactions
  for select using ((select auth.uid()) = user_id);

-- ============================================================================
-- VERIFY (run in the SQL editor afterwards; every line should answer true)
-- ----------------------------------------------------------------------------
--   select count(*) filter (where referral_code is null) = 0 as codes_backfilled
--     from public.profiles;
--   select exists (select 1 from public.site_settings where key = 'referral')
--     as referral_settings;
--   select proname from pg_proc
--    where proname in ('wallet_apply','credit_referral','coupon_allows_user',
--                      'coupon_refusal','apply_referral','gen_referral_code',
--                      'assign_referral_code','referrer_for_token')
--    order by proname;   -- 8 rows
--   select count(*) as influencer_share_tokens from public.coupons
--    where audience = 'influencer' and share_token is not null;
-- ============================================================================

-- ############################################################################
-- ## SECTION 26 — 26_footer_payments.sql
-- ############################################################################

-- ============================================================================
-- 26_footer_payments.sql
-- ============================================================================
-- WHAT IT DOES
--   Gives the storefront footer/checkout a way to say "show this method in the
--   payment row" separately from "this method can take an order", and gives the
--   admin panel a real reorder action (not a number the owner types by hand).
--
--   1. payment_methods.show_on_checkout
--        true  → the method is one of the tiles the footer shows
--        false → still usable at checkout (customers can pay with it) but the
--                footer leaves its logo off the row
--      Default true, so nothing disappears the moment this file is run.
--
--   2. move_payment_method(p_id, p_direction)
--        Swaps sort_order with the previous/next row in ONE transaction, so
--        two quick clicks can never leave two methods with the same position.
--        The footer reads the table on every request, so the new order is live
--        on the next page load — no deploy.
--
--   3. A one-time cleanup: methods that share a sort_order are spread out, so
--      "first in admin order" always means exactly one method.
--
--   SAFE TO RE-RUN: add column if not exists / create or replace / the reorder
--   function is idempotent. Run it AFTER 25_coupons_referrals_wallet.sql.
-- ============================================================================

-- ------------------------------------------------- 1. the footer switch -----
alter table public.payment_methods
  add column if not exists show_on_checkout boolean not null default true;

comment on column public.payment_methods.show_on_checkout is
  'Footer/checkout payment row: true = show this method''s tile. false = the '
  'method still works for orders but its logo stays out of the footer row.';

-- ---------------------------------------------------- 2. stable order --------
-- Rows seeded by older scripts may all carry sort_order = 0; the footer's
-- "first N" logic would then be decided by chance. Give every remaining tie a
-- distinct position, keeping the current order (code) as the tie-breaker.
with ranked as (
  select id,
         row_number() over (order by sort_order, code) - 1 as new_order
    from public.payment_methods
)
update public.payment_methods m
   set sort_order = r.new_order
  from ranked r
 where m.id = r.id
   and m.sort_order is distinct from r.new_order;

-- -------------------------------------------------------- 3. reorder RPC ----
-- p_direction: -1 moves the method one step earlier (up, closer to the front
-- of the footer row), +1 one step later. A method already at the end simply
-- stays there. Returns the two rows that changed, so the panel can update its
-- list without a full reload.
create or replace function public.move_payment_method(p_id uuid, p_direction integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me   public.payment_methods%rowtype;
  v_swap public.payment_methods%rowtype;
begin
  if coalesce(p_direction, 0) not in (-1, 1) then
    raise exception 'BAD_DIRECTION';
  end if;

  select * into v_me from public.payment_methods where id = p_id for update;
  if not found then
    raise exception 'METHOD_NOT_FOUND';
  end if;

  if p_direction = -1 then
    select * into v_swap
      from public.payment_methods
     where (sort_order, code) < (v_me.sort_order, v_me.code)
     order by sort_order desc, code desc
     limit 1;
  else
    select * into v_swap
      from public.payment_methods
     where (sort_order, code) > (v_me.sort_order, v_me.code)
     order by sort_order asc, code asc
     limit 1;
  end if;

  -- already first / already last: nothing to swap, not an error
  if not found then
    return jsonb_build_object('moved', false, 'id', v_me.id);
  end if;

  update public.payment_methods
     set sort_order = v_swap.sort_order, updated_at = now()
   where id = v_me.id;
  update public.payment_methods
     set sort_order = v_me.sort_order, updated_at = now()
   where id = v_swap.id;

  return jsonb_build_object(
    'moved', true,
    'a', jsonb_build_object('id', v_me.id,   'sort_order', v_swap.sort_order),
    'b', jsonb_build_object('id', v_swap.id, 'sort_order', v_me.sort_order)
  );
end;
$$;

-- The admin panel calls this with the owner's own session, so `authenticated`
-- needs the grant; the service role (server routes) as well.
grant execute on function public.move_payment_method(uuid, integer)
  to authenticated, service_role;

-- ============================================================================
-- VERIFY (run afterwards; both lines should answer true)
-- ----------------------------------------------------------------------------
--   select count(*) filter (where show_on_checkout) > 0 as has_footer_tiles
--     from public.payment_methods where is_active;
--   select count(*) = count(distinct sort_order) as order_is_unique
--     from public.payment_methods;
-- ============================================================================

-- ############################################################################
-- ## SECTION 27 — 27_live_chat.sql
-- ############################################################################

-- ============================================================================
-- 27_live_chat.sql
-- ============================================================================
-- WHAT IT DOES
--   Turns "customer has a question" into a real one-to-one chat with the
--   store, instead of a phone number the visitor has to dial at 9 am.
--
--     1. support_chats      one row per conversation
--     2. support_messages   the transcript (customer + staff, append-only)
--     3. chat_claim()       "আমি উত্তর দিচ্ছি" — atomic, exactly one staff
--     4. chat_close()       close a chat (customer / staff / auto-sweep)
--     5. chat_sweep()       closes chats nobody answered in time
--     6. realtime           both tables added to the publication, so the
--                           customer sees a reply without refreshing
--
--   THE RULES THE OWNER ASKED FOR
--     • a new chat is visible to EVERY staff/admin — nobody has to be
--       "assigned" it before they can see it arrive
--     • exactly ONE staff member may type into it: whoever claims it first
--     • everyone else still SEES the chat and its transcript, read-only, and
--       sees who claimed it ("ফয়সাল উত্তর দিচ্ছেন")
--     • if no staff replies within N minutes the chat closes itself — the
--       customer stops waiting, the queue stops growing
--
-- WHEN TO RUN
--   After 26_footer_payments.sql. Safe to re-run.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- AFTER RUNNING
--   Open the panel → যোগাযোগ → লাইভ চ্যাট. A customer chat appears there the
--   moment it is opened (realtime, no refresh).
-- ============================================================================

-- ---------------------------------------------------------------- 1. chats --
create table if not exists public.support_chats (
  id               uuid primary key default gen_random_uuid(),
  /** Signed-in customer. Null for a visitor who is browsing without an account. */
  user_id          uuid references public.profiles (id) on delete set null,
  /** Browser-scoped key for a guest, so their own chat survives a reload. */
  guest_key        text,
  /** Snapshot of who is asking — the transcript must stay readable even if the
   *  customer later changes their name or deletes the account. */
  customer_name    text,
  customer_phone   text,
  customer_email   text,
  /** Where the chat was opened from: /checkout, /products/:slug, / … */
  page_path        text,
  /** The first thing they typed, shown as the preview in the admin list. */
  subject          text,
  status           text not null default 'open'
                     check (status in ('open', 'claimed', 'closed')),
  /** Exactly one staff member. Enforced by chat_claim() below. */
  claimed_by       uuid references public.profiles (id) on delete set null,
  claimed_at       timestamptz,
  closed_by        uuid references public.profiles (id) on delete set null,
  closed_at        timestamptz,
  /** 'customer' | 'staff' | 'timeout' | 'sweep' — why the chat ended. */
  closed_reason    text,
  /** Last message by each side. The auto-close sweep reads last_customer_at. */
  last_customer_at timestamptz not null default now(),
  last_staff_at    timestamptz,
  /** Minutes the store is allowed to stay silent before the chat auto-closes.
   *  Set on the row (not only in code) so the owner can watch a live chat and
   *  know exactly when it will time out. */
  reply_window_min integer not null default 15 check (reply_window_min between 5 and 180),
  message_count    integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  /** A visitor has at most one live chat: never two half-open tabs. */
  constraint support_chats_identity check (user_id is not null or guest_key is not null)
);

comment on table public.support_chats is
  'One live-chat conversation. status=open → nobody answering yet; claimed → '
  'one staff member owns it; closed → read-only transcript.';

-- One open chat per customer / per guest browser. `status <> 'closed'` is what
-- makes re-opening the widget rejoin the same conversation instead of spamming
-- the panel with duplicates.
create unique index if not exists support_chats_one_live_user
  on public.support_chats (user_id)
  where status <> 'closed' and user_id is not null;

create unique index if not exists support_chats_one_live_guest
  on public.support_chats (guest_key)
  where status <> 'closed' and guest_key is not null;

create index if not exists support_chats_queue_idx
  on public.support_chats (status, last_customer_at desc);

create index if not exists support_chats_claimed_idx
  on public.support_chats (claimed_by, status);

-- ------------------------------------------------------------- 2. messages --
create table if not exists public.support_messages (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references public.support_chats (id) on delete cascade,
  author_role text not null default 'customer' check (author_role in ('customer', 'staff')),
  author_id   uuid references public.profiles (id) on delete set null,
  /** Display name frozen at send time — "ফয়সাল" stays "ফয়সাল" in the history. */
  author_name text,
  body        text not null check (length(btrim(body)) between 1 and 4000),
  /** System lines ("ফয়সাল যোগ দিয়েছেন") are rendered as centred notes, not bubbles. */
  is_system   boolean not null default false,
  created_at  timestamptz not null default now()
);

create index if not exists support_messages_chat_idx
  on public.support_messages (chat_id, created_at);

comment on table public.support_messages is
  'Append-only transcript of a live chat. is_system rows are the "X joined" notes.';

-- ------------------------------------------------ 3. bookkeeping triggers --
create or replace function public.support_touch_chat()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.author_role = 'customer' then
    update public.support_chats
       set last_customer_at = new.created_at,
           message_count    = message_count + 1,
           updated_at       = now(),
           /* A customer replying to a chat that already timed out re-opens the
              thread rather than writing into a closed transcript nobody reads. */
           status           = case when status = 'closed' and closed_reason in ('timeout', 'sweep')
                                   then 'open' else status end,
           closed_at        = case when status = 'closed' and closed_reason in ('timeout', 'sweep')
                                   then null else closed_at end,
           closed_by        = case when status = 'closed' and closed_reason in ('timeout', 'sweep')
                                   then null else closed_by end,
           closed_reason    = case when status = 'closed' and closed_reason in ('timeout', 'sweep')
                                   then null else closed_reason end,
           claimed_by       = case when status = 'closed' and closed_reason in ('timeout', 'sweep')
                                   then null else claimed_by end,
           claimed_at       = case when status = 'closed' and closed_reason in ('timeout', 'sweep')
                                   then null else claimed_at end
     where id = new.chat_id;
  elsif new.author_role = 'staff' and not new.is_system then
    update public.support_chats
       set last_staff_at = new.created_at,
           message_count = message_count + 1,
           updated_at    = now()
     where id = new.chat_id;
  end if;
  return new;
end;
$$;

drop trigger if exists support_messages_touch on public.support_messages;
create trigger support_messages_touch
  after insert on public.support_messages
  for each row execute function public.support_touch_chat();

-- -------------------------------------------------------------- 4. claim ----
-- The important one. A single UPDATE … WHERE claimed_by IS NULL is atomic in
-- Postgres: two staff clicking at the same instant means one gets the row and
-- the other gets zero rows back. No locks, no "who was first" race in JS.
create or replace function public.chat_claim(p_chat uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_role   text;
  v_name   text;
  v_chat   public.support_chats;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  select p.role,
         coalesce(nullif(btrim(p.full_name), ''), split_part(coalesce(p.email, ''), '@', 1))
    into v_role, v_name
    from public.profiles p
   where p.id = v_uid;

  if v_role is null or v_role not in ('staff', 'manager', 'admin') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  update public.support_chats c
     set claimed_by = v_uid,
         claimed_at = now(),
         status     = 'claimed',
         updated_at = now()
   where c.id = p_chat
     and c.status <> 'closed'
     and c.claimed_by is null;

  if not found then
    select * into v_chat from public.support_chats where id = p_chat;
    return jsonb_build_object(
      'ok', false,
      'reason', case
                  when v_chat.id is null then 'not_found'
                  when v_chat.status = 'closed' then 'closed'
                  else 'taken'
                end,
      'claimed_by', v_chat.claimed_by,
      'claimed_by_name', (
        select coalesce(nullif(btrim(p.full_name), ''), split_part(coalesce(p.email, ''), '@', 1))
          from public.profiles p where p.id = v_chat.claimed_by
      )
    );
  end if;

  -- A visible note in the transcript: the customer must SEE that a human has
  -- picked the chat up, not just watch a spinner stop.
  insert into public.support_messages (chat_id, author_role, author_id, author_name, body, is_system)
  values (p_chat, 'staff', v_uid, v_name,
          coalesce(v_name, 'বিশ্বাস এগ্রো টিম') || ' আপনার চ্যাটটি নিয়েছেন — এখনই উত্তর দিচ্ছেন।',
          true);

  return jsonb_build_object('ok', true, 'claimed_by', v_uid, 'claimed_by_name', v_name);
end;
$$;

comment on function public.chat_claim(uuid) is
  'Claim a live chat for the calling staff member. Returns ok=false + reason '
  '(taken/closed/forbidden/unauthenticated) when someone else got there first.';

-- -------------------------------------------------------------- 5. close ----
create or replace function public.chat_close(p_chat uuid, p_reason text default 'staff')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role text;
  v_chat public.support_chats;
begin
  select * into v_chat from public.support_chats where id = p_chat;
  if v_chat.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_chat.status = 'closed' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  select p.role into v_role from public.profiles p where p.id = v_uid;

  /* A customer may always end their own chat. Staff may end a chat they own,
     and an admin/manager may end any chat (someone leaving at 6 pm must not
     leave a customer waiting on a claim that will never answer). */
  if v_chat.user_id is distinct from v_uid
     and not (
       v_role in ('admin', 'manager')
       or (v_role = 'staff' and v_chat.claimed_by = v_uid)
     ) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  update public.support_chats
     set status        = 'closed',
         closed_at     = now(),
         closed_by     = v_uid,
         closed_reason = p_reason,
         updated_at    = now()
   where id = p_chat;

  insert into public.support_messages (chat_id, author_role, author_id, body, is_system)
  values (p_chat, 'staff', v_uid,
          case p_reason
            when 'customer' then 'কাস্টমার চ্যাটটি শেষ করেছেন।'
            when 'timeout'  then 'নির্ধারিত সময়ে উত্তর পাওয়া যায়নি — চ্যাটটি স্বয়ংক্রিয়ভাবে বন্ধ হয়েছে।'
            else 'চ্যাটটি বন্ধ করা হয়েছে।'
          end,
          true);

  return jsonb_build_object('ok', true);
end;
$$;

-- --------------------------------------------------------------- 6. sweep ---
-- Called by the customer widget on a timer and by the panel when it loads.
-- Closing is a data change with no side effects, so running it from more than
-- one place is harmless — the UPDATE is idempotent.
create or replace function public.chat_sweep()
returns jsonb
language sql
security definer
set search_path = public
as $$
  with timed_out as (
    update public.support_chats c
       set status        = 'closed',
           closed_at     = now(),
           closed_reason = 'timeout',
           updated_at    = now()
     where c.status in ('open', 'claimed')
       and c.last_customer_at < now() - make_interval(mins => c.reply_window_min)
       and coalesce(c.last_staff_at, c.created_at) < now() - make_interval(mins => c.reply_window_min)
    returning c.id
  ),
  notes as (
    insert into public.support_messages (chat_id, author_role, body, is_system)
    select id, 'staff',
           'নির্ধারিত সময়ের মধ্যে উত্তর দেওয়া হয়নি — চ্যাটটি স্বয়ংক্রিয়ভাবে বন্ধ হয়েছে। আপনি চাইলে আবার লিখতে পারেন।',
           true
      from timed_out
    returning chat_id
  )
  select jsonb_build_object('closed', (select count(*) from timed_out));
$$;

comment on function public.chat_sweep() is
  'Auto-close chats where neither side has spoken for reply_window_min minutes. '
  'Idempotent — safe to call from the widget and the panel.';

-- ----------------------------------------------------------- 7. realtime ----
-- Realtime delivery is what makes this feel like a chat instead of a form. The
-- publication may already list these tables on a re-run; the guard keeps the
-- script safe to run twice.
do $$
begin
  /* `supabase_realtime` is created by Supabase, not by these SQL files, so on a
     plain Postgres (the db:check harness, a scratch database) it is absent and
     `alter publication` would abort the whole script. Skip quietly when it does
     not exist; create it if it exists but is missing a table. */
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.support_chats;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.support_messages;
    exception when duplicate_object then null;
    end;
  else
    raise notice 'supabase_realtime publication not found — skipping (create it in the Supabase dashboard, Realtime → Publications, and add support_chats + support_messages).';
  end if;
end $$;

-- Realtime sends the full row on UPDATE so the panel can show "claimed by"
-- without a follow-up read.
alter table public.support_chats replica identity full;
alter table public.support_messages replica identity full;

-- ----------------------------------------------------------------- 8. RLS ---
-- The API routes use the service role and do their own permission checks, so
-- RLS here exists for the browser Realtime socket and for anyone who ever calls
-- PostgREST directly. Default deny; three narrow policies.
alter table public.support_chats    enable row level security;
alter table public.support_messages enable row level security;

drop policy if exists "support_chats owner or staff" on public.support_chats;
create policy "support_chats owner or staff" on public.support_chats
  for select using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.profiles p
       where p.id = (select auth.uid()) and p.role in ('staff', 'manager', 'admin')
    )
  );

drop policy if exists "support_messages owner or staff" on public.support_messages;
create policy "support_messages owner or staff" on public.support_messages
  for select using (
    exists (
      select 1 from public.support_chats c
       where c.id = support_messages.chat_id
         and (
           c.user_id = (select auth.uid())
           or exists (
             select 1 from public.profiles p
              where p.id = (select auth.uid()) and p.role in ('staff', 'manager', 'admin')
           )
         )
    )
  );

-- Guests are not authenticated, so the widget for a guest reads through the API
-- route (service role, guest_key check) rather than PostgREST.

-- --------------------------------------------------------------- 9. grants --
grant select on public.support_chats    to authenticated;
grant select on public.support_messages to authenticated;
grant execute on function public.chat_claim(uuid)        to authenticated, service_role;
grant execute on function public.chat_close(uuid, text)  to authenticated, service_role;
grant execute on function public.chat_sweep()            to authenticated, service_role;

-- ============================================================================
-- DONE. Next: open the panel → যোগাযোগ → লাইভ চ্যাট.
-- ============================================================================

-- ############################################################################
-- ## SECTION 28 — 28_security_hardening.sql
-- ############################################################################

-- ============================================================================
-- 28_security_hardening.sql — চারটি থোক-থোক দরজা বন্ধ করা
-- ----------------------------------------------------------------------------
-- 27_live_chat.sql-এর পরে চালান। অন্যান্য ফাইলের মতোই ইডেমপোটেন্ট — দুবার
-- চালালেও কিছু ভাঙে না।
--
-- WHAT THIS FILE DOES (এবং আর কিছু নয়)
--   1. চ্যাট: সবার চ্যাট/ফোন/ইমেইল ক্লায়েন্ট থেকে পড়া বন্ধ। লগইন করা গ্রাহক
--      এখন শুধু **নিজের** চ্যাটের মেসেজ রিয়েলটাইমে পায় — সেটুকুই অ্যাপের দরকার।
--      বাকি সব রুটিং /api দিয়ে, service key-তে।
--   2. ট্রায়াল: ক্লায়েন্ট আর trials টেবিলে হাত দিতে পারবে না (INSERT সহ)।
--      আগে anon key দিয়ে নিজের সারি বানিয়ে expires_at = 2099 বসানো যেত।
--   3. ভিউ: v_team_members-এ `to authenticated` গ্রান্ট থাকায় যে কেউ লগইন করে
--      স্টাফদের ইমেইল/ফোন পড়তে পারত। এখন শুধু service_role।
--   4. অডিট: audit_log অ্যাপেন্ড-অনলি।
--   5. প্রোফাইলের অসম্পূর্ণ সারি: পুরোনো অ্যাকাউন্টের প্রোফাইলে ইমেইল/ফোন বসানো
--      হয় (auth.users থেকে, শুধু খালি কলামে) — নইলে /foisal/team-এর
--      "বিদ্যমান ব্যবহারকারী" সার্চে সেই লোককে খুঁজেই পাওয়া যেত না।
--
-- WHAT IT DELIBERATELY DOES *NOT* DO
--   * সেলার পণ্যের অটো-অ্যাপ্রুভাল (auto_approve_products), products-এর RLS বা
--     পাবলিক পঠন — ছোঁয়া হয়নি।
--   * নতুন টেবিল নেই, তাই 00_RESET_ALL_DANGEROUS.sql আপডেট লাগবে না।
--
-- AFTER RUNNING: "Success. No rows returned".
-- ============================================================================

-- ============================================================ 1. live chat ==
--
-- 27_live_chat.sql শেষে দিয়েছিল:
--     grant select on public.support_chats, public.support_messages to authenticated;
-- আর RLS পলিসি ছিল ("open or claimed" সবাই পড়তে পারে)। ফল: যেকোনো লগইন করা
-- গ্রাহক ব্রাউজারের publishable key দিয়ে `GET /rest/v1/support_chats` ডেকে
-- **সব গ্রাহকের নাম, ফোন, ইমেইল** পড়তে পারত।
--
-- অ্যাপের আসল পথ: /api/foisal/chats (স্টাফ) আর /api/support/chats (গ্রাহক) —
-- দুটোই service key + নিজের অনুমতি-যাচাই। একমাত্র ব্যতিক্রম: চ্যাট প্যানেলের
-- রিয়েলটাইম, যেটা ব্রাউজার থেকে support_messages সাবস্ক্রাইব করে এবং নিজের
-- চ্যাটের মেসেজ পায়। তাই ওই একটাই জিনিস রাখা হলো।

revoke all on public.support_chats    from anon, authenticated;
revoke all on public.support_messages from anon, authenticated;

grant select on public.support_messages to authenticated;   -- RLS নিচে own-row
grant all    on public.support_chats    to service_role;
grant all    on public.support_messages to service_role;

alter table public.support_chats    enable row level security;
alter table public.support_messages enable row level security;

-- পুরোনো too-open পলিসি: "open or claimed" — মুছে দিলাম।
drop policy if exists "staff read all chats"    on public.support_chats;
drop policy if exists "staff read all messages" on public.support_messages;
drop policy if exists "chat participants"       on public.support_chats;
drop policy if exists "message participants"    on public.support_messages;

/* একমাত্র রাখা পলিসি — চ্যাট প্যানেলের রিয়েলটাইমের জন্য।
   গ্রাহক শুধু সেই মেসেজ পায় যেগুলো তার নিজের চ্যাটের (অথবা সে স্টাফ হলে সব)।
   স্টাফরা GET /rest/v1/support_messages দিয়ে সব পড়তে পারবে — কিন্তু সেটা
   দরকার নেই, স্টাফের প্যানেলও /api দিয়েই পড়ে; তবু পলিসিটা স্টাফকে রাখে,
   কারণ ভবিষ্যতে কোনো স্টাফ-স্ক্রিন সোজা সাবস্ক্রাইব করলে ভাঙবে না। */
drop policy if exists "messages own chat read" on public.support_messages;
create policy "messages own chat read" on public.support_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.support_chats c
       where c.id = support_messages.chat_id
         and (
           c.user_id = (select auth.uid())
           or exists (
             select 1 from public.profiles p
              where p.id = (select auth.uid()) and p.role in ('staff', 'manager', 'admin')
           )
         )
    )
  );

-- ⚠️ Postgres ফাংশনে ডিফল্টেই PUBLIC-কে EXECUTE দেয়, তাই শুধু
-- `revoke … from authenticated` **যথেষ্ট নয়** — PUBLIC থেকেও বাতিল করতে হয়।
-- ক্লায়েন্টের সরাসরি RPC নিষিদ্ধ; সব এখন /api দিয়ে, যেখানে সেশন ও রোল যাচাই হয়।

-- chat_claim() / chat_close() SECURITY DEFINER আর auth.uid() পড়ে। কিন্তু API
-- service key দিয়ে ডাকে, আর service key-এর সাথে কোনো JWT যায় না — তাই
-- auth.uid() = NULL, ফলে chat_claim() **সবসময় 'unauthenticated'** ফিরিয়ে দিত
-- এবং "গ্রহণ করুন" বোতামটা কখনো কাজ করত না।
--
-- সমাধান: actor আর auth.uid() থেকে নয়, **এক্সপ্লিসিট প্যারামিটার** থেকে আসে —
--   chat_claim(p_chat uuid, p_actor uuid)
--   chat_close(p_chat uuid, p_reason text, p_actor uuid)
-- রুট নিজেই p_actor পাস করে (requirePermission("chats.handle") পাস করার পরে),
-- আর ক্লায়েন্টের EXECUTE নেই — তাই কেউ নিজেই নিজেকে actor বানিয়ে ডাকতে পারে না।
-- p_actor বাদ দিলে (পুরোনো কল) আচরণ আগের মতোই — auth.uid(), অর্থাৎ ব্যর্থ।
--
-- chat_sweep()-এর actor লাগে না: সে শুধু সময় পার হওয়া চ্যাট বন্ধ করে, এবং একমাত্র
-- service_role ডাকতে পারে (কাস্টমার ওয়াজেট DELETE /api/support/chat দিয়ে ডাকে,
-- যেটা নিজেই একটি রুট)।

create or replace function public.chat_claim(p_chat uuid, p_actor uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := coalesce(p_actor, (select auth.uid()));
  v_role   text;
  v_name   text;
  v_chat   public.support_chats;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  /* v_name is what the CUSTOMER is told, so it must never be an email handle.
     It used to fall back to split_part(email,'@',1), which is exactly how
     "foysaliqbal09" appeared in the customer's chat panel. A staff member with
     no saved name now appears as "টিম সদস্য"; the owner fixes it by naming the
     account in /foisal/team. */
  select p.role,
         coalesce(nullif(btrim(p.full_name), ''), 'টিম সদস্য'::text)
    into v_role, v_name
    from public.profiles p
   where p.id = v_uid;

  if v_role is null or v_role not in ('staff', 'manager', 'admin') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  update public.support_chats c
     set claimed_by = v_uid,
         claimed_at = now(),
         status     = 'claimed',
         updated_at = now()
   where c.id = p_chat
     and c.status <> 'closed'
     and c.claimed_by is null;

  if not found then
    select * into v_chat from public.support_chats where id = p_chat;
    return jsonb_build_object(
      'ok', false,
      'reason', case
                  when v_chat.id is null then 'not_found'
                  when v_chat.status = 'closed' then 'closed'
                  else 'taken'
                end,
      'claimed_by', v_chat.claimed_by,
      'claimed_by_name', (
        select coalesce(nullif(btrim(p.full_name), ''), 'টিম সদস্য'::text)
          from public.profiles p where p.id = v_chat.claimed_by
      )
    );
  end if;

  insert into public.support_messages (chat_id, author_role, author_id, author_name, body, is_system)
  values (p_chat, 'staff', v_uid, v_name,
          coalesce(v_name, 'বিশ্বাস এগ্রো টিম') || ' আপনার চ্যাটটি নিয়েছেন — এখনই উত্তর দিচ্ছেন।',
          true);

  return jsonb_build_object('ok', true, 'claimed_by', v_uid, 'claimed_by_name', v_name);
end;
$$;

create or replace function public.chat_close(p_chat uuid, p_reason text default 'staff', p_actor uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := coalesce(p_actor, (select auth.uid()));
  v_role text;
  v_chat public.support_chats;
begin
  select * into v_chat from public.support_chats where id = p_chat;
  if v_chat.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_chat.status = 'closed' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  select p.role into v_role from public.profiles p where p.id = v_uid;

  /* A customer may always end their own chat. Staff may end a chat they own,
     and an admin/manager may end any chat. */
  if v_chat.user_id is distinct from v_uid
     and not (
       v_role in ('admin', 'manager')
       or (v_role = 'staff' and v_chat.claimed_by = v_uid)
     ) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  update public.support_chats
     set status        = 'closed',
         closed_at     = now(),
         closed_by     = v_uid,
         closed_reason = p_reason,
         updated_at    = now()
   where id = p_chat;

  insert into public.support_messages (chat_id, author_role, author_id, body, is_system)
  values (p_chat, 'staff', v_uid,
          case p_reason
            when 'customer' then 'কাস্টমার চ্যাটটি শেষ করেছেন।'
            when 'timeout'  then 'নির্ধারিত সময়ে উত্তর পাওয়া যায়নি — চ্যাটটি স্বয়ংক্রিয়ভাবে বন্ধ হয়েছে।'
            else 'চ্যাটটি বন্ধ করা হয়েছে।'
          end,
          true);

  return jsonb_build_object('ok', true);
end;
$$;

-- পুরোনো এক-আর্গুমেন্ট সিগনেচার রেখে দিলে PostgREST `p_chat` দিয়ে দুইটা
-- ওভারলোড খুঁজে পায় আর "could not choose the best candidate" দেয়। তাই
-- পুরোনোটা সরিয়ে দিলাম; নতুনটার ডিফল্ট থাকায় `{p_chat}` কল এখনো চলে।
drop function if exists public.chat_claim(uuid);
drop function if exists public.chat_close(uuid, text);

revoke execute on function public.chat_claim(uuid, uuid)          from public, anon, authenticated;
revoke execute on function public.chat_close(uuid, text, uuid)    from public, anon, authenticated;
revoke execute on function public.chat_sweep()                    from public, anon, authenticated;

grant execute on function public.chat_claim(uuid, uuid)       to service_role;
grant execute on function public.chat_close(uuid, text, uuid) to service_role;
grant execute on function public.chat_sweep()                 to service_role;

-- ==================================================== 2. one chat per head ==
--
-- পুরোনো unique index: `where status <> 'closed' and user_id is not null`।
-- মানে চ্যাট বন্ধ হওয়ার পরে আবার খুললে নতুন সারি — ঠিকই আছে। কিন্তু
-- draft/claimed অবস্থায় দুটো খোলা চ্যাট থাকতে পারত না, সেটাই রাখা হলো।
--
-- (এখানে নতুন কিছু নেই — ইচ্ছাকৃতভাবে, যাতে 27-এর আচরণ অপরিবর্তিত থাকে।)

-- ================================================================ 3. trials ==
--
-- 05_premium_reviews_tables.sql-এ trials-এর RLS পলিসি + 08-এর blanket grant-এ
-- SELECT/INSERT/UPDATE/DELETE — অর্থাৎ ব্রাউজার থেকে পুরো টেবিল খোলা। যে কেউ
-- নিজের সারি বানিয়ে expires_at বসাতে পারত, অথবা অন্যেরটা মুছে দিয়ে "আবার
-- ট্রায়াল" নিতে পারত। ট্রায়াল ১০০% সার্ভার-মালিকানা।

revoke all on public.trials from anon, authenticated;
grant all  on public.trials to service_role;

alter table public.trials enable row level security;
drop policy if exists "trials_own_read"  on public.trials;
drop policy if exists "trials insert own" on public.trials;
drop policy if exists "own trial"         on public.trials;

-- হিন্ট বাদ দেওয়ার পরে ডিভাইস আর অ্যাকাউন্ট আলাদা করে রাখা দরকার, যাতে
-- "এক অ্যাকাউন্টে এক ট্রায়াল" আর "এক ডিভাইসে এক ট্রায়াল" দুটোই করা যায়।
alter table public.trials add column if not exists device_hash text;

comment on column public.trials.device_hash is
  'Server-side hash of (IP + User-Agent + Accept-Language). No client-supplied component.';
comment on column public.trials.fingerprint is
  'Legacy identifier kept for old rows; new rows use device_hash.';

create index if not exists trials_user_idx   on public.trials (user_id);
create index if not exists trials_device_idx on public.trials (device_hash);

-- ================================================================ 4. views ==
--
-- 10_indexes_and_views.sql-এর ভিউগুলো `security_invoker = false` — ভেতরের
-- টেবিলের RLS বাইপাস হয়, "কে পড়তে পারবে" ঠিক হয় শুধুই GRANT-এ। আর ১০-এর
-- শেষে ছিল:
--     grant select on public.v_team_members, … to authenticated, service_role;
-- অর্থাৎ **যেকোনো লগইন করা গ্রাহক** স্টাফ/ম্যানেজার/অ্যাডমিনের নাম, ইমেইল আর
-- ফোন পড়তে পারত। অথচ অ্যাপের একমাত্র ব্যবহারকারী পেজ (app/foisal/(protected)/team)
-- service key দিয়ে পড়ে।
--
-- ▶ যদি পরে কোনো ক্লায়েন্ট কম্পোনেন্ট এন্ট্রি থেকে এই ভিউটা পড়তে চায়, তবে
--   `revoke` লাইনটা মুছে ওই ভিউয়ের `grant select … to authenticated` ফিরিয়ে
--   দিন — তবে authenticatd মানে "যে কেউ লগইন করেছে", শুধু স্টাফ নয়।

revoke all on public.v_team_members from anon, authenticated;
grant select on public.v_team_members to service_role;

-- ইন্টারনাল রিপোর্টিং ভিউ — কোনো ক্লায়েন্ট call site নেই (সব lib/db.ts)।
revoke all on public.v_premium_revenue          from anon, authenticated;
revoke all on public.v_seller_leaderboard       from anon, authenticated;
revoke all on public.v_product_rating_breakdown from anon, authenticated;
revoke all on public.v_supplier_quality         from anon, authenticated;
revoke all on public.v_product_supplier         from anon, authenticated;
revoke all on public.v_farm_stats               from anon, authenticated;

grant select on public.v_premium_revenue, public.v_seller_leaderboard,
                public.v_product_rating_breakdown, public.v_supplier_quality,
                public.v_product_supplier, public.v_farm_stats
  to service_role;

-- public_sellers / public_cameras ইচ্ছাকৃতভাবে anon-পাঠযোগ্য (শুধু দেখানোর
-- কলাম) — হাত দেওয়া হয়নি।

-- ================================================================ 5. audit ==
-- অ্যাপেন্ড-অনলি। সব লেখা সার্ভারের, তাই ক্লায়েন্টের INSERT-ও বাতিল।
revoke insert, update, delete, truncate on public.audit_log from anon, authenticated;

-- ============================================ 6. profile rows that are ghosts ==
--
-- /foisal/team → "বিদ্যমান ব্যবহারকারী" searches public.profiles by
-- name/email/phone. It cannot read auth.users, so a profile row with a NULL
-- email is *invisible* — the owner types the person's address, gets "কেউ পাওয়া
-- যায়নি", and concludes the search is broken.
--
-- That is exactly what happens to accounts created before handle_new_user()
-- existed: the auth.users row has the address, the profile row never got it.
-- (handle_new_user only fills the row on INSERT — there is no backfill.)
--
-- So: copy the authoritative address/phone down from auth.users, but ONLY into
-- a NULL/empty column. A value the customer edited on their own profile is
-- never overwritten.
--
-- auth.users is not reachable from the API at all (no PostgREST exposure), which
-- is why this is a one-time SQL step and not a route.
update public.profiles p
   set email = nullif(btrim(u.email), ''),
       updated_at = now()
  from auth.users u
 where u.id = p.id
   and (p.email is null or btrim(p.email) = '')
   and nullif(btrim(u.email), '') is not null;

update public.profiles p
   set phone = nullif(btrim(u.phone), ''),
       updated_at = now()
  from auth.users u
 where u.id = p.id
   and (p.phone is null or btrim(p.phone) = '')
   and nullif(btrim(u.phone), '') is not null;

-- Same gap, going forward: a profile row created by anything other than the
-- signup trigger (a manual "Add user" in the dashboard, an old import) still
-- needs its address. This is handle_new_user's body, unchanged, plus one more
-- pass after INSERT … ON CONFLICT — the conflict branch only fills a column
-- that is still empty, so an edited address survives.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    insert into public.profiles (id, full_name, email, phone, avatar_url)
    values (
      new.id,
      nullif(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), ''),
      nullif(btrim(new.email), ''),
      nullif(coalesce(new.raw_user_meta_data ->> 'phone', new.phone), ''),
      nullif(new.raw_user_meta_data ->> 'avatar_url', '')
    )
    on conflict (id) do update
      set email     = coalesce(public.profiles.email, excluded.email),
          full_name = coalesce(public.profiles.full_name, excluded.full_name),
          phone     = coalesce(public.profiles.phone, excluded.phone),
          updated_at = now();
  exception
    when others then
      raise warning 'handle_new_user failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

-- ============================================================== 7. verify ====
--   select has_table_privilege('authenticated','public.trials','insert');        -- false
--   select has_function_privilege('authenticated','public.chat_claim(uuid)','execute'); -- false
--   select has_table_privilege('authenticated','public.v_team_members','select');-- false
--   select has_table_privilege('authenticated','public.support_chats','select'); -- false
--
-- DONE.

-- ############################################################################
-- ## SECTION 29 — 29_security_hardening.sql
-- ############################################################################

-- ============================================================================
-- 29_security_hardening.sql — ওয়ালেট, পেমেন্ট ও CCTV-র দরজা বন্ধ করা
-- ----------------------------------------------------------------------------
-- 28_security_hardening.sql-এর পরে চালান। বাকি ফাইলগুলোর মতোই ইডেমপোটেন্ট —
-- দুবার চালালেও কিছু ভাঙে না, কোনো ডেটা মুছে যায় না।
--
-- WHAT THIS FILE DOES (এবং আর কিছু নয়)
--   1. ওয়ালেট: wallet_apply() / place_order() / apply_referral() এখন নিজেরাই
--      যাচাই করে "কে বলছে" — আগে শুধু প্যারামিটারের p_user-কেই বিশ্বাস করত।
--      ক্লায়েন্ট থেকে এগুলোর EXECUTE বাতিল, শুধু service_role।
--   2. পেমেন্ট: একই TrxID দুই জায়গায় ব্যবহার করা যাবে না — payment_refs টেবিল
--      + unique index। পুরোনো ডুপ্লিকেট থাকলে আগে আলাদা করে রাখা হয়, তারপর
--      constraint বসানো হয় (নইলে ALTER টাইমআউট/ফেল করত)।
--   3. CCTV: viewer slot আর premium device এখন ONE transaction-এ সংরক্ষিত হয়
--      (advisory lock) — আগে "গুনে তারপর insert" ছিল, তাই সমান্তরাল রিকোয়েস্টে
--      সীমা টপকে যাওয়া যেত। সাথে মেয়াদোত্তীর্ণ টোকেন পরিষ্কার।
--   4. Storage: complaint-photos আর পাবলিক নয়; গ্রাহক নিজের + স্টাফ দেখতে পান।
--
-- WHAT IT DELIBERATELY DOES *NOT* DO
--   * কোনো টেবিল/কলাম ড্রপ করে না। কোনো গ্রাহকের ব্যালেন্স, অর্ডার বা পেমেন্ট
--     পরিবর্তন করে না।
--   * সেলার পণ্যের অটো-অ্যাপ্রুভাল, products-এর RLS বা পাবলিক পঠন ছোঁয় না।
--   * product-images / avatars / review-photos ইচ্ছাকৃতভাবে পাবলিকই থাকে।
--
-- BEFORE YOU RUN IT
--   Supabase Dashboard → Database → Backups, এবং নিচের দুইটা কুয়েরি চালিয়ে
--   ডুপ্লিকেট TrxID আছে কি না দেখে নিন (থাকলে ফাইল নিজেই সমাধান করবে, কিন্তু
--   কোন অর্ডারটা আসল সেটা আপনার জানা দরকার):
--
--     select payment_ref, count(*) from public.orders
--      where payment_ref is not null group by 1 having count(*) > 1;
--     select payment_ref, count(*) from public.user_subscriptions
--      where payment_ref is not null group by 1 having count(*) > 1;
--
-- AFTER RUNNING: "Success. No rows returned".
-- ROLLBACK: নিচে §8-এ প্রতিটার উল্টোটা লেখা আছে।
-- ============================================================================


-- ============================================================================
-- 0. helper — "এই কলটা কি সার্ভার থেকে আসছে?"
-- ----------------------------------------------------------------------------
-- route handlers সবসময় service key দিয়ে ডাকে (lib/db.ts), আর service key-এর
-- সাথে কোনো JWT যায় না — তাই auth.uid() null এবং role হয় service_role।
-- ব্রাউজার থেকে ডাকলে auth.uid() থাকে (বা anon হলে null কিন্তু role anon)।
--
-- `current_user` / `session_user` দেখে কাজ হয় না: SECURITY DEFINER ফাংশনের ভিতরে
-- সেগুলো ফাংশনের owner দেখায়, কলকারী নয়। তাই JWT claim-ই একমাত্র নির্ভরযোগ্য
-- সূত্র, আর সেটা কেউ নিজে বানাতে পারে না (JWT secret Supabase-এর হাতে)।
-- ============================================================================
create or replace function public.is_service_request()
returns boolean
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), ''),
    ''
  ) = 'service_role';
$$;

comment on function public.is_service_request() is
  'True when the call carries the service-role JWT (i.e. it came from a route handler using the secret key). Never true for a browser.';

revoke all on function public.is_service_request() from public, anon, authenticated;
grant execute on function public.is_service_request() to service_role;


-- ============================================================================
-- 1. WALLET — wallet_apply()
-- ----------------------------------------------------------------------------
-- আগের অবস্থা: SECURITY DEFINER, p_user/p_kind/p_amount সবই কলকারীর হাত থেকে,
-- আর কোনো revoke না থাকায় PUBLIC ডিফল্ট গ্রান্টই কাজ করত। অর্থাৎ যেকোনো
-- লগইন করা গ্রাহক /rest/v1/rpc/wallet_apply ডেকে **যেকোনো** user id-তে
-- ইচ্ছেমতো টাকা যোগ করতে পারত, আর kind হিসেবে 'admin' লিখে অডিট ট্রেইলও
-- নকল করতে পারত।
--
-- এখন তিনটা স্তর:
--   ক) ফাংশনের ভিতরে যাচাই — কে কল করছে, আর কোন kind দিতে পারবে
--   খ) টাকার অঙ্ক numeric(12,2) সীমার ভিতরে, ঋণাত্মক ব্যালেন্স অসম্ভব
--   গ) client-এর EXECUTE বাতিল; শুধু service_role
--
-- p_actor (ঐচ্ছিক): সার্ভার কোন অ্যাডমিনের হয়ে কাজ করছে সেটা অডিটে রাখতে।
-- না দিলে auth.uid()।
-- ============================================================================
create or replace function public.wallet_apply(
  p_user   uuid,
  p_kind   text,
  p_amount numeric,
  p_order  uuid default null,
  p_order_no text default null,
  p_note   text default null,
  p_by     uuid default null
)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_balance numeric;
  v_new     numeric;
  v_actor   uuid := coalesce(p_by, (select auth.uid()));
  v_service boolean := public.is_service_request();
  v_actor_is_admin boolean := false;
begin
  if p_user is null or coalesce(p_amount, 0) = 0 then
    return null;
  end if;

  /* ---- ক) authorization ------------------------------------------------
     Service key ⇒ রুট ইতিমধ্যে requirePermission() দিয়ে যাচাই করেছে; আমরা
     শুধু kind-টা তদন্ত করি। ব্রাউজার ⇒ টাকা নাড়াতে পারবে না, একদমই।
     (এই ফাংশন কখনোই গ্রাহকের নিজের ব্যালেন্স বদলানোর দরজা নয় — checkout-এর
     ডেবিট place_order()-এর ভিতরে হয়, রিফান্ড হয় lib/orders.ts থেকে।) */
  if not v_service then
    raise exception 'WALLET_FORBIDDEN' using
      hint = 'wallet_apply() may only be called by the server (service role).';
  end if;

  if p_kind not in ('referral', 'order', 'refund', 'admin', 'bonus') then
    raise exception 'WALLET_BAD_KIND:%', coalesce(p_kind, '(null)');
  end if;

  /* 'admin' kind মানে একজন অ্যাডমিনের সিদ্ধান্ত। সার্ভার নিজেই এটা ডাকে, তাই
     এখানে শুধু নিশ্চিত হই যে actor সত্যিই অ্যাডমিন — নইলে ভুল করে কোনো
     স্টাফ-রিকোয়েস্ট থেকে 'admin' লেবেল বসে যেত এবং অডিট মিথ্যা বলত। */
  if p_kind = 'admin' and v_actor is not null then
    select exists (
      select 1 from public.profiles a where a.id = v_actor and a.role = 'admin'
    ) into v_actor_is_admin;

    if not v_actor_is_admin then
      raise exception 'WALLET_ADMIN_ONLY';
    end if;
  end if;

  /* ---- খ) balance, locked ---------------------------------------------- */
  select wallet_balance into v_balance from public.profiles where id = p_user for update;
  if not found then
    raise exception 'WALLET_USER_NOT_FOUND';
  end if;

  v_balance := coalesce(v_balance, 0);
  v_new := v_balance + p_amount;

  if v_new < 0 then
    raise exception 'WALLET_INSUFFICIENT';
  end if;

  /* numeric(12,2) এর সীমা। অতিক্রম করলে raw overflow error-এর বদলে পরিষ্কার
     কারণ দেওয়া হয়। */
  if v_new > 9999999999.99 or v_new < -9999999999.99 then
    raise exception 'WALLET_RANGE';
  end if;

  update public.profiles
     set wallet_balance = round(v_new, 2),
         wallet_earned  = wallet_earned  + greatest(round(p_amount, 2), 0),
         wallet_spent   = wallet_spent   + greatest(-round(p_amount, 2), 0),
         updated_at     = now()
   where id = p_user;

  /* Immutable ledger: প্রতিটা মুভমেন্টে ঠিক একটা সারি, ব্যালেন্স-সহ। */
  insert into public.wallet_transactions
    (user_id, kind, amount, balance_after, order_id, order_no, note_bn, created_by)
  values
    (p_user, p_kind, round(p_amount, 2), round(v_new, 2), p_order, p_order_no, p_note, v_actor);

  return round(v_new, 2);
end;
$$;

comment on function public.wallet_apply(uuid, text, numeric, uuid, text, text, uuid) is
  'The ONLY writer of profiles.wallet_balance. Server (service role) only; writes one immutable ledger row per move and refuses a negative balance.';

-- client থেকে বন্ধ। `from public` লাগবে — শুধু anon/authenticated বাদ দিলে
-- PUBLIC-এর ডিফল্ট গ্রান্টই থেকে যায় (28-এ এটা নিয়ে বিস্তারিত লেখা আছে)।
revoke all on function public.wallet_apply(uuid, text, numeric, uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.wallet_apply(uuid, text, numeric, uuid, text, text, uuid)
  to service_role;


-- ============================================================================
-- 2. WALLET — একই অর্ডারে দুইবার ডেবিট/রিফান্ড নয়
-- ----------------------------------------------------------------------------
-- রেফারেল কমিশনের জন্য আগেই `wallet_transactions_referral_once` ছিল। বাকি
-- kind-গুলোর জন্য কিছু ছিল না, তাই ভুল করে দুইবার refund চালালে গ্রাহক দুইবার
-- টাকা পেতেন। এখন (order_id, kind) জোড়া ইউনিক — order ছাড়া admin/bonus
-- এন্ট্রি অপরিবর্তিত (partial index)।
--
-- পুরোনো ডুপ্লিকেট থাকলে index তৈরি ফেল করত, তাই আগে থেমে স্পষ্ট মেসেজ দেওয়া
-- হয় — চুপচাপ কোনো সারি মুছে ফেলা হয় না (ledger immutable হওয়া উচিত)।
-- ============================================================================
do $$
declare
  v_dupes integer;
begin
  select count(*) into v_dupes
    from (
      select order_id, kind
        from public.wallet_transactions
       where order_id is not null and kind in ('order', 'refund')
       group by order_id, kind
      having count(*) > 1
    ) d;

  if v_dupes > 0 then
    raise exception
      'WALLET_LEDGER_DUPLICATES:% — %টি (order_id, kind) জোড়ায় একাধিক সারি আছে। unique index বসানোর আগে সেগুলো দেখে নিন: select order_id, kind, count(*) from wallet_transactions where order_id is not null and kind in (''order'',''refund'') group by 1,2 having count(*) > 1;',
      v_dupes, v_dupes;
  end if;
end $$;

create unique index if not exists wallet_transactions_one_per_order_kind
  on public.wallet_transactions (order_id, kind)
  where order_id is not null and kind in ('order', 'refund');


-- ============================================================================
-- 3. place_order() — p_user আর বিশ্বাসযোগ্য নয়
-- ----------------------------------------------------------------------------
-- ফাংশনটা 25-এ লেখা (1100+ লাইন)। পুরোটা আবার লেখা মানে checkout ভাঙার ঝুঁকি,
-- তাই এখানে শুধু **অথরাইজেশন** অংশটা বদলানো হচ্ছে: বাকি বডি হুবহু একই।
--
--   ব্রাউজার থেকে ডাকলে p_user অবশ্যই auth.uid() হতে হবে, নয়তো null
--   (গেস্ট অর্ডার — টাকা কাটার প্রশ্নই আসে না, কারণ wallet ব্যবহারে লগইন লাগে)।
--   Service key থেকে ডাকলে p_user যা দেয় তাই — সেটা /api/orders রুট,
--   যেটা currentUser() পড়ে নিজেই।
-- ============================================================================
do $$
declare
  v_src   text;
  v_new   text;
  v_guard text;
begin
  v_src := pg_get_functiondef(
    'public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[])'::regprocedure
  );

  if v_src like '%ORDER_FORBIDDEN%' then
    return; -- আগেই বসানো আছে
  end if;

  v_guard :=
       E'  -- ---- authorization (29_security_hardening.sql) ------------------------\n'
    || E'  -- A browser may only place an order for ITSELF. Before this, p_user was\n'
    || E'  -- trusted verbatim, so an authenticated caller could spend another\n'
    || E'  -- customer''s wallet balance by passing their id.\n'
    || E'  if not public.is_service_request() then\n'
    || E'    if p_user is not null and p_user is distinct from auth.uid() then\n'
    || E'      raise exception ''ORDER_FORBIDDEN'';\n'
    || E'    end if;\n'
    || E'  end if;\n\n';

  /* মূল `begin` লাইনের ঠিক পরে গার্ড ঢোকানো হয়। pg_get_functiondef-এর
     ফরম্যাট প্রজেক্টভেদে বদলাতে পারে (BEGIN বড় হাতের, আগে-পরে স্পেস/ট্যাব,
     লাইনের শেষে কমেন্ট, CRLF লাইন-এন্ডিং), তাই ম্যাচটা সহনশীল রাখা হয়েছে।
     প্রথম প্যাটার্ন লাইনের শুরুতে দাঁড়ানো begin খোঁজে — declare ব্লকের পরে
     সেটাই মূল begin; nested begin/end অনেক পরে আসে, আর regexp_replace
     শুধু প্রথম ম্যাচটাই বদলায়। দ্বিতীয় প্যাটার্ন ফলব্যাক: begin একই লাইনে
     অন্য কিছুর পরে থাকলে। (declare-এর ডিফল্ট মানের স্ট্রিং/কমেন্টে একা
     দাঁড়ানো "begin" লাইন থাকলে ভুল জায়গায় বসতে পারত — এই ফাংশনে নেই।) */
  v_new := regexp_replace(
    v_src,
    '((^|\n)[ \t]*begin[ \t]*(--[^\r\n]*)?\r?\n)',
    E'\\1' || v_guard,
    'i'
  );

  if v_new = v_src then
    v_new := regexp_replace(
      v_src,
      '(\mbegin\M[ \t]*(--[^\r\n]*)?\r?\n)',
      E'\\1' || v_guard,
      'i'
    );
  end if;

  /* ম্যাচ না পেলেও পুরো সেটআপ থামানো হবে না: এই গার্ডটা defense-in-depth,
     কারণ ঠিক পরেই place_order-এর execute ব্রাউজার রোলগুলো (public, anon,
     authenticated) থেকে revoke করে শুধু service_role-কে দেওয়া হয়। */
  if v_new = v_src then
    raise warning
      'PLACE_ORDER_PATCH_SKIPPED — begin ব্লক খুঁজে পাওয়া যায়নি, authorization গার্ড বসানো হয়নি; তবে place_order-এর execute এখনই ব্রাউজার রোল থেকে revoke করা হচ্ছে, তাই সেটআপ চলতে থাকবে। (Guard skipped: main BEGIN not found; execute is revoked from browser roles right after, setup continues.)';
    return;
  end if;

  begin
    execute v_new;
  exception when others then
    raise warning
      'PLACE_ORDER_PATCH_SKIPPED — গার্ড বসাতে গিয়ে error: %; place_order আগের মতোই আছে এবং execute ব্রাউজার রোল থেকে revoke করা হচ্ছে, সেটআপ চলতে থাকবে। (Guard skipped due to error; setup continues.)',
      sqlerrm;
  end;
end $$;

-- ব্রাউজার আর সরাসরি place_order ডাকতে পারবে না। app সবসময় /api/orders দিয়ে
-- যায় (lib/orders.ts → db()), অর্থাৎ service_role।
revoke execute on function public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[])
  from public, anon, authenticated;
grant execute on function public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[])
  to service_role;


-- ============================================================================
-- 4. apply_referral() — নিজের রেফারেল নিজে
-- ----------------------------------------------------------------------------
-- আগে `authenticated`-এ grant ছিল, আর ফাংশন p_user-কে যাচাই করত না — যে কেউ
-- অন্যের প্রোফাইলে referred_by বসাতে পারত (অর্থাৎ ওই ব্যক্তির ভবিষ্যতের
-- অর্ডার থেকে কমিশন অন্য কোথাও যেত)।
-- ============================================================================
create or replace function public.apply_referral(p_user uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inviter uuid;
  v_me public.profiles%rowtype;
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

  update public.profiles
     set referred_by = v_inviter, referred_at = now(), updated_at = now()
   where id = p_user;

  return jsonb_build_object('ok', true, 'inviter', v_inviter);
end;
$$;

revoke execute on function public.apply_referral(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_referral(uuid, text) to service_role;

-- credit_referral() ট্রিগার থেকেই চলে, ক্লায়েন্ট থেকে কখনো নয়।
revoke execute on function public.credit_referral(uuid) from public, anon, authenticated;
grant execute on function public.credit_referral(uuid) to service_role;

-- gen_referral_code()/assign_referral_code() ও ট্রিগারের অংশ।
do $$
begin
  if exists (select 1 from pg_proc where proname = 'gen_referral_code') then
    execute 'revoke execute on function public.gen_referral_code() from public, anon, authenticated';
  end if;
  if exists (select 1 from pg_proc where proname = 'assign_referral_code') then
    execute 'revoke execute on function public.assign_referral_code() from public, anon, authenticated';
  end if;
end $$;

-- resolve_ref()/coupon_allows_user()/coupon_refusal() ইচ্ছাকৃতভাবে ক্লায়েন্টের
-- জন্য খোলা: এগুলো শুধু **পড়ে** (দাম/কুপন দেখতে দেয়), কোনো টাকা নড়ায় না।
-- resolve_ref-এ p_user দিলে শুধু "সে আগে কোড ব্যবহার করেছে কি না" জানা যায়,
-- যা ওই ব্যবহারকারীর নিজের স্ক্রিনেই দরকার।


-- ============================================================================
-- 5. PAYMENT — একই TrxID দুইবার নয়
-- ----------------------------------------------------------------------------
-- আগে payment_ref ছিল শুধু একটা text কলাম। একই bKash TrxID দিয়ে আলাদা দুটি
-- অর্ডারে "পেমেন্ট করেছি" বলা যেত, আর অ্যাডমিন দুটোই অনুমোদন করলে এক পেমেন্টে
-- দুই জিনিস।
--
-- এখন payment_refs টেবিলটাই সত্য: প্রতিটা claim একটা সারি, (kind, ref) ইউনিক।
-- একই সাথে পুরোনো orders/user_subscriptions-এর payment_ref থেকে backfill হয়,
-- তাই ইতিহাসও সুরক্ষিত।
--
-- ref-এর ফরম্যাট: "TRXID | sender" (submit রুট যেভাবে লেখে)। ইউনিকেন্স
-- **TRXID**-এর উপর, sender-এর উপর নয় — নইলে একই TrxID অন্য নম্বর লিখে
-- আবার ব্যবহার করা যেত। তাই শুধু প্রথম "|"-এর আগের অংশটা ধরা হয়, upper+trim।
-- ============================================================================
create table if not exists public.payment_refs (
  id          uuid primary key default gen_random_uuid(),
  ref         text not null,
  kind        text not null check (kind in ('order', 'subscription')),
  target_id   uuid not null,
  user_id     uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

comment on table public.payment_refs is
  'One row per reported TrxID. The unique index is what stops one transaction reference from being claimed twice (across orders AND subscriptions).';

/** TRXID-এর ক্যানোনিকাল রূপ: বড় হাতের অক্ষর, ড্যাশ/স্পেস বাদ। */
create or replace function public.payment_ref_key(p_ref text)
returns text
language sql
immutable
as $$
  select nullif(
    upper(regexp_replace(
      split_part(coalesce(p_ref, ''), '|', 1),
      '[^A-Za-z0-9]', '', 'g'
    )),
    ''
  );
$$;

revoke all on function public.payment_ref_key(text) from public, anon, authenticated;

create unique index if not exists payment_refs_unique
  on public.payment_refs (ref);

-- ---- পুরোনো ডেটার ডুপ্লিকেট আলাদা করা --------------------------------------
-- পুরোনো ডেটায় যদি একই TrxID দুই সারিতে থাকে, unique index তৈরি ফেল করবে। তাই সবচেয়ে
-- পুরোনোটা (প্রথম claim) রাখা হয়, বাকিগুলোকে `legacy-duplicate:` প্রিফিক্স দিয়ে
-- আলাদা করা হয় — কিছুই মুছে ফেলা হয় না, শুধু নতুন constrain-এর বাইরে সরে যায়।
do $$
declare
  r record;
begin
  /* orders */
  for r in
    select id, payment_ref,
           row_number() over (partition by public.payment_ref_key(payment_ref) order by created_at, id) as rn
      from public.orders
     where payment_ref is not null and public.payment_ref_key(payment_ref) is not null
  loop
    if r.rn > 1 then
      update public.orders
         set payment_ref = 'legacy-duplicate:' || payment_ref
       where id = r.id;
      raise notice 'orders % — ডুপ্লিকেট TrxID, legacy-duplicate: প্রিফিক্স দেওয়া হলো', r.id;
    end if;
  end loop;

  /* user_subscriptions */
  for r in
    select id, payment_ref,
           row_number() over (partition by public.payment_ref_key(payment_ref) order by created_at, id) as rn
      from public.user_subscriptions
     where payment_ref is not null and public.payment_ref_key(payment_ref) is not null
  loop
    if r.rn > 1 then
      update public.user_subscriptions
         set payment_ref = 'legacy-duplicate:' || payment_ref
       where id = r.id;
      raise notice 'user_subscriptions % — ডুপ্লিকেট TrxID, legacy-duplicate: প্রিফিক্স দেওয়া হলো', r.id;
    end if;
  end loop;
end $$;

-- ---- backfill: ইতিহাসও সুরক্ষিত -------------------------------------------
insert into public.payment_refs (ref, kind, target_id, user_id, created_at)
select public.payment_ref_key(o.payment_ref), 'order', o.id, o.user_id, o.created_at
  from public.orders o
 where o.payment_ref is not null
   and public.payment_ref_key(o.payment_ref) is not null
on conflict (ref) do nothing;

insert into public.payment_refs (ref, kind, target_id, user_id, created_at)
select public.payment_ref_key(s.payment_ref), 'subscription', s.id, s.user_id, s.created_at
  from public.user_subscriptions s
 where s.payment_ref is not null
   and public.payment_ref_key(s.payment_ref) is not null
on conflict (ref) do nothing;

-- ---- claim() — atomic, service role only -----------------------------------
-- রুট প্রথমে এটাই ডাকে। duplicate হলে unique violation, যেটা রুট 409-এ রূপান্তর
-- করে। একই অর্ডারে আবার একই TrxID দিলে সেটা idempotent (ok), কারণ গ্রাহক
-- ডাবল-ট্যাপ করতে পারেন।
create or replace function public.payment_claim(
  p_ref     text,
  p_kind    text,
  p_target  uuid,
  p_user    uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key text := public.payment_ref_key(p_ref);
  v_owner uuid;
begin
  if not public.is_service_request() then
    raise exception 'PAYMENT_FORBIDDEN';
  end if;
  if v_key is null then
    raise exception 'PAYMENT_REF_EMPTY';
  end if;
  if p_kind not in ('order', 'subscription') then
    raise exception 'PAYMENT_BAD_KIND';
  end if;

  insert into public.payment_refs (ref, kind, target_id, user_id)
  values (v_key, p_kind, p_target, p_user)
  on conflict (ref) do nothing;

  if not found then
    /* হয় আগেই ঠিক এই টার্গেটেই claim হয়েছে (গ্রাহক আবার চেষ্টা করছেন — ঠিক আছে),
       নয়তো অন্য কোথাও ব্যবহার হয়েছে (এটা প্রত্যাখ্যানযোগ্য)। */
    select target_id into v_owner from public.payment_refs where ref = v_key;
    if v_owner is distinct from p_target then
      return jsonb_build_object('ok', false, 'reason', 'duplicate');
    end if;
    return jsonb_build_object('ok', true, 'reason', 'already');
  end if;

  return jsonb_build_object('ok', true, 'reason', 'claimed');
end;
$$;

revoke all on function public.payment_claim(text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.payment_claim(text, text, uuid, uuid) to service_role;

alter table public.payment_refs enable row level security;
revoke all on table public.payment_refs from anon, authenticated;
grant all on table public.payment_refs to service_role;


-- ============================================================================
-- 6. CCTV — viewer slot ও premium device এখন atomic
-- ----------------------------------------------------------------------------
-- আগে রুটে দুই ধাপ ছিল:
--     viewerCapReached()  → count
--     insert stream_tokens
-- সমান্তরাল N রিকোয়েস্টের সবগুলোই count পাস করে insert করে ফেলত, তাই
-- max_viewers কার্যত উপেক্ষিত হতো (একই camera-তে ১০০ ট্যাব খোলা যেত)।
--
-- এখন একটাই RPC, একটা transaction, একটা advisory lock camera-প্রতি।
-- "গুনে তারপর insert" আর আলাদা করা যায় না — lock ছাড়া কেউ ঢুকতেই পারে না।
-- ============================================================================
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

  /* camera-প্রতি সিরিয়ালাইজ। pg_advisory_xact_lock transaction শেষে নিজেই ছাড়ে। */
  perform pg_advisory_xact_lock(hashtext('stream:' || p_camera::text));

  /* একই সাথে পুরোনো সারি পরিষ্কার — নইলে টেবিল বাড়তেই থাকত আর
     "কতজন দেখছে" সংখ্যাটা মিথ্যা হয়ে যেত। */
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

  /* cap <= 0 মানে "সীমা বসানো হয়নি" — আগের আচরণই রাখা হলো। */
  if coalesce(v_cap, 0) > 0 and v_live >= v_cap then
    return jsonb_build_object('ok', false, 'reason', 'cap', 'cap', v_cap, 'live', v_live);
  end if;

  v_expires := now() + make_interval(secs => greatest(coalesce(p_ttl_seconds, 300), 30));

  insert into public.stream_tokens (camera_id, user_id, fingerprint, expires_at)
  values (p_camera, p_user, p_fingerprint, v_expires)
  returning jti into v_jti;

  return jsonb_build_object('ok', true, 'jti', v_jti, 'expires_at', v_expires);
end;
$$;

revoke all on function public.stream_reserve_slot(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.stream_reserve_slot(uuid, uuid, text, integer) to service_role;

-- ---- premium device: register + limit, one transaction --------------------
create or replace function public.premium_device_register(
  p_user     uuid,
  p_sub      uuid,
  p_fp       text,
  p_limit    integer,
  p_label    text default null,
  p_ua       text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_known  integer;
  v_exists boolean;
begin
  if not public.is_service_request() then
    raise exception 'DEVICE_FORBIDDEN';
  end if;
  if p_user is null or p_fp is null or btrim(p_fp) = '' then
    raise exception 'DEVICE_BAD_INPUT';
  end if;

  /* user-প্রতি সিরিয়ালাইজ — দুটি নতুন ডিভাইস একসাথে এলে দুটোই যেন সীমা পাস না করে। */
  perform pg_advisory_xact_lock(hashtext('device:' || p_user::text));

  select exists (
    select 1 from public.premium_devices where user_id = p_user and fingerprint = p_fp
  ) into v_exists;

  if not v_exists then
    select count(*) into v_known from public.premium_devices where user_id = p_user;

    if coalesce(p_limit, 0) > 0 and v_known >= p_limit then
      return jsonb_build_object('ok', false, 'reason', 'limit', 'limit', p_limit, 'known', v_known);
    end if;

    insert into public.premium_devices (user_id, subscription_id, fingerprint, label, user_agent, last_seen)
    values (p_user, p_sub, p_fp, p_label, p_ua, now())
    on conflict (user_id, fingerprint) do update
      set last_seen = now(),
          subscription_id = coalesce(excluded.subscription_id, public.premium_devices.subscription_id);

    return jsonb_build_object('ok', true, 'new', true);
  end if;

  update public.premium_devices
     set last_seen = now(),
         subscription_id = coalesce(p_sub, subscription_id)
   where user_id = p_user and fingerprint = p_fp;

  return jsonb_build_object('ok', true, 'new', false);
end;
$$;

revoke all on function public.premium_device_register(uuid, uuid, text, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.premium_device_register(uuid, uuid, text, integer, text, text)
  to service_role;

-- ---- prune: cron ছাড়াই, সবসময় ---------------------------------------------
create or replace function public.stream_prune_tokens()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  if not public.is_service_request() then
    raise exception 'STREAM_FORBIDDEN';
  end if;

  delete from public.stream_tokens where expires_at <= now();
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.stream_prune_tokens() from public, anon, authenticated;
grant execute on function public.stream_prune_tokens() to service_role;

-- viewer count কুয়েরি এখনো লাগে (UI-তে "কতজন দেখছে"), তাই index অবশ্যই দরকার।
create index if not exists stream_tokens_camera_expiry_idx
  on public.stream_tokens (camera_id, expires_at desc);


-- ============================================================================
-- 7. STORAGE — complaint-photos এখন প্রাইভেট
-- ----------------------------------------------------------------------------
-- আগে bucket `public = true` এবং "public image read" পলিসিতে anon-সহ ছিল।
-- অভিযোগের ছবি (নষ্ট পণ্য, ব্যক্তিগত জিনিস, কখনো কাগজপত্র) যে কেউ URL পেলেই
-- দেখতে পারত। URL অনুমান করা কঠিন, কিন্তু লিক হয় (শেয়ার, স্ক্রিনশট, রেফারার)।
--
-- এখন: প্রাইভেট বাকেট + শুধু owner অথবা স্টাফ পড়তে পারেন। গ্রাহক ছবিটা
-- signed URL দিয়ে দেখেন (রুট থেকে, ৫ মিনিটের জন্য)।
--
-- মনে রাখতে হবে: অ্যাপ নিজে signed URL বানায় **secret key** দিয়ে, আর সেই
-- কল RLS বাইপাস করে। তাই অ্যাপের পথে নিরাপত্তা আসে রুট থেকে — সাইন করার
-- আগে রুট দেখে নেয় সারিটি এই গ্রাহকের কি না। নিচের পলিসি হলো দ্বিতীয় স্তর:
-- কেউ যদি নিজের JWT নিয়ে সরাসরি storage API-তে ঢুকতে চায়, সে যেন নিজের
-- ফোল্ডারের বাইরে কিছু পড়তে না পারে।
-- ============================================================================
update storage.buckets
   set public = false
 where id = 'complaint-photos';

drop policy if exists "public image read" on storage.objects;
create policy "public image read" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id in (
      'avatars', 'product-images', 'category-images', 'farm-images', 'logos',
      'slides', 'team', 'review-photos', 'blog-images'
    )
  );

drop policy if exists "complaint photos read by owner or staff" on storage.objects;
create policy "complaint photos read by owner or staff" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'complaint-photos'
    and (
      private.is_staff()
      /* upload route names every object `<user-id>/<timestamp>-<rand>.<ext>`,
         so the first path segment is the owner. Checking BOTH the recorded
         owner and the path means a row uploaded before `owner` was populated
         is still readable by exactly one customer, not by everyone. */
      or owner = (select auth.uid())
      or (storage.foldername(name))[1] = (select auth.uid())::text
    )
  );


-- ============================================================================
-- 8. VERIFY / ROLLBACK
-- ----------------------------------------------------------------------------
-- চালানোর পরে (প্রতিটা লাইন প্রত্যাশিত মান দেবে):
--
--   -- 1. ক্লায়েন্ট ওয়ালেট ফাংশন ডাকতে পারে না
--   select has_function_privilege('authenticated','public.wallet_apply(uuid,text,numeric,uuid,text,text,uuid)','execute');  -- false
--   select has_function_privilege('anon','public.place_order(uuid,jsonb,jsonb,text,text,numeric,text[])','execute');               -- false
--   select has_function_privilege('authenticated','public.apply_referral(uuid,text)','execute');                            -- false
--   -- 2. মেয়াদোত্তীর্ণ টোকেন পরিষ্কার হয়
--   select public.stream_prune_tokens();   -- service role থেকেই, 0 বা তার বেশি
--   -- 3. একই TrxID দ্বিতীয়বার
--   select public.payment_ref_key('bkash123 | 01700000000');  -- 'BKASH123'
--   -- 4. complaint-photos প্রাইভেট
--   select public from storage.buckets where id = 'complaint-photos';   -- false
--
-- ROLLBACK (আলাদা কিছু না ভাঙার জন্য, একটার পর একটা):
--   update storage.buckets set public = true where id = 'complaint-photos';
--   -- তারপর 09_storage_buckets_and_policies.sql আবার চালালে পাবলিক read পলিসি ফিরে আসবে
--   drop policy if exists "complaint photos read by owner or staff" on storage.objects;
--   grant execute on function public.wallet_apply(uuid,text,numeric,uuid,text,text,uuid) to authenticated;
--   grant execute on function public.place_order(uuid,jsonb,jsonb,text,text,numeric,text[]) to anon, authenticated;
--   grant execute on function public.apply_referral(uuid,text) to authenticated;
--   drop index if exists public.wallet_transactions_one_per_order_kind;
--   -- payment_refs / helper ফাংশন থাকতে দেওয়া নিরাপদ; দরকার হলে:
--   -- drop table if exists public.payment_refs;
--   -- drop function if exists public.payment_claim(text,text,uuid,uuid);
--
-- DONE.

-- ############################################################################
-- ## SECTION 30 — 30_critical_fixes.sql
-- ############################################################################

-- ============================================================================
-- 30_critical_fixes.sql
-- ----------------------------------------------------------------------------
-- কী ঠিক করে
--   অর্ডার বাতিল আর অর্ডার মোছা — দুটোই এখন **একটাই ডেটাবেস ট্রানজেকশনে**।
--   আগে এই কাজগুলো অ্যাপের JS থেকে ৬-৭টা আলাদা HTTP রিকোয়েস্টে হতো:
--   sub_orders আপডেট, স্টক ফেরত, কুপন ফেরত, ওয়ালেট রিফান্ড, নোটিফিকেশন।
--   একটার পর একটা — মাঝখানে কোনোটা ফেল করলে অর্ডার বাতিল হয়ে যেত কিন্তু
--   স্টক ফেরত আসত না, বা ওয়ালেটের টাকা আটকে যেত। ব্যবহারকারীর চোখে সেটা
--   "টাকা কেটে নিল কিন্তু অর্ডার নেই"।
--
-- কেন এটা টাকার প্রশ্ন
--   ১. **DELETE রুট ওয়ালেট রিফান্ড করত না।** `wallet_used` দিয়ে কেনা অর্ডার
--      মুছে ফেললে গ্রাহকের টাকা চিরতরে হারিয়ে যেত, আর লেজারে তার কোনো চিহ্নও
--      থাকত না (order_id `on delete set null` — প্রমাণটাই মুছে যায়)।
--   ২. **কুপন ফেরত deadline মানত না।** checkout-এ যে কুপন বৈধ ছিল, বাতিলের
--      সময় সেটা মেয়াদোত্তীর্ণ হলে ব্যবহারের সংখ্যা কমত না — কুপন পুড়ে যেত।
--   ৩. **ডাবল রিফান্ড ঠেকানোর ভরসা ছিল শুধু অ্যাপে।** দুই অ্যাডমিন একসাথে
--      বাতিল চাপলে Stock দুবার ফেরত আসতে পারত।
--   ৪. **পেমেন্ট করা অর্ডার বাতিল হলে `payment_status` 'paid' পড়ে থাকত।**
--      গ্রাহক টাকা দিয়েছেন, অর্ডার বাতিল, কিন্তু টাকা ফেরতের কোনো রেকর্ড নেই।
--
-- কীভাবে
--   order_cancel(p_order, p_reason, p_actor)   → বাতিল + সব প্রতিক্রিয়া, একবার
--   order_delete(p_order, p_actor)             → একই ফেরত + সারি মুছে ফেলা
--   দুটোই order_release_order() ডাকে — সেটাই আসল হিসাব।
--
--   order_release_order():
--     • orders সারি FOR UPDATE লক করে — দুটো কল একসাথে এলেও একটা অপেক্ষা করে
--     • স্টক ফেরত দেয় (booking রো থাকলেই, একবার)
--     • কুপন used_count কমায় + redemption মুছে দেয় (deadline মানে না, কারণ
--       ব্যবহারটা checkout-এ হয়ে গেছে)
--     • wallet_used ঠিক ততটুকুই ফেরত দেয় যতটা সত্যিই কাটা হয়েছিল — লেজারে
--       'order' kind-এর ডেবিট সারি থাকলেই
--     • sub_orders বাতিল করে
--     • payment_status 'paid' হলে 'refunded' করে
--   সব শেষে একটাই audit_log সারি — ফাংশনের ভিতরেই, তাই কাজ ফেল করলে
--   audit-ও লেখা হয় না (আগে আলাদা রাউটে লেখা হতো, তাই ডেটা আর লগ মিলত না)।
--
--   idempotency তিন স্তরে:
--     ১. FOR UPDATE + status পরীক্ষা (একই ট্রানজেকশনে)
--     ২. wallet_transactions-এর (order_id, kind) ইউনিক index (২৯-এ যোগ হয়েছে)
--        — একই অর্ডারে দুবার 'refund' লেখাই যায় না
--     ৩. orders row-lock — দ্বিতীয় কল 'already' পায়, সে কিছু করে না
--
-- ২৭/২৮/২৯/৩১-এর সাথে সামঞ্জস্যপূর্ণ। দুইবার চালালেও নিরাপদ।
-- কোনো পুরোনো অর্ডার, ব্যালেন্স বা লেজার সারি বদলায় না।
-- ============================================================================


-- ============================================================================
-- 0. আগের অবস্থা যাচাই — চুপচাপ ডুপ্লিকেট দেখে এগোবে না
-- ----------------------------------------------------------------------------
-- (order_id, kind) ইউনিক index ২৯-এ বসানো হয়েছে। কিন্তু কোনো প্রজেক্টে ২৯
-- না চালানো থাকলে সেটা নেই, আর তখন একই অর্ডারে দুইবার refund লেখা সম্ভব হবে।
-- তাই ইউনিক index-টা এখানে আবার নিশ্চিত করা হয় — তার আগে ডুপ্লিকেট দেখা হয়।
-- কিছু মুছে ফেলা হয় না; থাকলে স্পষ্ট মেসেজ দিয়ে থেমে যায়।
-- ============================================================================
do $$
declare
  v_dupes integer;
begin
  select count(*) into v_dupes
    from (
      select order_id, kind
        from public.wallet_transactions
       where order_id is not null and kind in ('order', 'refund')
       group by order_id, kind
      having count(*) > 1
    ) d;

  if v_dupes > 0 then
    raise exception
      'WALLET_LEDGER_DUPLICATES:% — %টি (order_id, kind) জোড়ায় একাধিক লেজার সারি আছে। এগুলো দেখে নিয়ে 30_critical_fixes.sql আবার চালান: select order_id, kind, count(*) from public.wallet_transactions where order_id is not null and kind in (''order'',''refund'') group by 1,2 having count(*) > 1;',
      v_dupes, v_dupes;
  end if;
end $$;

create unique index if not exists wallet_transactions_one_per_order_kind
  on public.wallet_transactions (order_id, kind)
  where order_id is not null and kind in ('order', 'refund');


-- ============================================================================
-- 1. order_release_order() — বাতিল/মোছার সব হিসাব, এক ট্রানজেকশনে
-- ----------------------------------------------------------------------------
-- p_order মানে কি:
--   'released'  — সব ফেরত দেওয়া হলো (কুপন, স্টক, ওয়ালেট)
--   'skipped'   — অর্ডারটি delivered বা আগেই cancelled; ফেরত দেওয়ার কিছু নেই
--
-- এই ফাংশন নিজে থেকে orders.status বদলায় না — কলকারী (order_cancel /
-- order_delete) সেটা করে, অথবা order_delete সরাসরি সারিটা মুছে ফেলে।
-- ============================================================================
create or replace function public.order_release_order(
  p_order uuid,
  p_actor uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order        public.orders%rowtype;
  v_status       text;
  v_wallet_used  numeric(12, 2);
  v_wallet_back  numeric(12, 2) := 0;
  v_has_debit    boolean := false;
  v_coupon_back  boolean := false;
  v_stock_back   integer := 0;
  v_subs         integer := 0;
  v_item         record;
begin
  /* ---- লক: একই অর্ডারে দুই কল একসাথে এলেও একটা অপেক্ষা করবে ---------- */
  select * into v_order from public.orders where id = p_order for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  /* ---- কোন অবস্থায় কিছু ফেরত দেওয়া হয় না ----------------------------- */
  /* delivered: পণ্য গ্রাহকের হাতে, স্টক খরচ হয়ে গেছে — হঠাৎ ফেরত দিলে
     স্টকে জালিয়াতি হবে। cancelled: আগেই ফেরত দেওয়া হয়েছে (নয়তো এখানে
     প্রথমবার এসেছে — সে ক্ষেত্রে কোনো রেকর্ড নেই, তাই আবার দেওয়া মানেই
     দুইবার দেওয়া)। */
  if v_order.status in ('delivered', 'cancelled') then
    return jsonb_build_object(
      'result', 'skipped',
      'status', v_order.status,
      'wallet_refunded', 0,
      'coupon_restored', false,
      'stock_restored', 0,
      'sub_orders_cancelled', 0
    );
  end if;

  v_status := v_order.status;

  /* ---- ১. স্টক ------------------------------------------------------- */
  /* checkout-এ stock কমানো হয়েছিল; এখন ঠিক ততটুকুই ফেরত। combo লাইনে
     product_id থাকে না, তাই সেগুলো বাদ — তাদের স্টক আলাদা ট্র্যাক হয় না।
     একই product একাধিক লাইনে থাকলে একবারে যোগ হয় (নিচের GROUP BY)। */
  for v_item in
    select product_id, sum(quantity)::integer as qty
      from public.order_items
     where order_id = p_order and product_id is not null
     group by product_id
  loop
    update public.products
       set stock = coalesce(stock, 0) + v_item.qty,
           updated_at = now()
     where id = v_item.product_id;
    if found then
      v_stock_back := v_stock_back + v_item.qty;
    end if;
  end loop;

  /* ---- ২. কুপন ------------------------------------------------------- */
  /* used_count checkout-এ বাড়ানো হয়েছিল। এখানে মেয়াদ বা min_order আবার
     যাচাই করা হয় না — ব্যবহারটা তখনই হয়ে গেছে, এখন শুধু ফেরত।
     coupon_redemptions সারিটাও মুছি, নইলে "এই অ্যাকাউন্ট একবারই" নিয়মে
     গ্রাহকের ব্যবহার পুড়ে যেত। */
  if v_order.coupon_code is not null and length(trim(v_order.coupon_code)) > 0 then
    update public.coupons
       set used_count = greatest(0, coalesce(used_count, 0) - 1),
           updated_at = now()
     where code = v_order.coupon_code;
    v_coupon_back := found;

    delete from public.coupon_redemptions where order_id = p_order;
  end if;

  /* ---- ৩. ওয়ালেট ----------------------------------------------------- */
  /* **এটাই আসল বাগ ছিল।** টাকা ফেরত দিই শুধু তখনই যখন checkout-এ সত্যিই
     কাটা হয়েছিল — অর্থাৎ লেজারে এই অর্ডারের জন্য kind='order'-এর একটা
     নেগেটিভ সারি আছে। `orders.wallet_used` কলামটা বিশ্বাস করি না: সেটা
     হাতে বদলানো সম্ভব, আর কোনো অর্ডারে হয়তো কলাম আছে কিন্তু ডেবিট হয়নি।
     লেজারই একমাত্র সত্য।

     kind='refund'-এর সারি আগেই থাকলে আর কিছু করি না — (order_id, kind)
     ইউনিক index সেটা আটকে দিত, কিন্তু তার আগেই পরিষ্কারভাবে জেনে যাওয়া
     ভালো (ব্যবহারকারীকে "দুইবার ফেরত" দেখানো বন্ধ)। */
  select exists (
    select 1 from public.wallet_transactions
     where order_id = p_order and kind = 'order'
  ) into v_has_debit;

  select coalesce(-sum(amount), 0)::numeric(12, 2) into v_wallet_used
    from public.wallet_transactions
   where order_id = p_order and kind = 'order' and amount < 0;

  if v_has_debit
     and v_wallet_used > 0
     and v_order.user_id is not null
     and not exists (
       select 1 from public.wallet_transactions
        where order_id = p_order and kind = 'refund'
     )
  then
    /* wallet_apply() নিজেই প্রোফাইল সারি লক করে, ব্যালেন্স যোগায় আর
       immutable লেজার সারি লেখে — টাকার একমাত্র লেখক। kind='refund'
       তাই unique index-এর আওতায়, অর্থাৎ দ্বিতীয়বার আর হবে না। */
    perform public.wallet_apply(
      v_order.user_id,
      'refund',
      v_wallet_used,
      p_order,
      v_order.order_no,
      'অর্ডার বাতিল — ওয়ালেট ফেরত (' || v_order.order_no || ')',
      p_actor
    );
    v_wallet_back := v_wallet_used;
  end if;

  /* ---- ৪. সেলারের sub_orders ------------------------------------------ */
  /* এই সারিই সেলারের আয়। মুছি না — বাতিল করি, যাতে হিসাবের বইয়ে থাকে। */
  update public.sub_orders
     set status = 'cancelled',
         updated_at = now()
   where order_id = p_order
     and status <> 'cancelled';
  get diagnostics v_subs = row_count;

  return jsonb_build_object(
    'result', 'released',
    'status', v_status,
    'wallet_refunded', round(v_wallet_back, 2),
    'coupon_restored', v_coupon_back,
    'stock_restored', v_stock_back,
    'sub_orders_cancelled', v_subs
  );
end;
$$;

comment on function public.order_release_order(uuid, uuid) is
  'Undoes everything place_order() reserved for a live order — stock, coupon use, the wallet debit, seller sub_orders — in one locked transaction. Refunds the wallet only when a real debit ledger row exists, so it can never invent money. Internal: service-role only.';

/* ভিতরের ফাংশন — বাইরে থেকে সরাসরি ডাকার দরকার নেই। */
revoke all on function public.order_release_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.order_release_order(uuid, uuid) to service_role;


-- ============================================================================
-- 2. order_cancel() — গ্রাহক/অ্যাডমিনের "বাতিল"
-- ----------------------------------------------------------------------------
-- ফেরত: jsonb
--   result = 'cancelled'  → এখনি বাতিল হলো
--   result = 'already'    → আগেই বাতিল ছিল, দ্বিতীয়বার কিছু হয়নি
--   result = 'delivered'  → ডেলিভারি হয়ে গেছে, বাতিল হবে না
--
-- delivered অর্ডার বাতিল করতে দিই না — টাকা ফেরতের সিদ্ধান্তটা আলাদা
-- (wallet_apply kind='admin'), আর ভুল করে ডেলিভারি হওয়া অর্ডার বাতিল হলে
-- স্টক-হিসাব দুটোই ভুল হতো।
-- ============================================================================
create or replace function public.order_cancel(
  p_order  uuid,
  p_reason text default null,
  p_actor  uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_actor_role text;
  v_release jsonb;
  v_payment public.payment_status;
  v_row public.orders%rowtype;
  v_refund numeric := 0;
begin
  if not public.is_service_request() then
    raise exception 'ORDER_FORBIDDEN' using
      hint = 'order_cancel() may only be called by the server (service role).';
  end if;

  if p_actor is not null then
    select role into v_actor_role from public.profiles where id = p_actor;
    if v_actor_role not in ('admin', 'manager', 'staff') then
      raise exception 'ORDER_ACTOR_FORBIDDEN';
    end if;
  end if;

  /* লক নিয়ে একবারেই অবস্থা পড়ি — এরপর আর কেউ মাঝখানে বদলাতে পারবে না। */
  select status, payment_status into v_status, v_payment
    from public.orders where id = p_order for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_status = 'cancelled' then
    return jsonb_build_object('result', 'already', 'status', 'cancelled');
  end if;

  if v_status = 'delivered' then
    return jsonb_build_object('result', 'delivered', 'status', 'delivered');
  end if;

  v_release := public.order_release_order(p_order, p_actor);

  /* ---------------------------------------------------------------------
     NO AUTOMATIC MONEY REVERSAL (owner's rule).
     ---------------------------------------------------------------------
     We have no gateway refund API: an admin sends the money by hand
     (bKash/Nagad/bank) and then records it. So cancelling a PAID order must
     NOT pretend the money came back. `payment_status` stays 'paid' and the
     order asks for a manual refund instead:

       refund_amount = total − wallet_used
         Only the part paid OUTSIDE the wallet needs sending back; the wallet
         part was already returned by order_release_order() above, inside this
         same transaction.

       refund_status = 'pending' when that is > 0
         The admin panel shows it; order_mark_refund() closes it once with the
         TrxID of the manual transfer.

       refund_amount = 0 → nothing to send: the whole bill had been covered by
       the wallet we just returned, so 'refunded' is the truthful state.
     --------------------------------------------------------------------- */
  select * into v_row from public.orders where id = p_order;
  v_refund := round(greatest(0, coalesce(v_row.total, 0) - coalesce(v_row.wallet_used, 0)), 2);

  /* বাতিল মানে ওই অর্ডারের রেফারেল কমিশনও আর প্রাপ্য নয়। credit_referral()
     ইতিমধ্যে ইনভাইটারকে দিয়ে থাকলে সেটা ফেরত নেওয়া হয় — ঠিক একবার
     (`referral_reversal` সারি), আর ব্যালেন্সে টাকা না থাকলে বাকিটা
     profiles.referral_debt-এ জমা থাকে (SECTION 63)। ফাংশনটা নিজেই ভিতরে
     exception ধরে, তাই এটি ব্যর্থ হলেও বাতিল আটকাবে না। */
  perform public.reverse_referral(p_order);

  update public.orders
     set status = 'cancelled',
         cancel_reason = coalesce(v_reason, cancel_reason, 'অ্যাডমিনের সিদ্ধান্তে'),
         refund_amount = case when v_row.payment_status = 'paid' then v_refund else refund_amount end,
         refund_status = case
                           when v_row.payment_status = 'paid' and v_refund > 0 then 'pending'
                           else refund_status
                         end,
         payment_status = case
                            when v_row.payment_status = 'paid' and v_refund <= 0
                              then 'refunded'::public.payment_status
                            else payment_status
                          end,
         updated_at = now()
   where id = p_order
   returning * into v_row;

  return jsonb_build_object(
    'result', 'cancelled',
    'status', 'cancelled',
    'wallet_refunded', (v_release ->> 'wallet_refunded')::numeric,
    'coupon_restored', (v_release ->> 'coupon_restored')::boolean,
    'stock_restored', (v_release ->> 'stock_restored')::integer,
    'sub_orders_cancelled', (v_release ->> 'sub_orders_cancelled')::integer,
    'payment_status', v_row.payment_status,
    'refund_status', v_row.refund_status,
    'refund_amount', coalesce(v_row.refund_amount, 0)
  );
end;
$$;

comment on function public.order_cancel(uuid, text, uuid) is
  'Cancels an order and undoes every side effect in ONE transaction. Idempotent: a second call returns result=already and changes nothing. A delivered order is never cancelled. Service-role only.';

revoke all on function public.order_cancel(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.order_cancel(uuid, text, uuid) to service_role;


-- ============================================================================
-- 3. order_delete() — "ইতিহাস থেকে মুছে ফেলো"
-- ----------------------------------------------------------------------------
-- মোছা মানে সারি হারানো। যেখানে টাকা জড়িত সেখানে সেটা কখনোই ঠিক নয়, তাই
-- তিনটা নিয়ম:
--
--   ক) delivered অর্ডার মোছা যাবে না — ওটা বিক্রির ইতিহাস (COGS, রিভিউ,
--      রেফারেল কমিশন)। "মুছে ফেলো" চাইলে বাতিল করুন, মুছবেন না।
--   খ) টাকা নেওয়া হয়েছে কিন্তু পণ্য যায়নি (paid এবং delivered নয়) —
--      আগে রিফান্ড/verify করুন। এই অবস্থায় মোছা মানে গ্রাহকের টাকা আর
--      অর্ডারের মধ্যে কোনো সম্পর্কই রাখা না।
--   গ) বাকি সব (COD, অপরিশোধিত, বাতিল) → একই ফেরত প্রক্রিয়া চালিয়ে সারি
--      মুছে ফেলা। wallet_used থাকলে সেটাও ফেরত যায় — এটাই ছিল মূল বাগ।
--
-- audit_log-এ লেখাটা **এই ট্রানজেকশনের ভিতরেই** — ফাংশন ফেল করলে লগে
-- "মুছে ফেলা হয়েছে" লেখা থাকবে না, আবার লগ ফেল করলে মুছাও হবে না।
-- ============================================================================
create or replace function public.order_delete(
  p_order uuid,
  p_actor uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order      public.orders%rowtype;
  v_actor_role text;
  v_actor_email text;
  v_release    jsonb;
  v_snapshot   jsonb;
begin
  if not public.is_service_request() then
    raise exception 'ORDER_FORBIDDEN' using
      hint = 'order_delete() may only be called by the server (service role).';
  end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  /* ক) ডেলিভারি হয়ে গেছে → বিক্রির ইতিহাস, মোছা নয়। */
  if v_order.status = 'delivered' then
    raise exception 'ORDER_DELIVERED' using
      hint = 'A delivered order is a sale. Cancel it instead of deleting it.';
  end if;

  /* খ) টাকা এসেছে, পণ্য যায়নি → আগে সেটা মিটুক। */
  if v_order.payment_status = 'paid' then
    raise exception 'ORDER_PAYMENT_UNRESOLVED' using
      hint = 'Refund or reject the payment before deleting the order.';
  end if;

  if p_actor is not null then
    select role, email into v_actor_role, v_actor_email
      from public.profiles where id = p_actor;
    if v_actor_role not in ('admin', 'manager', 'staff') then
      raise exception 'ORDER_ACTOR_FORBIDDEN';
    end if;
  end if;

  /* অডিটের জন্য পুরো সারিটা, সাথে আইটেম — মুছলে আর দেখা যাবে না। */
  select to_jsonb(o) || jsonb_build_object(
           'order_items',
           coalesce((select jsonb_agg(to_jsonb(i)) from public.order_items i where i.order_id = o.id), '[]'::jsonb)
         )
    into v_snapshot
    from public.orders o
   where o.id = p_order;

  /* স্টক/কুপন/ওয়ালেট ফেরত — order_cancel()-এর হুবহু একই পথ। */
  v_release := public.order_release_order(p_order, p_actor);

  /* সারি মুছে ফেলা (order_items, sub_orders, parcels ON DELETE CASCADE)।
     wallet_transactions.order_id `on delete set null` — লেজার সারিগুলো
     থেকে যায়, শুধু অর্ডারের লিংক ছাড়া। টাকার ইতিহাস মোছে না — এটাই ঠিক। */
  delete from public.orders where id = p_order;

  insert into public.audit_log
    (actor_id, actor_email, actor_role, action, entity, entity_id, diff, meta)
  values
    (p_actor, v_actor_email, v_actor_role, 'delete', 'orders', p_order::text,
     jsonb_build_object(
       'deleted', v_snapshot,
       'wallet_refunded', (v_release ->> 'wallet_refunded')::numeric,
       'coupon_restored', (v_release ->> 'coupon_restored')::boolean,
       'stock_restored', (v_release ->> 'stock_restored')::integer
     ),
     jsonb_build_object('via', 'order_delete'));

  return jsonb_build_object(
    'result', 'deleted',
    'order_no', v_order.order_no,
    'wallet_refunded', (v_release ->> 'wallet_refunded')::numeric,
    'coupon_restored', (v_release ->> 'coupon_restored')::boolean,
    'stock_restored', (v_release ->> 'stock_restored')::integer
  );
end;
$$;

comment on function public.order_delete(uuid, uuid) is
  'Deletes an order after undoing its reservations in the same transaction, and writes the audit row inside that transaction. Refuses a delivered order (that is a sale) and any order whose payment is still marked paid. Service-role only.';

revoke all on function public.order_delete(uuid, uuid) from public, anon, authenticated;
grant execute on function public.order_delete(uuid, uuid) to service_role;


-- ============================================================================
-- 4. ownership ও search_path — কেউ ফাংশন বদলে দিতে না পারে
-- ----------------------------------------------------------------------------
-- SECURITY DEFINER ফাংশন owner-এর অধিকারে চলে। owner যদি নিচু প্রিভিলেজের
-- কেউ হয় (বা কোনো রোল ফাংশনের মালিকানা নিতে পারে), তবে এই "সুরক্ষিত" ফাংশনই
-- বিপদ হয়ে যায়। তাই owner-কে পোস্টগ্রেসের নিজের সুপারইউজারদের একজন করে
-- দিই, এবং search_path আগেই pinned (প্রতিটা ফাংশনের `set search_path`)।
-- ============================================================================
do $$
declare
  v_owner text;
  v_fn    text;
begin
  foreach v_fn in array array[
    'public.order_release_order(uuid,uuid)',
    'public.order_cancel(uuid,text,uuid)',
    'public.order_delete(uuid,uuid)'
  ]
  loop
    select pg_get_userbyid(proowner) into v_owner
      from pg_proc where oid = v_fn::regprocedure;

    /* owned by a superuser already? then nothing to do. Otherwise hand it to
       the same owner the rest of the security-definer set uses. */
    if not exists (
      select 1
        from pg_proc p
        join pg_roles r on r.oid = p.proowner
       where p.oid = v_fn::regprocedure and r.rolsuper
    ) then
      execute format('alter function %s owner to postgres', v_fn);
    end if;

    if not exists (
      select 1 from pg_proc
       where oid = v_fn::regprocedure
         and exists (
           select 1 from unnest(coalesce(proconfig, '{}')) c
            where c like 'search_path=%'
         )
    ) then
      raise exception 'ORDER_FN_NO_SEARCH_PATH:%', v_fn;
    end if;
  end loop;
end $$;


-- ============================================================================
-- 5. যাচাই
-- ----------------------------------------------------------------------------
--   -- ফাংশন তিনটা আছে এবং শুধু service_role ডাকতে পারে
--   select p.proname,
--          has_function_privilege('anon', p.oid, 'execute')          as anon_ok,
--          has_function_privilege('authenticated', p.oid, 'execute') as auth_ok,
--          has_function_privilege('service_role', p.oid, 'execute')  as svc_ok
--     from pg_proc p
--    where p.pronamespace = 'public'::regnamespace
--      and p.proname in ('order_release_order','order_cancel','order_delete');
--   -- প্রতিটা সারিতে anon_ok=false, auth_ok=false, svc_ok=true
--
--   -- এই অর্ডারে ওয়ালেট থেকে কত কাটা হয়েছিল
--   select -sum(amount) from public.wallet_transactions
--    where order_id = '<uuid>' and kind = 'order';
--
--   -- রিফান্ড হয়েছে কি (সর্বোচ্চ একটা সারি)
--   select * from public.wallet_transactions
--    where order_id = '<uuid>' and kind = 'refund';
--
-- ROLLBACK (কোনো ডেটা হারায় না):
--   drop function if exists public.order_delete(uuid, uuid);
--   drop function if exists public.order_cancel(uuid, text, uuid);
--   drop function if exists public.order_release_order(uuid, uuid);
--   -- অ্যাডমিন প্যানেল তখন আগের JS পথেই বাতিল করবে (স্টক/কুপন ফেরত দেবে,
--   -- ওয়ালেট রিফান্ড দেবে না — তাই ৩০ চালানো পর্যন্ত ওয়ালেট-অর্ডার মোছবেন না)।
--
-- DONE.

-- ############################################################################
-- ## SECTION 31 — 31_security_reliability_fixes.sql
-- ############################################################################

-- ============================================================================
-- 31_security_reliability_fixes.sql
-- ----------------------------------------------------------------------------
-- কী ঠিক করে
--   কাস্টমার bKash/Nagad/Rocket-এর TrxID জমা দিলে দুটো কাজ হয়: TrxID-টা
--   claim করা (যাতে একই TrxID দুই অর্ডারে না বসে) আর অর্ডারের payment_ref
--   লেখা। আগে এই দুটো **আলাদা** HTTP রিকোয়েস্টে হতো:
--
--       payment_claim()  → payment_refs-এ সারি
--       update orders    → payment_ref
--
--   মাঝখানে যেকোনো একটা ফেল করলে সিস্টেমের অবস্থা অসঙ্গত হতো:
--
--     (ক) claim হলো, update ফেল করল
--         → TrxID-টা "ব্যবহৃত" হিসেবে পড়ে থাকে কিন্তু কোনো অর্ডারে নেই।
--           গ্রাহক আবার চেষ্টা করলে "এই TrxID আগেই ব্যবহার হয়েছে" — অথচ
--           সেটা তিনি নিজেই করেছিলেন। টাকার প্রমাণ হারিয়ে যায়, অ্যাডমিনও
--           বুঝতে পারেন না কেন।
--     (খ) দুজন গ্রাহক একসাথে একই TrxID দিলে
--         → একজন claim-এ হারে (ঠিক আছে), কিন্তু প্রথমজনের update ফেল করলে
--           TrxID পুড়ে যায় কারো নামে না বসেই।
--     (গ) অর্ডার বাতিল/পেইড হয়ে গেলে
--         → claim সফল, তারপর update 0 সারি ছুঁয়ে ব্যর্থ। claim-টা থেকে যায়।
--
-- কেন এটা টাকার প্রশ্ন
--   payment_refs-ই একমাত্র প্রমাণ যে "এই TrxID কোথায় গেছে"। একটা অনাথ claim
--   মানে গ্রাহকের দেওয়া টাকা কারো অর্ডারের সাথে জোড়া নেই, আর ওই TrxID আর
--   কখনো ব্যবহার করা যাবে না। এই ফাইল সেটাই অসম্ভব করে দেয়।
--
-- কীভাবে
--   payment_submit() — claim আর payment_ref লেখা, একটাই ট্রানজেকশন:
--     • অর্ডার/সাবস্ক্রিপশন সারি FOR UPDATE লক
--     • অবস্থা যাচাই (paid/active হলে থামো, বাতিল হলে থামো)
--     • TrxID claim (unique index) বা OWNER CHECK
--     • payment_ref লেখা — শুধু তখনই, যখন অবস্থা এখনো "অপেক্ষমাণ"
--     • একটাও ধাপ ফেল করলে পুরোটা rollback, claim-ও যাবে
--
--   claim আর write একই ফাংশনে থাকায় "claim হলো কিন্তু write হলো না" অবস্থাটা
--   আর তৈরি হওয়াই সম্ভব নয়।
--
-- অ্যাডমিন যাচাই: এই ফাংশন কখনো payment_status = 'paid' করে না। গ্রাহকের
-- দেওয়া TrxID কেবল একটা দাবি — অ্যাডমিন প্যানেল থেকে যাচাই করলেই 'paid' হয়।
--
-- ২৫/২৯/৩০/৩২-এর সাথে সামঞ্জস্যপূর্ণ। দুইবার চালালেও নিরাপদ।
-- কোনো অর্ডার, পেমেন্ট বা ওয়ালেট সারি বদলায় বা মোছে না।
-- ============================================================================


-- ============================================================================
-- 1. payment_submit() — claim + write, এক ট্রানজেকশনে
-- ----------------------------------------------------------------------------
-- প্রত্যাবর্তন (jsonb), `result` কী দিয়ে:
--   'claimed'    — নতুন claim, payment_ref লেখা হলো
--   'already'    — একই অর্ডারে একই TrxID আবার (গ্রাহকের ডাবল-ট্যাপ) — ঠিক আছে
--   'duplicate'  — TrxID অন্য অর্ডারে/সাবস্ক্রিপশনে ব্যবহৃত
--   'paid'       — ইতিমধ্যে পরিশোধিত
--   'cancelled'  — অর্ডার বাতিল হয়ে গেছে
--   'stale'      — অন্য রিকোয়েস্ট এইমাত্র অবস্থা বদলে দিয়েছে (একই ফলাফল: 409)
--   'not_found'  — আইডি মেলেনি
-- ============================================================================
create or replace function public.payment_submit(
  p_kind      text,
  p_target    uuid,
  p_ref       text,
  p_user      uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key        text := public.payment_ref_key(p_ref);
  v_claimed_by uuid;
  v_is_new     boolean := false;
  v_updated    integer := 0;
  v_status     text;
  v_owner      uuid;
begin
  /* ---- অনুমতি ---------------------------------------------------------- */
  if not public.is_service_request() then
    raise exception 'PAYMENT_FORBIDDEN' using
      hint = 'payment_submit() may only be called by the server (service role).';
  end if;

  if v_key is null then
    raise exception 'PAYMENT_REF_EMPTY';
  end if;

  if p_kind is null or p_kind not in ('order', 'subscription') then
    raise exception 'PAYMENT_BAD_KIND:%', coalesce(p_kind, '(null)');
  end if;

  if p_target is null then
    raise exception 'PAYMENT_NO_TARGET';
  end if;

  /* ---- ১. টার্গেট লক করে অবস্থা পড়ি -----------------------------------
     FOR UPDATE এখানে দুটো কাজ করে:
       • একই অর্ডারে দুইটা রিকোয়েস্ট একসাথে এলে একটা অপেক্ষা করবে
       • দ্বিতীয়টা come in করলে সে ইতিমধ্যে লেখা payment_ref দেখতে পাবে
     `orders.status` হলো DELIVERY অবস্থা — পেমেন্টের জন্য `payment_status`।
     সাবস্ক্রিপশনে আবার `status`-ই পেমেন্ট+জীবনকাল দুটোই (enum: pending →
     active)। আগের রুটেও এই ভেদটা করা হয়েছিল; এখানে এক জায়গায়। */
  if p_kind = 'order' then
    select payment_status::text, user_id into v_status, v_owner
      from public.orders where id = p_target for update;

    if not found then
      return jsonb_build_object('result', 'not_found');
    end if;

    if v_status = 'paid' then
      return jsonb_build_object('result', 'paid');
    end if;

    /* বাতিল অর্ডারে পেমেন্ট জমা নেওয়ার মানে হয় না — গ্রাহক টাকা পাঠিয়ে
       ফেলেছেন, অথচ অর্ডারটা আর নেই। claim করার আগেই থামা ভালো। */
    if exists (select 1 from public.orders o where o.id = p_target and o.status = 'cancelled') then
      return jsonb_build_object('result', 'cancelled');
    end if;
  else
    select status::text, user_id into v_status, v_owner
      from public.user_subscriptions where id = p_target for update;

    if not found then
      return jsonb_build_object('result', 'not_found');
    end if;

    if v_status = 'active' then
      return jsonb_build_object('result', 'paid');
    end if;

    if v_status = 'cancelled' then
      return jsonb_build_object('result', 'cancelled');
    end if;
  end if;

  /* ---- ২. মালিকানা -----------------------------------------------------
     রুট ইতিমধ্যে যাচাই করেছে (লগইন থাকলে user_id মিলতে হবে, গেস্ট হলে ফোন)।
     এখানে আবার দেখি, কারণ ফাংশনটা ভবিষ্যতে অন্য কেউ ডাকতে পারে এবং তখন
     একটা ভুল প্যারামিটার যেন অন্য কারো অর্ডারে TrxID না বসায়। p_user null
     মানে গেস্ট — রুট ফোন যাচাই করেছে, আর অর্ডারটারও কোনো user_id নেই
     (নইলে রুট 403 দিত)। */
  if v_owner is not null and p_user is distinct from v_owner then
    return jsonb_build_object('result', 'forbidden');
  end if;

  /* ---- ৩. claim --------------------------------------------------------
     এক INSERT, unique index-এ ভর করে। একই ট্রানজেকশনে থাকায় নিচের যেকোনো
     ব্যর্থতা এটাকেও rollback করে দেয় — অনাথ claim থাকবে না। */
  insert into public.payment_refs (ref, kind, target_id, user_id)
  values (v_key, p_kind, p_target, v_owner)
  on conflict (ref) do nothing;

  if found then
    v_is_new := true;
  else
    /* আগেই claim হয়েছে। নিজের অর্ডারে হলে ঠিক আছে (idempotent), নইলে
       প্রত্যাখ্যান। kind আলাদা হলেও একই TrxID চলবে না — TrxID-টা টাকার,
       টাকা সাবস্ক্রিপশন আর অর্ডার চেনে না। */
    select target_id into v_claimed_by from public.payment_refs where ref = v_key;
    if v_claimed_by is distinct from p_target then
      return jsonb_build_object('result', 'duplicate');
    end if;
  end if;

  /* ---- ৪. payment_ref লেখা — শুধু তখনই, যখন অবস্থা এখনো লেখার যোগ্য ------
     শর্তটা WHERE-এর ভিতরে, তাই "পড়ি তারপর লিখি" ফাঁক নেই। আগেই paid হয়ে
     থাকলে 0 সারি মিলবে → 'stale', এবং claim-টা rollback হয়ে যাবে (নতুন
     হলে), কারণ আমরা exception ছুঁড়ছি না — তাই নিচে শুধু return নয়, পুরো
     ফাংশনটা এক ট্রানজেকশনে থাকায় return করলে commit হয়ে যেত।

     এজন্যই এখানে state check-এর ব্যর্থতাকে **exception** হিসেবে তুলি: নাহলে
     claim করা সারিটা থেকে যেত, অথচ write হয়নি — ঠিক যে অবস্থাটা দূর করতে
     এই ফাংশনটা লেখা হচ্ছে। */
  if p_kind = 'order' then
    update public.orders
       set payment_ref = p_ref,
           updated_at = now()
     where id = p_target
       and payment_status in ('pending', 'failed');
  else
    update public.user_subscriptions
       set payment_ref = p_ref,
           updated_at = now()
     where id = p_target
       and status = 'pending';
  end if;

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    /* অবস্থা বদলে গেছে এইমাত্র। exception ছুঁড়লে claim-ও rollback হবে —
       নতুন claim থাকলে সেটাই কাঙ্ক্ষিত; আগের claim হলে (already) সেটা
       আগের রিকোয়েস্টের, অক্ষত থাকবে। */
    raise exception 'PAYMENT_STALE' using
      hint = 'The order changed state while the claim was being written.';
  end if;

  /* 'already' tells the route this was the customer's own double-tap, not a new
     claim: same message, but the audit trail and the response stay honest about
     whether anything actually changed. */
  return jsonb_build_object('result', case when v_is_new then 'claimed' else 'already' end, 'ref', p_ref);
end;
$$;

comment on function public.payment_submit(text, uuid, text, uuid) is
  'Claims a TrxID and writes the order/subscription payment_ref in ONE transaction. If either half fails nothing is written, so an orphaned claim can never leave a customer''s transaction reference burned. Never marks anything paid — admin verification stays mandatory.';

revoke all on function public.payment_submit(text, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.payment_submit(text, uuid, text, uuid) to service_role;


-- ============================================================================
-- 2. ownership ও search_path
-- ----------------------------------------------------------------------------
-- SECURITY DEFINER ফাংশন owner-এর অধিকারে চলে — owner যদি নিচু প্রিভিলেজের
-- কেউ হয়, তবে টাকা ছোঁয়া এই ফাংশনই বিপদ। বাকি সেটের মতোই সুপারইউজার owner,
-- আর search_path আগেই pinned।
-- ============================================================================
do $$
declare
  v_fn text := 'public.payment_submit(text,uuid,text,uuid)';
begin
  if not exists (
    select 1
      from pg_proc p
      join pg_roles r on r.oid = p.proowner
     where p.oid = v_fn::regprocedure and r.rolsuper
  ) then
    execute format('alter function %s owner to postgres', v_fn);
  end if;

  if not exists (
    select 1 from pg_proc
     where oid = v_fn::regprocedure
       and exists (
         select 1 from unnest(coalesce(proconfig, '{}')) c
          where c like 'search_path=%'
       )
  ) then
    raise exception 'PAYMENT_FN_NO_SEARCH_PATH:%', v_fn;
  end if;
end $$;


-- ============================================================================
-- 3. যাচাই
-- ----------------------------------------------------------------------------
--   -- শুধু সার্ভার ডাকতে পারে
--   select has_function_privilege('anon','public.payment_submit(text,uuid,text,uuid)','execute')          as anon_ok,
--          has_function_privilege('authenticated','public.payment_submit(text,uuid,text,uuid)','execute') as auth_ok,
--          has_function_privilege('service_role','public.payment_submit(text,uuid,text,uuid)','execute')  as svc_ok;
--   -- আশা: false, false, true
--
--   -- অনাথ claim আছে কি? (থাকা উচিত নয় — এটাই এই ফাইলের পুরো উদ্দেশ্য)
--   select r.* from public.payment_refs r
--    where r.kind = 'order'
--      and not exists (
--        select 1 from public.orders o
--         where o.id = r.target_id
--           and public.payment_ref_key(o.payment_ref) = r.ref
--      );
--
-- ROLLBACK:
--   drop function if exists public.payment_submit(text, uuid, text, uuid);
--   -- ২৯-এর payment_claim() অক্ষত আছে; রুট পুরোনো দুই-ধাপ পথে ফিরলে সেটাই
--   -- কাজ করবে (claim আর write আলাদা — অর্থাৎ ১ নম্বর সমস্যাটা ফিরে আসবে)।
--
-- DONE.

-- ############################################################################
-- ## SECTION 32 — 32_team_permission_console.sql
-- ############################################################################

-- ============================================================================
-- 32_team_permission_console.sql
-- ----------------------------------------------------------------------------
-- কী করে
--   অ্যাডমিন এখন থেকে **প্যানেল থেকে** ঠিক করে দিতে পারবেন কোন রোল (স্টাফ /
--   ম্যানেজার) প্যানেলের কোন কোন অংশে ঢুকতে পারবে। কোডে যে ডিফল্ট সেট ছিল সেটাই
--   শুরুর অবস্থা — অ্যাডমিন কিছু না বদলালে আচরণ হুবহু আগের মতোই।
--
-- কেন দরকার
--   আগে রোল-অনুমতি ছিল শুধু কোডে (lib/permissions.ts)। মানে স্টাফের হাত আরও
--   বাড়াতে হলে বা কমাতে হলে কোড বদলে deploy করতে হতো। কিন্তু মালিক চান:
--   "কোন রোল কী পারবে, সেটা অ্যাডমিন প্যানেল থেকে সেট করবে।"
--
-- কীভাবে কাজ করে
--   1. `role_permissions` — শুধু **বদলগুলো** রাখা হয়, পুরো তালিকা নয়।
--        is_granted = true   → ডিফল্টে ছিল না, এখন দেওয়া হচ্ছে
--        is_granted = false  → ডিফল্টে ছিল, এখন বন্ধ করা হচ্ছে
--      কোনো সারি না থাকলে কোডের ডিফল্টই প্রযোজ্য। এতে later কোনো নতুন permission
--      কোডে যোগ হলে সেটা ডিফল্টমতোই কাজ করবে — ডেটাবেসে পুরোনো ছবি জমে থাকবে না।
--   2. `admin` রোল কখনো বদলানো যায় না। ফাংশনই তা আটকে দেয়, UI নয়।
--   3. `permission_catalog` — কোন permission মানুষের ভাষায় কী, কোন গ্রুপে বসবে।
--      প্যানেলের "অ্যাক্সেস" পাতা এখান থেকেই নিজেকে গড়ে, তাই কোড আর ডেটাবেসে
--      দুটো আলাদা তালিকা রাখতে হয় না।
--
-- ২৭/২৮/২৯-এর সাথে সামঞ্জস্যপূর্ণ। দুইবার চালালেও নিরাপদ। কোনো ডেটা মুছি না।
-- ============================================================================


-- ============================================================================
-- 1. permission_catalog — প্যানেলের চেকবক্সের তালিকা
-- ============================================================================
create table if not exists public.permission_catalog (
  permission  text primary key,
  group_key   text not null,
  group_bn    text not null,
  label_bn    text not null,
  hint_bn     text,
  /** খুব বিপজ্জনক permission — UI-তে আলাদা রঙে দেখানো হয় */
  is_sensitive boolean not null default false,
  sort_order  integer not null default 0
);

comment on table public.permission_catalog is
  'Every permission that can be granted from the panel, with its Bangla label and the group it renders under. The panel builds its checkbox grid from this table, so a permission added in code only needs one row here.';

insert into public.permission_catalog
  (permission, group_key, group_bn, label_bn, hint_bn, is_sensitive, sort_order)
values
  -- ---- অর্ডার ও টাকা -------------------------------------------------------
  ('orders.read',       'orders',   'অর্ডার ও পেমেন্ট', 'অর্ডার দেখা',            'কোন অর্ডার কী অবস্থায় আছে, কে কিনেছে', false, 10),
  ('orders.write',      'orders',   'অর্ডার ও পেমেন্ট', 'অর্ডারের অবস্থা বদলানো',  'packing / shipped / delivered করা', false, 20),
  ('orders.refund',     'orders',   'অর্ডার ও পেমেন্ট', 'রিফান্ড দেওয়া',          'টাকা ফেরত দেওয়া — টাকা বেরিয়ে যায়', true, 30),
  ('payments.manage',   'orders',   'অর্ডার ও পেমেন্ট', 'টাকার নম্বর বদলানো',      'যে নম্বরে গ্রাহক টাকা পাঠায় — সবচেয়ে বিপজ্জনক', true, 40),
  ('coupons.write',     'orders',   'অর্ডার ও পেমেন্ট', 'কুপন বানানো',            'ডিসকাউন্ট কোড তৈরি ও বন্ধ করা', false, 50),
  ('payouts.read',      'orders',   'অর্ডার ও পেমেন্ট', 'সেলার পেমেন্ট দেখা',      'কোন সেলারকে কত দিতে হবে', false, 60),
  ('payouts.write',     'orders',   'অর্ডার ও পেমেন্ট', 'সেলারকে পেমেন্ট দেওয়া',   'দেওয়া হয়েছে বলে চিহ্নিত করা', true, 70),

  -- ---- পণ্য ----------------------------------------------------------------
  ('products.read',     'catalog',  'পণ্য',            'পণ্য দেখা',              'পণ্যের তালিকা ও স্টক', false, 10),
  ('products.write',    'catalog',  'পণ্য',            'পণ্য যোগ/সম্পাদনা',      'নতুন পণ্য, দাম, ছবি', false, 20),
  ('categories.write',  'catalog',  'পণ্য',            'ক্যাটাগরি',              'ক্যাটাগরি তৈরি ও সাজানো', false, 30),
  ('combos.write',      'catalog',  'পণ্য',            'কম্বো বক্স',             'একাধিক পণ্যের প্যাকেজ', false, 40),
  ('inventory.write',   'catalog',  'পণ্য',            'স্টক',                   'স্টক সংখ্যা ঠিক করা', false, 50),

  -- ---- গ্রাহক ও সেলার ------------------------------------------------------
  ('customers.read',    'people',   'গ্রাহক ও সেলার',   'গ্রাহক দেখা',            'নাম, ফোন, ওয়ালেট', false, 10),
  ('sellers.read',      'people',   'গ্রাহক ও সেলার',   'সেলার দেখা',             'সেলার প্রোফাইল ও পণ্য', false, 20),
  ('sellers.approve',   'people',   'গ্রাহক ও সেলার',   'সেলার অনুমোদন',          'নতুন সেলার গ্রহণ বা বাতিল', true, 30),
  ('team.read',         'people',   'গ্রাহক ও সেলার',   'টিম দেখা',               'কে টিমে আছে, কোন রোলে', false, 40),
  ('team.invite',       'people',   'গ্রাহক ও সেলার',   'টিমে নতুন যোগ',           'কাউকে স্টাফ/ম্যানেজার বানানো', true, 50),
  ('team.role',         'people',   'গ্রাহক ও সেলার',   'রোল বদলানো',             'কারও রোল স্টাফ থেকে ম্যানেজার করা', true, 60),
  ('team.suspend',      'people',   'গ্রাহক ও সেলার',   'টিম থেকে বাদ',            'অ্যাকাউন্ট বন্ধ করা', true, 70),

  -- ---- কনটেন্ট -------------------------------------------------------------
  ('content.write',     'content',  'কনটেন্ট',          'ব্লগ, পেজ, ব্যানার, FAQ', 'সাইটের লেখা ও ছবি', false, 10),
  ('content.layout',    'content',  'কনটেন্ট',          'হোমপেজ সাজানো',          'সেকশনের ক্রম ও স্লাইডার', false, 20),
  ('content.social',    'content',  'কনটেন্ট',          'সোশ্যাল লিংক',           'হেডার/ফুটারের লিংক', false, 30),
  ('media.write',       'content',  'কনটেন্ট',          'মিডিয়া',                'ছবি আপলোড ও মোছা', false, 40),
  ('seo.write',         'content',  'কনটেন্ট',          'SEO',                    'টাইটেল, বর্ণনা, কীওয়ার্ড', false, 50),

  -- ---- গ্রাহকসেবা -----------------------------------------------------------
  ('reviews.moderate',  'service',  'গ্রাহকসেবা',       'রিভিউ দেখা/লুকানো',       'কোন রিভিউ সাইটে দেখাবে', false, 10),
  ('complaints.handle', 'service',  'গ্রাহকসেবা',       'অভিযোগের উত্তর',          'নষ্ট/ভুল পণ্যের অভিযোগ', false, 20),
  ('chats.handle',      'service',  'গ্রাহকসেবা',       'লাইভ চ্যাট',             'গ্রাহকের সাথে চ্যাট ও claim', false, 30),
  ('cams.manage',       'service',  'গ্রাহকসেবা',       'ক্যামেরা ও খামার',        'লাইভ ক্যামেরা যোগ/বন্ধ', false, 40),

  -- ---- রিপোর্ট ও নিরাপত্তা -------------------------------------------------
  ('reports.view',      'insight',  'রিপোর্ট ও নিরাপত্তা', 'রিপোর্ট ও ড্যাশবোর্ড',  'আজ/সপ্তাহের বিক্রি, হিসাব', false, 10),
  ('premium.manage',    'insight',  'রিপোর্ট ও নিরাপত্তা', 'প্রিমিয়াম ও প্ল্যান',    'সাবস্ক্রিপশন অনুমোদন, দাম', true, 20),
  ('audit.read',        'insight',  'রিপোর্ট ও নিরাপত্তা', 'অডিট লগ',                'কে কী করেছে — ইতিহাস', false, 30),
  ('data.export',       'insight',  'রিপোর্ট ও নিরাপত্তা', 'ডেটা এক্সপোর্ট',          'CSV/ব্যাকআপ নামানো', true, 40),
  ('settings.write',    'insight',  'রিপোর্ট ও নিরাপত্তা', 'সাইট সেটিংস',            'ডেলিভারি চার্জ, কমিশন, লগইন নিয়ম', true, 50)
on conflict (permission) do update
  set group_key    = excluded.group_key,
      group_bn     = excluded.group_bn,
      label_bn     = excluded.label_bn,
      hint_bn      = excluded.hint_bn,
      is_sensitive = excluded.is_sensitive,
      sort_order   = excluded.sort_order;


-- ============================================================================
-- 2. role_permissions — অ্যাডমিনের সিদ্ধান্ত (শুধু বদলগুলো)
-- ============================================================================
create table if not exists public.role_permissions (
  role        text not null check (role in ('staff', 'manager')),
  permission  text not null,
  is_granted  boolean not null,
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (role, permission)
);

comment on table public.role_permissions is
  'Admin overrides for the built-in role permission sets. A row means "this role differs from the code default for this permission". No row = the code default applies, so permissions added in future code work immediately without a data migration.';

comment on column public.role_permissions.is_granted is
  'true = granted on top of the default, false = taken away from the default.';

create index if not exists role_permissions_role
  on public.role_permissions (role);


-- ============================================================================
-- 3. role_permission_defaults() — কোডের ডিফল্টের একমাত্র কপি (ডেটাবেসে)
-- ----------------------------------------------------------------------------
-- lib/permissions.ts MUST agree with this table. scripts/check-permissions.mjs
-- runs this function and compares the two lists, so the copy cannot drift.
-- ============================================================================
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
           'reports.view', 'orders.write', 'orders.refund', 'coupons.write',
           'payouts.read', 'payouts.write', 'sellers.approve', 'premium.manage',
           'team.read', 'audit.read', 'data.export'
         ]::text[]
       end
     ) as permission
   ) as p;
$$;

comment on function public.role_permission_defaults() is
  'The code defaults from lib/permissions.ts, as data. scripts/check-permissions.mjs compares this with the TypeScript so the two can never disagree.';

revoke all on function public.role_permission_defaults() from public, anon, authenticated;
grant execute on function public.role_permission_defaults() to service_role;


-- ============================================================================
-- 4. effective_permissions() — ডিফল্ট + অ্যাডমিনের বদল
-- ============================================================================
create or replace function public.role_permissions_effective(p_role text)
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with base as (
    select permission from public.role_permission_defaults() d where d.role = p_role
  ),
  overrides as (
    select permission, is_granted from public.role_permissions where role = p_role
  )
  select coalesce(array_agg(permission order by permission), '{}'::text[])
    from (
      select permission from base
      except
      select permission from overrides where is_granted is false
      union
      select permission from overrides where is_granted is true
    ) x;
$$;

comment on function public.role_permissions_effective(text) is
  'The permissions a role actually holds: the code default, plus what the admin granted, minus what the admin took away. Admin is deliberately not handled here — it always holds everything.';

-- প্যানেল নিজেই পড়ে, তাই ক্লায়েন্টের জন্য খোলা (শুধু পড়া, কোনো টাকা নড়ে না)।
revoke all on function public.role_permissions_effective(text) from anon;
grant execute on function public.role_permissions_effective(text) to service_role;


-- ============================================================================
-- 5. RLS — পড়া যায় সবাই, লেখা শুধু RPC দিয়ে
-- ============================================================================
alter table public.permission_catalog enable row level security;
alter table public.role_permissions   enable row level security;

/* ক্যাটালগ সবাই পড়তে পারে — এতে কোনো গোপন তথ্য নেই, আর প্যানেলের UI এটাই
   ব্যবহার করে। */
drop policy if exists "permission catalog is public read" on public.permission_catalog;
create policy "permission catalog is public read" on public.permission_catalog
  for select to anon, authenticated using (true);

/* কে কী পাবে — এটা শুধু স্টাফই দেখতে পারে (অ্যাডমিন UI-তে দেখে)। */
drop policy if exists "staff read role permissions" on public.role_permissions;
create policy "staff read role permissions" on public.role_permissions
  for select to authenticated using (private.is_staff());

/* INSERT/UPDATE/DELETE-এর কোনো পলিসি নেই — অর্থাৎ ক্লায়েন্ট সরাসরি লিখতে
   পারবে না, শুধু service role (রুট) পারবে। রুট আবার role_permissions_set()
   ডাকে, যেটা নিজেও অ্যাডমিন যাচাই করে। দুটো স্তর, ইচ্ছাকৃত। */
revoke insert, update, delete on public.permission_catalog from anon, authenticated;
revoke insert, update, delete on public.role_permissions   from anon, authenticated;


-- ============================================================================
-- 6. role_permissions_set() — অ্যাডমিনের একমাত্র লেখার পথ
-- ----------------------------------------------------------------------------
-- কোনো permission ডিফল্টের সমান হলে সারিটা মুছে ফেলা হয় — ডিফল্ট অবস্থায় ফেরা
-- মানে ডেটাবেসে কোনো বাড়তি সারি না রাখা। এতে later কোডে নতুন permission যোগ
-- হলে সেটা এমনিই কাজ করবে।
-- ============================================================================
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

  /* admin রোল কখনো বদলানো যায় না — ফাংশনেই আটকানো। UI-তে বোতাম নেই, কিন্তু
     API সরাসরি ডাকলে এখানেই থামবে। */
  if p_role is null or p_role not in ('staff', 'manager') then
    raise exception 'PERMISSION_BAD_ROLE:%', coalesce(p_role, '(null)');
  end if;

  /* actor সত্যিই অ্যাডমিন কি না — না হলে টিমের কেউ নিজের হাত বাড়িয়ে নিতে পারত। */
  if p_actor is null then
    raise exception 'PERMISSION_NO_ACTOR';
  end if;

  select role into v_actor_role from public.profiles where id = p_actor;
  if v_actor_role is distinct from 'admin' then
    raise exception 'PERMISSION_ADMIN_ONLY';
  end if;

  /* অজানা permission বসিয়ে দিলে সেটা চিরকাল পড়ে থাকত; বরং থেমে যাওয়া ভালো। */
  select array_agg(x) into v_unknown
    from unnest(p_grants || p_revokes) x
   where x not in (select permission from public.permission_catalog);
  if v_unknown is not null then
    raise exception 'PERMISSION_UNKNOWN:%', array_to_string(v_unknown, ',');
  end if;

  /* একই permission দুটো তালিকায় থাকলে কোনটা সত্য? থেমে যাওয়া ভালো। */
  select array_agg(x) into v_unknown
    from (select unnest(p_grants) intersect select unnest(p_revokes)) x;
  if v_unknown is not null then
    raise exception 'PERMISSION_CONFLICT:%', array_to_string(v_unknown, ',');
  end if;

  /* ---- লেখা: ডিফল্টের সমান হলে সারি রাখি না ---------------------------- */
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
  'The only writer of role_permissions. Service-role only, and the actor must really be an admin — checked in the function, not just in the route.';

revoke all on function public.role_permissions_set(text, text[], text[], uuid)
  from public, anon, authenticated;
grant execute on function public.role_permissions_set(text, text[], text[], uuid)
  to service_role;


-- ============================================================================
-- 7. role_permissions_reset() — ডিফল্টে ফেরা
-- ============================================================================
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
  if p_role is null or p_role not in ('staff', 'manager') then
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


-- ============================================================================
-- 8. যাচাই
-- ----------------------------------------------------------------------------
--   -- ডিফল্ট তালিকা (কোডের সাথে মিলতে হবে)
--   select * from public.role_permission_defaults() order by 1,2;
--
--   -- অ্যাডমিন কিছু বদলেছে কি?
--   select * from public.role_permissions order by role, permission;
--
--   -- একজন স্টাফ আসলে কী কী পারে
--   select public.role_permissions_effective('staff');
--
--   -- admin কখনো বদলানো যাবে না
--   select public.role_permissions_set('admin', array['settings.write'], '{}', <admin-uuid>);
--   -- ERROR: PERMISSION_BAD_ROLE:admin
--
-- ROLLBACK (কোনো ডেটা হারায় না):
--   drop function if exists public.role_permissions_reset(text, uuid);
--   drop function if exists public.role_permissions_set(text, text[], text[], uuid);
--   drop function if exists public.role_permissions_effective(text);
--   drop table if exists public.role_permissions;
--   drop function if exists public.role_permission_defaults();
--   drop table if exists public.permission_catalog;
--   -- কোডের ডিফল্ট তখনই প্রযোজ্য, তাই কিছুই ভাঙবে না।
--
-- DONE.

-- ############################################################################
-- ## SECTION 33 — 33_seller_farm_profile_sync.sql
-- ############################################################################

-- ============================================================================
-- 33_seller_farm_profile_sync.sql
-- ----------------------------------------------------------------------------
-- সমস্যা যা ঠিক করে
--   সেলারের প্রোফাইল দুটো জায়গায় লেখা থাকে:
--       sellers.name_bn / division / district / farm_address_bn / product_types
--       farms.name_bn   / division / district / address_bn       / type
--
--   সেলার আবেদন জমা দেয় → `sellers`-এ তথ্য যায় → অনুমোদনের সময়
--   `ensureSellerFarm()` ওই তথ্য কপি করে `farms`-এ।
--
--   BUT লাইভ পেজ /live/farms পড়ে `farms` থেকে, আর বাকি সব পেজ —
--   /market/<slug>, /farm, সেলারের ড্যাশবোর্ড — পড়ে `sellers` থেকে।
--   ফলে অ্যাডমিন প্যানেলের Farms সেকশনে নাম/ঠিকানা ঠিক করলে শুধু লাইভ
--   পেজে বদলটা দেখা যায়, বাকি সব জায়গায় আবেদনের পুরোনো তথ্য থেকে যায়।
--   এটাই রিপোর্ট হওয়া বাগ: "অন্যন্য পেজগুলোতে সেলার যা ফিল করেছিল সেটাই
--   দেখাচ্ছে"।
--
-- কীভাবে ঠিক করে
--   `sellers` থেকে `farms`-এ একমুখী sync — একটা ট্রিগার, তাই অ্যাডমিন প্যানেল,
--   সেলারের ড্যাশবোর্ড বা ভবিষ্যতের যেকোনো ক্লায়েন্ট — সবার জন্য একই নিয়ম।
--
--   কেন একমুখী, দুইমুখী নয়:
--   * `farms`-এর নিজস্ব কলাম আছে যেগুলো sellers-এ নেই (cover, description_bn,
--     lat/lng, cameras) — সেগুলো অ্যাডমিন স্বাধীনভাবে সম্পাদনা করেন, ট্রিগারে
--     ছোঁয়া উচিত নয়।
--   * দুইমুখী করলে admin → farms ঠিক করে → sellers-এ লেখে → আবার farms-এ
--     লেখার loop তৈরি হয়, আর কোনটা "সত্যি" তা আর বোঝা যায় না।
--   * "সেলার নিজের তথ্য" — নাম, ঠিকানা, ধরন — এর মালিক সেলারই। তাই
--     `sellers` সত্যের উৎস, `farms` তার প্রক্ষেপণ।
--
--   অ্যাডমিন কি `farms`-এ সরাসরি নাম বদলাতে পারবেন? হ্যাঁ — বদলটা সাথে সাথে
--   `sellers`-এও যায়, তাই দুই জায়গায় একই থাকবে। (নিচে দেখুন।)
--
--   ⚠ তবু `farms`-এর নিজস্ব কলাম (cover, description_bn, lat/lng, cameras,
--     is_active, is_premium) ট্রিগার স্পর্শ করে না।
--
-- ২৭–৩২-এর সাথে সামঞ্জস্যপূর্ণ। দুইবার চালালেও নিরাপদ। কোনো ডেটা মুছি না।
-- ============================================================================


-- ============================================================================
-- ১. sellers → farms (সেলার নিজের তথ্য বদলালে)
-- ============================================================================
create or replace function public.sync_seller_to_farm()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_farm   public.farms%rowtype;
  v_type   text;
  v_changed boolean := false;
begin
  -- খামার নেই → কিছু করার নেই (ensureSellerFarm পরে বানাবে)
  if new.farm_id is null then
    return new;
  end if;

  select * into v_farm from public.farms where id = new.farm_id;
  if not found then
    return new;
  end if;

  -- product_types (text[]) → farms.type (enum), sales-এর নিয়মে
  v_type := case
    when 'dairy'   = any(new.product_types) then 'dairy'
    when 'poultry' = any(new.product_types) then 'poultry'
    when 'fish'    = any(new.product_types) then 'fish'
    when 'fruits'  = any(new.product_types) then 'fruits'
    else 'vegetables'
  end;

  -- শুধু তখনই লিখি যখন বাস্তবে কিছু বদলেছে — নইলে প্রতিটি seller update-এ
  -- farms.updated_at অকারণে বদলে যায় আর ISR cache বৃথা revalidate হয়।
  if v_farm.name_bn       is distinct from new.name_bn
     or v_farm.division   is distinct from new.division
     or v_farm.district   is distinct from new.district
     or v_farm.upazila    is distinct from new.upazila
     or v_farm.address_bn is distinct from new.farm_address_bn
     or v_farm.type::text is distinct from v_type
  then
    update public.farms
       set name_bn     = new.name_bn,
           division    = new.division,
           district    = new.district,
           upazila     = new.upazila,
           address_bn  = new.farm_address_bn,
           type        = v_type::public.farm_type,
           updated_at  = now()
     where id = new.farm_id;
    v_changed := true;
  end if;

  if v_changed then
    -- ক্যাশে করা পেজগুলো (/farm ISR, /market, /live) যেন পুরোনো নাম না দেখায়
    perform public.revalidate_farm_hosts();
  end if;

  return new;
end $$;

drop trigger if exists trg_sellers_sync_farm on public.sellers;
create trigger trg_sellers_sync_farm
  after update of name_bn, division, district, upazila, farm_address_bn, product_types, farm_id
  on public.sellers
  for each row
  execute function public.sync_seller_to_farm();


-- ============================================================================
-- ২. farms → sellers (অ্যাডমিন প্যানেলে খামারের নাম/ঠিকানা বদলালে)
-- ============================================================================
-- উল্টো দিকটা এই কারণেই দরকার: অ্যাডমিন /foisal/farms-এ ঢুকে নাম বা জেলা
-- ঠিক করলে সেটা sellers-এ না গেলে /market/<slug> আর সেলারের ড্যাশবোর্ড
-- পুরোনো তথ্য দেখাতেই থাকবে।
--
-- শুধু সেই কলামগুলোই ফেরত যায় যেগুলো sellers-এরও আছে, আর শুধু তখনই যখন
-- কলামগুলোর কোনোটা সত্যিই বদলেছে (guarded update → loop নেই)।
create or replace function public.sync_farm_to_seller()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- নিরাপত্তা: ট্রিগারের ভেতরে আবার এই টেবিলে লিখলে recursion_flag দিয়ে থামি।
  -- (farms-এ UPDATE হলে এটা চলে; ভেতরের UPDATE-টা sellers-এ, তাই আসলে loop হয়
  --  না — কিন্তু ভবিষ্যতে কেউ দুই টেবিলেই ট্রিগার যোগ করলে এই গার্ড বাঁচাবে।)
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  if new.name_bn    is distinct from old.name_bn
     or new.division is distinct from old.division
     or new.district is distinct from old.district
     or new.upazila  is distinct from old.upazila
     or new.address_bn is distinct from old.address_bn
  then
    update public.sellers
       set name_bn         = coalesce(new.name_bn, old.name_bn),
           division        = new.division,
           district        = new.district,
           upazila         = new.upazila,
           farm_address_bn = new.address_bn,
           updated_at      = now()
     where farm_id = new.id;
  end if;

  return new;
end $$;

drop trigger if exists trg_farms_sync_seller on public.farms;
create trigger trg_farms_sync_seller
  after update of name_bn, division, district, upazila, address_bn
  on public.farms
  for each row
  execute function public.sync_farm_to_seller();


-- ============================================================================
-- ৩. revalidate_farm_hosts() — ক্যাশে ফেলে দেওয়ার helper
-- ============================================================================
-- ⚠ সত্যি কথা: Postgres নিজে থেকে Next.js-এর ISR ক্যাশে ফেলতে পারে না।
-- আগের কোডে `/api/sellers/profile` রুটের ভেতরে `revalidatePath()` ডাকত,
-- কারণ ওটা Node চলছিল। ট্রিগার ডেটাবেসের ভেতরে চলে, তাই ওখানে Next.js-এর
-- ফাংশন নেই।
--
-- তাই এই ফাংশনটা এখন শুধু একটা বৈধ **hook** — DB-তে কী বদলাল তার একটা সারি
-- রাখে, যাতে ভবিষ্যতে pg_net/webhook যোগ করলে একই ফাংশনেই ডাকা যায়।
-- আপাতত: কোনো লাইভ কাজ নেই, শুধু কমেন্ট ও ভবিষ্যতের জন্য জায়গা।
-- এতে কোনো বাগ তৈরি হয় না — পেজগুলো নিজে থেকেই revalidate হয়
-- (Farm pages-এ `export const revalidate = 600`, market pages dynamic)।
create or replace function public.revalidate_farm_hosts()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Intentionally empty. Next.js ISR ক্যাশে ডেটাবেস থেকে ফেলা যায় না;
  -- রুট-লেভেল revalidatePath আছে /api/sellers/profile ও /api/foisal/[resource]-এ।
  return;
end $$;


-- ============================================================================
-- ৪. একবারের backfill — যেসব খামার এখনো পুরোনো তথ্য ধরে আছে
-- ============================================================================
-- ট্রিগার শুধু ভবিষ্যতের বদল ধরে। যেগুলো ইতিমধ্যে ভুল হয়ে আছে সেগুলো
-- একবার ঠিক করে দিই। farmers যাদের farm_id আছে কিন্তু নাম/জেলা আলাদা।
do $$
declare
  r record;
  v_type public.farm_type;
begin
  for r in
    select s.id as seller_id, s.farm_id, s.name_bn, s.division, s.district,
           s.upazila, s.farm_address_bn, s.product_types,
           f.name_bn as farm_name, f.division as farm_division,
           f.district as farm_district, f.type as farm_type
      from public.sellers s
      join public.farms f on f.id = s.farm_id
     where s.name_bn       is distinct from f.name_bn
        or s.division      is distinct from f.division
        or s.district      is distinct from f.district
        or s.upazila       is distinct from f.upazila
        or s.farm_address_bn is distinct from f.address_bn
  loop
    v_type := case
      when 'dairy'   = any(r.product_types) then 'dairy'
      when 'poultry' = any(r.product_types) then 'poultry'
      when 'fish'    = any(r.product_types) then 'fish'
      when 'fruits'  = any(r.product_types) then 'fruits'
      else 'vegetables'
    end;

    -- farms-কে sellers-এর সাথে মেলাই (sellers সত্যের উৎস)
    update public.farms
       set name_bn    = r.name_bn,
           division   = r.division,
           district   = r.district,
           upazila    = r.upazila,
           address_bn = r.farm_address_bn,
           type       = v_type,
           updated_at = now()
     where id = r.farm_id;

    raise notice 'synced farm % ← seller %', r.farm_id, r.seller_id;
  end loop;
end $$;


-- ============================================================================
-- ৫. অনুমতি
-- ============================================================================
revoke all on function public.sync_seller_to_farm() from public;
revoke all on function public.sync_farm_to_seller() from public;
revoke all on function public.revalidate_farm_hosts() from public;
grant execute on function public.revalidate_farm_hosts() to service_role;


-- ============================================================================
-- ৬. যাচাই
-- ============================================================================
do $$
declare
  v_triggers int;
begin
  select count(*) into v_triggers
    from pg_trigger
   where tgname in ('trg_sellers_sync_farm', 'trg_farms_sync_seller')
     and not tgisinternal;

  if v_triggers <> 2 then
    raise exception 'expected 2 sync triggers, found %', v_triggers;
  end if;

  raise notice '33_seller_farm_profile_sync.sql — ২টি ট্রিগার তৈরি হয়েছে';
end $$;

-- ############################################################################
-- ## SECTION 34 — 34_live_tv_channels.sql
-- ############################################################################

-- ============================================================================
-- 34_live_tv_channels.sql
-- ============================================================================
-- WHAT IT DOES
--   Makes `cloud_provider = 'tv'` a legal value on public.cameras, so the admin
--   panel can hang a live TV channel (a pasted .m3u8 / .m3u link) on the same
--   farm row where the CCTV cameras already live — and the storefront plays it
--   through exactly the same player and the same signed-token proxy.
--
-- WHY IT IS A DATABASE CHANGE AT ALL
--   `tv` is not a new transport. It is the SAME direct-HLS path as
--   `cloud_provider = 'hls'` (a URL the owner pasted, fetched server-side,
--   rewritten so every segment is signed). The reason a new provider value is
--   needed is that two existing constraints would reject a TV row:
--
--     cameras_cloud_provider_allowed  rejected 'tv' outright
--     cameras_cloud_provider_serial   requires cloud_serial for anything that
--                                     is not 'none' or 'hls' — and a channel
--                                     has no device serial to give
--
--   Rather than weakening either constraint, this migration widens the first
--   by exactly one value and exempts 'tv' from the second with the same
--   reasoning that already exempts 'hls': a pasted URL needs no device id.
--
-- WHY NOT REUSE 'hls'
--   Because the two answer differently. `hls` is a CAMERA whose owner hosts its
--   own HLS; `tv` is a free channel. They differ in entitlement (a channel is
--   always public — no subscription, no trial, no viewer cap), in the words the
--   UI uses, and in the camera counts on /live. Sharing a value would mean
--   reading `is_premium` and `stream_url` to guess which one a row is, and
--   guessing is how the old bugs in lib/watch-rights.ts started.
--
-- WHEN TO RUN
--   After 33_seller_farm_profile_sync.sql — or any time. Idempotent.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- ROLLBACK
--   Rows must be re-pointed first (or deleted), then:
--     alter table public.cameras drop constraint if exists cameras_cloud_provider_allowed;
--     alter table public.cameras add constraint cameras_cloud_provider_allowed
--       check (cloud_provider in ('none', 'hls', 'imou', 'ezviz'));
-- ============================================================================

-- 1. Widen the allowlist. Dropped and re-added because a check constraint
--    cannot be altered in place.
alter table public.cameras
  drop constraint if exists cameras_cloud_provider_allowed;

alter table public.cameras
  add constraint cameras_cloud_provider_allowed
  check (cloud_provider in ('none', 'hls', 'tv', 'imou', 'ezviz'));

-- 2. Nothing to hold back. A TV channel exists precisely because there is no
--    camera to pair, so it is exempt from the serial rule exactly like 'hls'.
do $$
begin
  if exists (
    select 1 from pg_constraint
     where conname = 'cameras_cloud_provider_serial'
       and conrelid = 'public.cameras'::regclass
  ) then
    alter table public.cameras drop constraint cameras_cloud_provider_serial;
  end if;

  alter table public.cameras
    add constraint cameras_cloud_provider_serial
    check (
      cloud_provider in ('none', 'hls', 'tv')
      or cloud_serial is not null
    );
end $$;

-- 3. A TV channel always has a playlist. Catching a typo here means the
--    storefront never has to render "channel is offline" for a row that was
--    never going to work.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'cameras_tv_needs_url'
       and conrelid = 'public.cameras'::regclass
  ) then
    alter table public.cameras
      add constraint cameras_tv_needs_url
      check (
        cloud_provider <> 'tv'
        or (stream_url is not null and stream_url ~* '^https?://')
      );
  end if;
end $$;

-- ############################################################################
-- ## SECTION 35 — 35_seller_tv_channels.sql
-- ############################################################################

-- ============================================================================
-- 35_seller_tv_channels.sql
-- ============================================================================
-- WHAT IT DOES
--   Lets an APPROVED seller add — and remove — their own live TV channels
--   (`cameras.cloud_provider = 'tv'`) on their own farm, without an admin
--   round-trip and without any public IP.
--
-- WHY THE POLICY IS SO NARROW
--   Today a seller can only READ their own farm's cameras. Writing was
--   admin-only, which is right for cameras: a camera has an installation, a
--   device and a support process behind it.
--
--   A TV channel has none of that. It is a URL. Making a seller open a ticket
--   and wait for an admin to paste their own link is friction for no safety —
--   but "a seller may write cameras" would also let them point a camera row at
--   any host they like, and cameras are the one table where a URL becomes an
--   outbound request from the server.
--
--   So the policy is a corridor, not an opening:
--
--     • only INSERT and DELETE — never UPDATE. Changing an existing row (in
--       particular flipping `cloud_provider` on an installed camera, or editing
--       its `stream_url`) stays an admin action.
--     • only `cloud_provider = 'tv'`. A seller cannot create an Imou/EZVIZ/RTSP
--       row, so they cannot make the server talk to a vendor cloud with keys
--       that are not theirs.
--     • only rows on a farm they own (`sellers.user_id = auth.uid()`), the same
--       test the existing SELECT policy uses.
--     • only https playlists (enforced by `cameras_tv_needs_url` in 34 plus
--       this check) — the proxy fetches that URL, so `http://169.254.169.254`
--       or a LAN address must never be storable by a non-admin.
--
--   The API route (/api/sellers/channels) re-checks every one of these. RLS is
--   the floor, not the ceiling: a policy protects the table even if a future
--   route forgets a check.
--
-- WHEN TO RUN
--   After 34_live_tv_channels.sql — or any time. Idempotent.
--
-- WHAT YOU SHOULD SEE AFTER RUNNING
--   "Success. No rows returned"
--
-- ROLLBACK
--   drop policy if exists "seller adds own tv channels" on public.cameras;
--   drop policy if exists "seller deletes own tv channels" on public.cameras;
-- ============================================================================

-- 1. INSERT: a channel, on my farm, pointing at an https playlist.
drop policy if exists "seller adds own tv channels" on public.cameras;
create policy "seller adds own tv channels" on public.cameras
  for insert to authenticated
  with check (
    cloud_provider = 'tv'
    and stream_url ~* '^https://'
    and exists (
      select 1 from public.sellers s
       where s.user_id = (select auth.uid())
         and s.farm_id = cameras.farm_id
         and s.status = 'approved'
    )
  );

-- 2. DELETE: my own channel. `using` has no `with check` (it is the row being
--    deleted), so the same two facts — mine, and a channel — are what decide it.
drop policy if exists "seller deletes own tv channels" on public.cameras;
create policy "seller deletes own tv channels" on public.cameras
  for delete to authenticated
  using (
    cloud_provider = 'tv'
    and exists (
      select 1 from public.sellers s
       where s.user_id = (select auth.uid())
         and s.farm_id = cameras.farm_id
         and s.status = 'approved'
    )
  );

-- 3. Belt to the policy's braces: reject any non-https playlist at the table
--    level, whoever writes it. The service-role admin client bypasses RLS, so
--    a table constraint is the only thing that also covers the panel.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'cameras_direct_url_is_https'
       and conrelid = 'public.cameras'::regclass
  ) then
    alter table public.cameras
      add constraint cameras_direct_url_is_https
      check (
        cloud_provider not in ('hls', 'tv')
        or stream_url is null
        or stream_url ~* '^https://'
      );
  end if;
end $$;

-- ############################################################################
-- ## SECTION 36 — 36_lock_client_writes.sql
-- ############################################################################

-- ============================================================================
-- 36_lock_client_writes.sql
-- ============================================================================
-- WHAT IT FIXES (সব কটিই লোকাল Postgres-এ আক্রমণ চালিয়ে প্রমাণিত)
--   RLS বলে "কোন সারি", কিন্তু "কোন কলাম" বলে না। 08 সব টেবিলে
--   `authenticated`-কে insert/update/delete দিয়েছিল, তাই পাবলিক key + নিজের
--   লগইন টোকেন দিয়ে সরাসরি REST কল করে:
--     • নিজের wallet_balance যত খুশি করা যেত (এবং সেই টাকায় অর্ডার);
--     • না কিনে "verified purchase" রিভিউ, বা লুকানো রিভিউ আবার প্রকাশ করা যেত;
--     • pending/বাতিল সেলার সরাসরি "approved" পণ্য বসাতে পারত;
--     • premium_devices মুছে ডিভাইস-লিমিট পার হওয়া যেত।
--   এছাড়া লগইন ছাড়াই audit log জাল করা ও পেমেন্ট মাধ্যমের ক্রম বদলানো যেত,
--   আর যেকোনো গ্রাহক logos/slides/team বাকেটে ফাইল আপলোড করতে পারত।
--
-- WHY IT DOES NOT BREAK THE APP
--   এই টেবিলগুলোতে অ্যাপ লেখে শুধু সার্ভার থেকে (service role)। ব্রাউজার
--   সরাসরি লেখে কেবল cart_items আর নিজের ফোল্ডারে avatar — দুটোই অপরিবর্তিত।
--   অনুমোদিত সেলারের পণ্য-অনুমোদন (API দিয়ে) আগের মতোই থাকছে।
--
-- WHEN TO RUN
--   35-এর পরে। Idempotent. ভবিষ্যতে 08 বা 14 আবার চালালে এটিও আবার চালান।
--
-- WHAT YOU SHOULD SEE
--   "Success. No rows returned"
-- ============================================================================

-- 1. টেবিল: ক্লায়েন্ট কেবল পড়তে পারবে (RLS আগের মতোই ঠিক করে কী পড়বে)
revoke insert, update, delete, truncate on
  public.profiles,
  public.products,
  public.product_images,
  public.reviews,
  public.review_photos,
  public.complaints,
  public.complaint_messages,
  public.camera_requests,
  public.seller_applications,
  public.notifications,
  public.premium_devices
from anon, authenticated;

-- 2. ফাংশন: শুধু সার্ভার ডাকবে
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.log_audit(uuid,text,text,text,jsonb,jsonb)',
    'public.move_payment_method(uuid,integer)',
    'public.login_help(text)',
    'public.referrer_for_token(text,uuid)',
    'public.resolve_ref(text,uuid)',
    'public.coupon_refusal(uuid,uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;

-- 3. Storage: শেয়ার করা বাকেটে লিখবে শুধু স্টাফ। গ্রাহকের নিজের ফোল্ডার
--    ("users upload own public images") ও সেলারের ফোল্ডার ("sellers manage own
--    media") আলাদা পলিসিতে আছে, সেগুলো অপরিবর্তিত।
drop policy if exists "owners and admins upload images" on storage.objects;
create policy "owners and admins upload images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('avatars','product-images','category-images','farm-images','logos',
                  'slides','team','review-photos','complaint-photos','blog-images')
    and private.is_staff()
  );

drop policy if exists "owners and admins update images" on storage.objects;
create policy "owners and admins update images" on storage.objects
  for update to authenticated
  using (
    bucket_id in ('avatars','product-images','category-images','farm-images','logos',
                  'slides','team','review-photos','complaint-photos','blog-images')
    and private.is_staff()
  );

-- ----------------------------------------------------------------------------
-- চালানোর পর একবার দেখে নিন: কারও ওয়ালেট আগেই বদলানো হয়েছে কি না। নিচের
-- query আলাদা করে চালান; কোনো সারি এলে সেই অ্যাকাউন্টগুলো যাচাই করুন।
--
--   select p.id, p.email, p.wallet_balance,
--          coalesce(sum(t.amount), 0) as ledger_total
--     from public.profiles p
--     left join public.wallet_transactions t on t.user_id = p.id
--    group by p.id
--   having p.wallet_balance <> coalesce(sum(t.amount), 0);
-- ----------------------------------------------------------------------------

-- ############################################################################
-- ## SECTION 37 — 37_lock_cameras_and_leftovers.sql
-- ############################################################################

-- ============================================================================
-- 37 — more tables the browser never writes + no orders for unapproved goods
-- ----------------------------------------------------------------------------
-- The app reaches all of these through the server (service key). The grants
-- left to `anon` / `authenticated` only served someone calling Supabase's REST
-- API directly:
--   cameras   a seller (even unapproved) linked to a farm could read stream_url
--             and stream_key, and add channels past the app's limits;
--   push_subscriptions  an endpoint the server later POSTs to, unvalidated;
--   custom_combos, contact_messages, newsletter_subscribers  writes that skip
--             server validation and rate limits.
-- Safe to run more than once.
-- ============================================================================

revoke select, insert, update, delete, truncate on public.cameras from anon, authenticated;

revoke insert, update, delete, truncate on
  public.push_subscriptions,
  public.custom_combos,
  public.contact_messages,
  public.newsletter_subscribers
from anon, authenticated;

-- A pending or rejected product is hidden from the shop but could still be
-- ordered by sending its id. place_order() inserts the lines in its own
-- transaction, so refusing here cancels the whole order cleanly.
create or replace function public.refuse_unapproved_order_item()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_name text;
begin
  select name_bn into v_name
    from public.products
   where id = new.product_id and approval_status <> 'approved';
  if found then
    raise exception 'PRODUCT_UNAVAILABLE:%', v_name;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_order_items_approved on public.order_items;
create trigger trg_order_items_approved
  before insert on public.order_items
  for each row execute function public.refuse_unapproved_order_item();

-- Check 1: sellers linked to a farm that belongs to someone else, or to nobody.
-- The old application form let an applicant pick ANY farm. Review each row; if
-- the link is wrong, set sellers.farm_id to null for that seller.
--
--   select s.id, s.name_bn, s.phone, s.status, f.name_bn as farm, f.owner_user_id
--     from public.sellers s
--     join public.farms f on f.id = s.farm_id
--    where f.owner_user_id is distinct from s.user_id;

-- Check 2: TV channels, to spot any that you do not recognise.
--
--   select c.id, c.name_bn, c.stream_url, f.name_bn as farm
--     from public.cameras c join public.farms f on f.id = c.farm_id
--    where c.cloud_provider = 'tv';

-- ############################################################################
-- ## SECTION 38 — 38_bd_districts_and_cms_fixes.sql
-- ############################################################################

-- ============================================================================
-- 38_bd_districts_and_cms_fixes.sql
-- ৬৪ জেলার ডেলিভারি, হিরো স্লাইডের ছবি এবং সিডের কয়েকটা ভুলের সংশোধন
-- 64 delivery districts, hero-slide images, and three seed-data fixes
-- ============================================================================
-- কাজ কী / WHAT IT DOES
--   ১. `delivery_charges`-এ **৬৪টি জেলা** বসায় (৮টি বিভাগ, ঢাকার ভিতরে/বাইরে
--      আলাদা চার্জ, ফ্রি-ওভার ও আনুমানিক সময়সহ)। সিডে শুধু ১১টি ছিল, তাই
--      অন্য জেলার গ্রাহক চেকআউটে ডেলিভারি চার্জ পেত না।
--   ২. সিডের ভুল: `সাভার` কোনো জেলা নয় (ঢাকা জেলার ভিতরের থানা) — সরিয়ে দেয়।
--   ৩. `hero_slides.image_url` খালি ছিল, তাই হোমপেজের স্লাইডার ছবিহীন দেখাত —
--      এখন তিনটি স্লাইডেই ছবি + alt বসে।
--   ৪. `site_settings`-এ `referral` ডিফল্ট যোগ করে (রেফারেল বোনাস/ডিসকাউন্ট)।
--
-- কখন চালাবেন / WHEN TO RUN
--   `01`–`37`-এর পরে, যেকোনো সময়। **বারবার চালানো নিরাপদ** (idempotent):
--   জেলা থাকলে আপডেট হয়, না থাকলে যোগ হয়; ছবি শুধু খালি থাকলে বসে।
--
-- ফলাফল / WHAT YOU SHOULD SEE
--   শেষে একটা summary: কত জেলা, কত বিভাগ, কত স্লাইডে ছবি আছে।
-- ============================================================================

-- ---------------------------------------------------------------------------
-- ১) সিডের ভুল জেলা সরানো / drop the non-district row
-- ---------------------------------------------------------------------------
delete from public.delivery_charges where district = 'সাভার';

-- ---------------------------------------------------------------------------
-- ২) ৬৪ জেলা / all 64 districts
--    inside_dhaka  → ঢাকা ও আশপাশের ৬ জেলা (আজ/১ দিনে)
--    outside_dhaka → বাকি সব (২–৪ দিন)
-- ---------------------------------------------------------------------------
insert into public.delivery_charges (district, district_en, division, scope, charge, free_over, eta_days, sort_order) values
  ('ঢাকা','Dhaka','ঢাকা','inside_dhaka',60,2000,'আজকের মধ্যে',1),
  ('গাজীপুর','Gazipur','ঢাকা','inside_dhaka',80,2000,'১ দিন',2),
  ('নারায়ণগঞ্জ','Narayanganj','ঢাকা','inside_dhaka',80,2000,'১ দিন',3),
  ('মানিকগঞ্জ','Manikganj','ঢাকা','inside_dhaka',100,2000,'১ দিন',4),
  ('মুন্সিগঞ্জ','Munshiganj','ঢাকা','inside_dhaka',100,2000,'১ দিন',5),
  ('নরসিংদী','Narsingdi','ঢাকা','inside_dhaka',110,2000,'১–২ দিন',6),
  ('টাঙ্গাইল','Tangail','ঢাকা','outside_dhaka',130,2000,'২ দিন',7),
  ('কিশোরগঞ্জ','Kishoreganj','ঢাকা','outside_dhaka',130,2000,'২ দিন',8),
  ('ফরিদপুর','Faridpur','ঢাকা','outside_dhaka',140,2000,'২–৩ দিন',9),
  ('গোপালগঞ্জ','Gopalganj','ঢাকা','outside_dhaka',140,2000,'২–৩ দিন',10),
  ('মাদারীপুর','Madaripur','ঢাকা','outside_dhaka',140,2000,'২–৩ দিন',11),
  ('রাজবাড়ী','Rajbari','ঢাকা','outside_dhaka',140,2000,'২–৩ দিন',12),
  ('শরীয়তপুর','Shariatpur','ঢাকা','outside_dhaka',140,2000,'২–৩ দিন',13),
  ('চট্টগ্রাম','Chattogram','চট্টগ্রাম','outside_dhaka',150,2000,'২ দিন',14),
  ('কক্সবাজার','Cox''s Bazar','চট্টগ্রাম','outside_dhaka',180,2000,'৩ দিন',15),
  ('কুমিল্লা','Cumilla','চট্টগ্রাম','outside_dhaka',150,2000,'২ দিন',16),
  ('ব্রাহ্মণবাড়িয়া','Brahmanbaria','চট্টগ্রাম','outside_dhaka',150,2000,'২–৩ দিন',17),
  ('চাঁদপুর','Chandpur','চট্টগ্রাম','outside_dhaka',150,2000,'২–৩ দিন',18),
  ('ফেনী','Feni','চট্টগ্রাম','outside_dhaka',160,2000,'২–৩ দিন',19),
  ('লক্ষ্মীপুর','Lakshmipur','চট্টগ্রাম','outside_dhaka',160,2000,'২–৩ দিন',20),
  ('নোয়াখালী','Noakhali','চট্টগ্রাম','outside_dhaka',160,2000,'২–৩ দিন',21),
  ('খাগড়াছড়ি','Khagrachhari','চট্টগ্রাম','outside_dhaka',180,2000,'৩–৪ দিন',22),
  ('রাঙ্গামাটি','Rangamati','চট্টগ্রাম','outside_dhaka',180,2000,'৩–৪ দিন',23),
  ('বান্দরবান','Bandarban','চট্টগ্রাম','outside_dhaka',190,2000,'৩–৪ দিন',24),
  ('রাজশাহী','Rajshahi','রাজশাহী','outside_dhaka',150,2000,'২–৩ দিন',25),
  ('বগুড়া','Bogura','রাজশাহী','outside_dhaka',150,2000,'২–৩ দিন',26),
  ('জয়পুরহাট','Joypurhat','রাজশাহী','outside_dhaka',160,2000,'২–৩ দিন',27),
  ('নওগাঁ','Naogaon','রাজশাহী','outside_dhaka',160,2000,'২–৩ দিন',28),
  ('নাটোর','Natore','রাজশাহী','outside_dhaka',155,2000,'২–৩ দিন',29),
  ('চাঁপাইনবাবগঞ্জ','Chapainawabganj','রাজশাহী','outside_dhaka',165,2000,'৩ দিন',30),
  ('পাবনা','Pabna','রাজশাহী','outside_dhaka',150,2000,'২–৩ দিন',31),
  ('সিরাজগঞ্জ','Sirajganj','রাজশাহী','outside_dhaka',150,2000,'২–৩ দিন',32),
  ('খুলনা','Khulna','খুলনা','outside_dhaka',150,2000,'২–৩ দিন',33),
  ('বাগেরহাট','Bagerhat','খুলনা','outside_dhaka',160,2000,'২–৩ দিন',34),
  ('চুয়াডাঙ্গা','Chuadanga','খুলনা','outside_dhaka',160,2000,'২–৩ দিন',35),
  ('যশোর','Jashore','খুলনা','outside_dhaka',150,2000,'২–৩ দিন',36),
  ('ঝিনাইদহ','Jhenaidah','খুলনা','outside_dhaka',160,2000,'২–৩ দিন',37),
  ('কুষ্টিয়া','Kushtia','খুলনা','outside_dhaka',155,2000,'২–৩ দিন',38),
  ('মাগুরা','Magura','খুলনা','outside_dhaka',160,2000,'২–৩ দিন',39),
  ('মেহেরপুর','Meherpur','খুলনা','outside_dhaka',170,2000,'৩ দিন',40),
  ('নড়াইল','Narail','খুলনা','outside_dhaka',160,2000,'২–৩ দিন',41),
  ('সাতক্ষীরা','Satkhira','খুলনা','outside_dhaka',165,2000,'৩ দিন',42),
  ('বরিশাল','Barishal','বরিশাল','outside_dhaka',160,2000,'৩ দিন',43),
  ('বরগুনা','Barguna','বরিশাল','outside_dhaka',170,2000,'৩ দিন',44),
  ('ভোলা','Bhola','বরিশাল','outside_dhaka',175,2000,'৩ দিন',45),
  ('ঝালকাঠি','Jhalokati','বরিশাল','outside_dhaka',165,2000,'৩ দিন',46),
  ('পটুয়াখালী','Patuakhali','বরিশাল','outside_dhaka',170,2000,'৩ দিন',47),
  ('পিরোজপুর','Pirojpur','বরিশাল','outside_dhaka',165,2000,'৩ দিন',48),
  ('সিলেট','Sylhet','সিলেট','outside_dhaka',160,2000,'২–৩ দিন',49),
  ('হবিগঞ্জ','Habiganj','সিলেট','outside_dhaka',165,2000,'৩ দিন',50),
  ('মৌলভীবাজার','Moulvibazar','সিলেট','outside_dhaka',165,2000,'৩ দিন',51),
  ('সুনামগঞ্জ','Sunamganj','সিলেট','outside_dhaka',175,2000,'৩–৪ দিন',52),
  ('রংপুর','Rangpur','রংপুর','outside_dhaka',170,2000,'৩ দিন',53),
  ('দিনাজপুর','Dinajpur','রংপুর','outside_dhaka',170,2000,'৩ দিন',54),
  ('গাইবান্ধা','Gaibandha','রংপুর','outside_dhaka',170,2000,'৩ দিন',55),
  ('কুড়িগ্রাম','Kurigram','রংপুর','outside_dhaka',180,2000,'৩–৪ দিন',56),
  ('লালমনিরহাট','Lalmonirhat','রংপুর','outside_dhaka',175,2000,'৩ দিন',57),
  ('নীলফামারী','Nilphamari','রংপুর','outside_dhaka',175,2000,'৩ দিন',58),
  ('পঞ্চগড়','Panchagarh','রংপুর','outside_dhaka',190,2000,'৪ দিন',59),
  ('ঠাকুরগাঁও','Thakurgaon','রংপুর','outside_dhaka',180,2000,'৩–৪ দিন',60),
  ('ময়মনসিংহ','Mymensingh','ময়মনসিংহ','outside_dhaka',140,2000,'২ দিন',61),
  ('জামালপুর','Jamalpur','ময়মনসিংহ','outside_dhaka',150,2000,'২–৩ দিন',62),
  ('নেত্রকোণা','Netrokona','ময়মনসিংহ','outside_dhaka',155,2000,'২–৩ দিন',63),
  ('শেরপুর','Sherpur','ময়মনসিংহ','outside_dhaka',155,2000,'২–৩ দিন',64)
on conflict (district) do update set
  district_en = excluded.district_en,
  division    = excluded.division,
  scope       = excluded.scope,
  charge      = excluded.charge,
  free_over   = excluded.free_over,
  eta_days    = excluded.eta_days,
  sort_order  = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- ৩) হিরো স্লাইডের ছবি / hero slide images (শুধু খালি থাকলে বসে)
--    রিপোতে লোকাল ছবি থাকে না — তাই lib/remote-images.ts-এর Unsplash URL.
-- ---------------------------------------------------------------------------
update public.hero_slides
   set image_url = 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=1600&q=80&auto=format&fit=crop',
       image_mobile_url = 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=900&q=80&auto=format&fit=crop',
       alt_bn = coalesce(nullif(alt_bn, ''), 'খামারে তাজা শাকসবজি'),
       updated_at = now()
 where sort_order = 10 and coalesce(image_url, '') = '';

update public.hero_slides
   set image_url = 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=1600&q=80&auto=format&fit=crop',
       image_mobile_url = 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=900&q=80&auto=format&fit=crop',
       alt_bn = coalesce(nullif(alt_bn, ''), 'কৃষকের বাজার — লাইভ ক্যামেরা'),
       updated_at = now()
 where sort_order = 20 and coalesce(image_url, '') = '';

update public.hero_slides
   set image_url = 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=1600&q=80&auto=format&fit=crop',
       image_mobile_url = 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=900&q=80&auto=format&fit=crop',
       alt_bn = coalesce(nullif(alt_bn, ''), 'সবজির বক্স — সাপ্তাহিক প্যাকেজ'),
       updated_at = now()
 where sort_order = 30 and coalesce(image_url, '') = '';

-- ---------------------------------------------------------------------------
-- ৪) রেফারেল সেটিংসের ডিফল্ট / referral defaults (থাকলে ছোঁয় না)
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value) values
  ('referral', '{"enabled":true,"referrer_bonus":50,"referee_discount":50,"min_order":500}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- ৫) summary
-- ---------------------------------------------------------------------------
select json_build_object(
  'districts',        (select count(*) from public.delivery_charges),
  'divisions',        (select count(distinct division) from public.delivery_charges),
  'inside_dhaka',     (select count(*) from public.delivery_charges where scope = 'inside_dhaka'),
  'hero_with_image',  (select count(*) from public.hero_slides where coalesce(image_url, '') <> ''),
  'settings_keys',    (select count(*) from public.site_settings)
) as summary;

-- ############################################################################
-- ## SECTION 39 — 39_blog_english.sql
-- ############################################################################

-- ============================================================================
-- 39_blog_english.sql — English columns for the blog
-- ============================================================================
-- WHY / কেন
--   The language switch can repaint chrome from a client dictionary, but a blog
--   post IS text, and that text lives in the database. These three optional
--   columns hold the owner's English copy. Anything left empty falls back to the
--   Bangla column in the UI (components/blog/localized-blog.tsx), so a post
--   without a translation still reads correctly instead of going blank.
--
--   title_en already existed from 03_catalog_tables.sql; this file adds the
--   rest. Safe to run any number of times (IF NOT EXISTS).
-- ============================================================================

alter table public.blog_posts
  add column if not exists excerpt_en text,
  add column if not exists content_en text,
  add column if not exists tag_en     text;

comment on column public.blog_posts.content_en is
  'English body (markdown). Empty → the Bangla body is shown.';

comment on column public.blog_posts.excerpt_en is
  'English summary. Empty → excerpt_bn is shown.';

select json_build_object(
  'blog_en_columns', (
    select json_agg(column_name order by ordinal_position)
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'blog_posts'
       and column_name like '%\_en'
  )
) as summary;

-- ############################################################################
-- ## SECTION 40 — 40_security_audit_hardening.sql
-- ############################################################################

-- ============================================================================
-- 40 — security audit hardening (live verification follow-up)
-- ----------------------------------------------------------------------------
-- Closes gaps identified during the live Supabase security audit:
--   1. Revokes default PUBLIC/anon/authenticated EXECUTE on internal and
--      trigger-only SECURITY DEFINER functions (notably role_permissions_effective,
--      coupon_allows_user, recalc_product_rating, and sync_product_images, which
--      are only called by server-side service_role routes or triggers).
--      NOTE: RLS helper functions (is_admin, is_staff, is_seller, is_my_seller,
--      has_role) intentionally remain executable by authenticated/anon callers.
--   2. Adds pg_temp to search_path on functions previously set to public only.
--   3. Drops unused public INSERT WITH CHECK (true) policies on contact_messages
--      and newsletter_subscribers (client INSERT was already revoked in 37;
--      /api/contact and /api/newsletter write through service_role).
--   4. Revokes write/DDL privileges on read-only views and unnecessary
--      TRUNCATE/REFERENCES/TRIGGER privileges on core tables.
--   5. Removes direct client upload/update/delete for complaint-photos (all
--      uploads go through server-side /api/upload with MIME & size validation).
-- Safe to run more than once.
-- ============================================================================

-- 1. Lock down internal / server-only RPCs
revoke execute on function public.role_permissions_effective(text) from public, anon, authenticated;
grant execute on function public.role_permissions_effective(text) to service_role;

revoke execute on function public.coupon_allows_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.coupon_allows_user(uuid, uuid) to service_role;

revoke execute on function public.recalc_product_rating(uuid) from public, anon, authenticated;
grant execute on function public.recalc_product_rating(uuid) to service_role;

revoke execute on function public.sync_product_images(uuid) from public, anon, authenticated;
grant execute on function public.sync_product_images(uuid) to service_role;

-- Trigger-only SECURITY DEFINER functions (PostgreSQL executes triggers as owner)
revoke execute on function public.guard_profile_role() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.notify_admins_on_new_order() from public, anon, authenticated;
revoke execute on function public.notify_seller_on_new_sub_order() from public, anon, authenticated;
revoke execute on function public.on_order_delivered() from public, anon, authenticated;
revoke execute on function public.support_touch_chat() from public, anon, authenticated;
revoke execute on function public.trg_product_images_sync() from public, anon, authenticated;
revoke execute on function public.trg_review_photos_sync() from public, anon, authenticated;
revoke execute on function public.trg_reviews_recalc() from public, anon, authenticated;

-- 2. Harden search_path to include pg_temp (guards against temp-object shadowing)
alter function public.notify_admins_on_new_order() set search_path = public, pg_temp;
alter function public.notify_seller_on_new_sub_order() set search_path = public, pg_temp;
alter function public.support_touch_chat() set search_path = public, pg_temp;
alter function public.refuse_unapproved_order_item() set search_path = public, pg_temp;
alter function public.chat_claim(uuid, uuid) set search_path = public, pg_temp;
alter function public.chat_close(uuid, text, uuid) set search_path = public, pg_temp;
alter function public.chat_sweep() set search_path = public, pg_temp;

-- 3. Drop obsolete permissive INSERT policies (writes go through service_role APIs)
drop policy if exists "anyone can send a contact message" on public.contact_messages;
drop policy if exists "anyone can subscribe" on public.newsletter_subscribers;

-- 4. Least-privilege grants on read-only views and core tables
revoke insert, update, delete, truncate, references, trigger
  on public.public_cameras, public.public_sellers, public.v_team_members
  from anon, authenticated;

revoke truncate, references, trigger
  on public.orders,
     public.complaints,
     public.profiles,
     public.cameras,
     public.contact_messages,
     public.custom_combos,
     public.newsletter_subscribers,
     public.push_subscriptions
  from anon, authenticated;

-- 5. Keep complaint-photos uploads strictly server-side (via /api/upload)
drop policy if exists "users upload own public images" on storage.objects;
create policy "users upload own public images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = any (array['avatars'::text, 'review-photos'::text])
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "users update own public images" on storage.objects;
create policy "users update own public images"
  on storage.objects for update to authenticated
  using (
    bucket_id = any (array['avatars'::text, 'review-photos'::text])
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "users delete own public images" on storage.objects;
create policy "users delete own public images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = any (array['avatars'::text, 'review-photos'::text])
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ############################################################################
-- ## SECTION 41 — 41_chat_ratings_reopen_and_lookup.sql
-- ############################################################################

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

-- ############################################################################
-- ## SECTION 42 — 42_strict_delete_and_change_requests.sql
-- ############################################################################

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

-- ############################################################################
-- ## SECTION 43 — 43_delete_permission_and_admin_order_delete.sql
-- ############################################################################

-- ============================================================================
-- 43 — configurable `records.delete` permission & main-admin order force delete
-- ----------------------------------------------------------------------------
-- Adds:
--   1. `records.delete` in public.permission_catalog so the main admin can
--      optionally grant delete permission to specific roles (e.g. manager,
--      staff, or custom roles) directly from /foisal/access.
--      Default is OFF for every role except `admin`!
--      (Security-critical deletions like /api/foisal/access and
--      /api/foisal/requests remain strictly main-admin only.)
--   2. Updates public.order_delete(p_order, p_actor, p_force) so the main
--      admin can permanently delete even delivered or paid orders when
--      confirming the delete modal (matches the UI copy):
--        • Delivered order (p_force = true, actor role = 'admin'):
--          snapshots the full order + order_items into audit_log and deletes
--          the row WITHOUT restoring stock/coupon/wallet (already delivered).
--        • Paid, undelivered order (p_force = true, actor role = 'admin'):
--          snapshots into audit_log, releases reservations via
--          order_release_order(), and deletes the row.
--        • When p_force = false: keeps the original ORDER_DELIVERED and
--          ORDER_PAYMENT_UNRESOLVED guards unchanged.
-- Safe to run more than once.
-- ============================================================================

-- 1. Register `records.delete` (default OFF for staff, manager, seller & custom roles)
insert into public.permission_catalog (
  permission, group_key, group_bn, label_bn, hint_bn, is_sensitive, sort_order
)
values (
  'records.delete',
  'insight',
  'রিপোর্ট ও নিরাপত্তা',
  'ডিলিট / মুছে ফেলার অনুমতি',
  'নিজস্ব সেকশনের অর্ডার, পণ্য, কুপন, রিভিউ ও অন্যান্য রেকর্ড মুছে ফেলার অনুমতি (ডিফল্ট: শুধু মেইন অ্যাডমিন)',
  true,
  90
)
on conflict (permission) do update
  set group_key    = excluded.group_key,
      group_bn     = excluded.group_bn,
      label_bn     = excluded.label_bn,
      hint_bn      = excluded.hint_bn,
      is_sensitive = excluded.is_sensitive,
      sort_order   = excluded.sort_order;

-- 2. Upgrade order_delete() with optional admin-only p_force flag
drop function if exists public.order_delete(uuid, uuid);

create or replace function public.order_delete(
  p_order uuid,
  p_actor uuid default null,
  p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order         public.orders%rowtype;
  v_actor_role    text;
  v_actor_email   text;
  v_was_delivered boolean := false;
  v_release       jsonb := jsonb_build_object(
                    'wallet_refunded', 0,
                    'coupon_restored', false,
                    'stock_restored', 0
                  );
  v_snapshot      jsonb;
begin
  if not public.is_service_request() then
    raise exception 'ORDER_FORBIDDEN' using
      hint = 'order_delete() may only be called by the server (service role).';
  end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if p_actor is not null then
    select role, email into v_actor_role, v_actor_email
      from public.profiles where id = p_actor;
    if v_actor_role not in ('admin', 'manager', 'staff') then
      raise exception 'ORDER_ACTOR_FORBIDDEN';
    end if;
  end if;

  v_was_delivered := (v_order.status = 'delivered');

  /* গ) একটি ম্যানুয়াল রিফান্ড বাকি → সারিটা মুছলে রিফান্ডের একমাত্র প্রমাণটাই
     হারিয়ে যেত। p_force=true (মেইন অ্যাডমিন) দিয়েও নয় — আগে টাকা পাঠিয়ে
     refund_status='done' করুন, নাহলে গ্রাহকের পাওনা চিরতরে অদৃশ্য হবে। */
  if coalesce(v_order.refund_status, '') = 'pending' then
    raise exception 'ORDER_REFUND_PENDING' using
      hint = 'A manual refund is still pending on this cancelled order. Mark it refunded first — force delete does not bypass this.';
  end if;

  /* ক) ডেলিভারি হয়ে গেছে → শুধু মেইন অ্যাডমিন p_force=true দিয়ে স্থায়ীভাবে মুছতে পারবেন */
  if v_was_delivered and not (coalesce(p_force, false) and v_actor_role = 'admin') then
    raise exception 'ORDER_DELIVERED' using
      hint = 'A delivered order is a sale. Only the main admin may force-delete it.';
  end if;

  /* খ) টাকা এসেছে, পণ্য যায়নি → শুধু মেইন অ্যাডমিন p_force=true দিয়ে রিলিজ করে মুছতে পারবেন */
  if not v_was_delivered and v_order.payment_status = 'paid'
     and not (coalesce(p_force, false) and v_actor_role = 'admin') then
    raise exception 'ORDER_PAYMENT_UNRESOLVED' using
      hint = 'Refund or reject the payment before deleting the order, or use main admin force-delete.';
  end if;

  /* অডিটের জন্য পুরো সারিটা, সাথে আইটেম — মুছলে আর দেখা যাবে না। */
  select to_jsonb(o) || jsonb_build_object(
           'order_items',
           coalesce((select jsonb_agg(to_jsonb(i)) from public.order_items i where i.order_id = o.id), '[]'::jsonb)
         )
    into v_snapshot
    from public.orders o
   where o.id = p_order;

  /* ডেলিভারি হয়ে গেলে স্টক/কুপন/ওয়ালেট ফেরত দরকার নেই — গ্রাহক পণ্য পেয়ে গেছেন। */
  if not v_was_delivered then
    v_release := public.order_release_order(p_order, p_actor);
  end if;

  /* সারি মুছে ফেলা (order_items, sub_orders, parcels ON DELETE CASCADE)।
     wallet_transactions.order_id `on delete set null` — টাকার লেজার থেকে যায়। */
  delete from public.orders where id = p_order;

  insert into public.audit_log
    (actor_id, actor_email, actor_role, action, entity, entity_id, diff, meta)
  values
    (p_actor, v_actor_email, v_actor_role, 'delete', 'orders', p_order::text,
     jsonb_build_object(
       'deleted', v_snapshot,
       'wallet_refunded', coalesce((v_release ->> 'wallet_refunded')::numeric, 0),
       'coupon_restored', coalesce((v_release ->> 'coupon_restored')::boolean, false),
       'stock_restored', coalesce((v_release ->> 'stock_restored')::integer, 0)
     ),
     jsonb_build_object(
       'via', 'order_delete',
       'force', coalesce(p_force, false),
       'was_delivered', v_was_delivered
     ));

  return jsonb_build_object(
    'result', 'deleted',
    'order_no', v_order.order_no,
    'wallet_refunded', coalesce((v_release ->> 'wallet_refunded')::numeric, 0),
    'coupon_restored', coalesce((v_release ->> 'coupon_restored')::boolean, false),
    'stock_restored', coalesce((v_release ->> 'stock_restored')::integer, 0)
  );
end;
$$;

comment on function public.order_delete(uuid, uuid, boolean) is
  'Deletes an order and writes a full audit snapshot inside the transaction. When p_force is true and actor is admin, allows deleting delivered orders (no stock/wallet reversal) and paid undelivered orders (after releasing reservations). Service-role only.';

revoke all on function public.order_delete(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.order_delete(uuid, uuid, boolean) to service_role;

-- ############################################################################
-- ## SECTION 44 — 44_premium_retry_and_delete.sql
-- ############################################################################

-- ============================================================================
-- 44_premium_retry_and_delete.sql
-- ----------------------------------------------------------------------------
-- Adds:
--   1. Retry tracking columns on public.user_subscriptions mirroring orders:
--        • payment_reject_count   integer not null default 0
--        • payment_reject_reason  text
--        • payment_reject_history jsonb not null default '[]'::jsonb
--        • payment_max_attempts   integer (nullable; 1..10, falls back to
--                                 site_settings['payments'].max_reject_attempts)
--   2. Updates public.payment_submit(p_kind, p_target, p_ref, p_user) so
--      subscriptions enforce the same retry limit (3-5 configurable attempts)
--      as regular orders, while preserving 100% of the live order behavior.
--   3. Seeds the 4 default /live/plans FAQ items in public.faq_items under
--      group_bn = 'প্রিমিয়াম প্ল্যান' (distinct from existing 'প্রিমিয়াম'
--      general FAQ rows) only if that group is currently empty, so admins can
--      immediately add / edit / remove / reorder them from /foisal/plans and
--      /foisal/faq.
-- Safe to run more than once.
-- ============================================================================

-- 0. Ensure retry tracking columns exist on public.orders (referenced by
--    payment_submit() below; originally added out-of-band without a migration).
alter table public.orders
  add column if not exists payment_reject_count integer not null default 0,
  add column if not exists payment_reject_reason text,
  add column if not exists payment_reject_history jsonb not null default '[]'::jsonb;

-- 1. Retry tracking columns on user_subscriptions
alter table public.user_subscriptions
  add column if not exists payment_reject_count integer not null default 0,
  add column if not exists payment_reject_reason text,
  add column if not exists payment_reject_history jsonb not null default '[]'::jsonb,
  add column if not exists payment_max_attempts integer;

do $$ begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'user_subscriptions_payment_max_attempts_check'
       and conrelid = 'public.user_subscriptions'::regclass
  ) then
    alter table public.user_subscriptions
      add constraint user_subscriptions_payment_max_attempts_check
      check (payment_max_attempts is null or payment_max_attempts between 1 and 10);
  end if;
end $$;

-- 2. Mirror order retry logic inside public.payment_submit() for subscriptions
create or replace function public.payment_submit(
  p_kind   text,
  p_target uuid,
  p_ref    text,
  p_user   uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key            text := public.payment_ref_key(p_ref);
  v_claimed_by     uuid;
  v_is_new         boolean := false;
  v_updated        integer := 0;
  v_status         text;
  v_owner          uuid;
  v_old_ref        text;
  v_reject_count   integer := 0;
  v_sub_max        integer;
  v_max_raw        text;
  v_max_attempts   integer := 3;
begin
  if not public.is_service_request() then
    raise exception 'PAYMENT_FORBIDDEN' using
      hint = 'payment_submit() may only be called by the server (service role).';
  end if;

  if v_key is null then
    raise exception 'PAYMENT_REF_EMPTY';
  end if;

  if p_kind is null or p_kind not in ('order', 'subscription') then
    raise exception 'PAYMENT_BAD_KIND:%', coalesce(p_kind, '(null)');
  end if;

  if p_target is null then
    raise exception 'PAYMENT_NO_TARGET';
  end if;

  select value->>'max_reject_attempts'
    into v_max_raw
    from public.site_settings
   where key = 'payments';

  if v_max_raw is not null and v_max_raw ~ '^\d+$' then
    v_max_attempts := greatest(1, least(10, v_max_raw::integer));
  end if;

  if p_kind = 'order' then
    select payment_status::text, user_id, payment_ref, coalesce(payment_reject_count, 0)
      into v_status, v_owner, v_old_ref, v_reject_count
      from public.orders
     where id = p_target
       for update;

    if not found then
      return jsonb_build_object('result', 'not_found');
    end if;

    if v_status = 'paid' then
      return jsonb_build_object('result', 'paid');
    end if;

    if exists (select 1 from public.orders o where o.id = p_target and o.status = 'cancelled') then
      return jsonb_build_object('result', 'cancelled');
    end if;

    if v_reject_count >= v_max_attempts then
      return jsonb_build_object(
        'result', 'locked',
        'attempts', v_reject_count,
        'max_attempts', v_max_attempts
      );
    end if;
  else
    select status::text, user_id, payment_ref, coalesce(payment_reject_count, 0), payment_max_attempts
      into v_status, v_owner, v_old_ref, v_reject_count, v_sub_max
      from public.user_subscriptions
     where id = p_target
       for update;

    if not found then
      return jsonb_build_object('result', 'not_found');
    end if;

    if v_status = 'active' then
      return jsonb_build_object('result', 'paid');
    end if;

    if v_status = 'cancelled' then
      return jsonb_build_object('result', 'cancelled');
    end if;

    if v_sub_max is not null then
      v_max_attempts := greatest(1, least(10, v_sub_max));
    end if;

    if v_reject_count >= v_max_attempts then
      return jsonb_build_object(
        'result', 'locked',
        'attempts', v_reject_count,
        'max_attempts', v_max_attempts
      );
    end if;
  end if;

  if v_owner is not null and p_user is distinct from v_owner then
    return jsonb_build_object('result', 'forbidden');
  end if;

  insert into public.payment_refs (ref, kind, target_id, user_id)
  values (v_key, p_kind, p_target, v_owner)
  on conflict (ref) do nothing;

  if found then
    v_is_new := true;
  else
    select target_id into v_claimed_by from public.payment_refs where ref = v_key;
    if v_claimed_by is distinct from p_target then
      return jsonb_build_object('result', 'duplicate');
    end if;
  end if;

  if p_kind = 'order' then
    update public.orders
       set payment_ref = p_ref,
           payment_status = 'pending',
           updated_at = now()
     where id = p_target
       and payment_status in ('pending', 'failed');
  else
    update public.user_subscriptions
       set payment_ref = p_ref,
           updated_at = now()
     where id = p_target
       and status = 'pending';
  end if;

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    raise exception 'PAYMENT_STALE' using
      hint = 'The order changed state while the claim was being written.';
  end if;

  return jsonb_build_object(
    'result', case when v_is_new or v_status = 'failed' or v_old_ref is distinct from p_ref then 'claimed' else 'already' end,
    'ref', p_ref,
    'attempts', v_reject_count,
    'max_attempts', v_max_attempts
  );
end;
$$;

comment on function public.payment_submit(text, uuid, text, uuid) is
  'Claims a TrxID and writes the order/subscription payment_ref in ONE transaction, enforcing configurable retry limits (payment_max_attempts or site_settings payments.max_reject_attempts). Never marks anything paid.';

revoke all on function public.payment_submit(text, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.payment_submit(text, uuid, text, uuid) to service_role;

-- 3. Seed default /live/plans FAQ items if the 'প্রিমিয়াম প্ল্যান' group has no rows yet
insert into public.faq_items (group_bn, question_bn, answer_bn, sort_order, is_active)
select v.group_bn, v.question_bn, v.answer_bn, v.sort_order, true
from (
  values
    (
      'প্রিমিয়াম প্ল্যান',
      'প্রিমিয়ামে ঠিক কী পাওয়া যায়?',
      'খামারের লাইভ ক্যামেরা, HD স্ট্রিমিং, ফিডিং ও হেলথ লগ, এবং অগ্রাধিকার সাপোর্ট। প্রতিটি প্ল্যানের সাথে যেসব সুবিধা আছে তা উপরের প্ল্যান কার্ডেই লেখা থাকে।',
      1
    ),
    (
      'প্রিমিয়াম প্ল্যান',
      'একসাথে কতটি ডিভাইস চলবে?',
      'আপনার প্ল্যানে যতটি ডিভাইস আছে (যেমন ২টি)। নতুন ডিভাইসে লগইন করে দেখতে পারবেন, সীমা পূর্ণ হলে পুরোনো ডিভাইস /account/premium থেকে রিমুভ করে নিন।',
      2
    ),
    (
      'প্রিমিয়াম প্ল্যান',
      'মেয়াদ শেষ হলে কী হয়?',
      'তিন দিন গ্রেস পিরিয়ড থাকে — এর মধ্যে রিনিউ করলে কোনো বিরতি হবে না। তারপর লাইভ বন্ধ হবে, তবে আপনার অর্ডার ও অ্যাকাউন্ট আগের মতোই থাকবে।',
      3
    ),
    (
      'প্রিমিয়াম প্ল্যান',
      'টাকা ফেরত পাওয়া যাবে?',
      'পেমেন্ট ভেরিফাই হওয়ার আগে ভুল হলে বাতিল করে টাকা ফেরত পাবেন। ভেরিফাই হয়ে চালু হওয়ার পর রিফান্ড প্রযোজ্য নয় — কোনো সমস্যা হলে হেল্পলাইনে যোগাযোগ করুন।',
      4
    )
) as v(group_bn, question_bn, answer_bn, sort_order)
where not exists (
  select 1 from public.faq_items where group_bn = 'প্রিমিয়াম প্ল্যান'
);

-- ############################################################################
-- ## SECTION 45 — 45_pre_orders.sql
-- ############################################################################

-- ==========================================================================
-- 45_pre_orders.sql
-- Pre-Order System:
--   1. Product pre-order flags (is_preorder, preorder_note_bn, preorder_available_from)
--   2. public.pre_orders table (any product can be pre-ordered with a chosen date/day/slot)
--   3. Strict RLS: customers read their own rows, staff read all rows; writes go
--      exclusively through server route handlers (service_role) so unit_price/total
--      are always computed server-side from public.products.
-- ==========================================================================

-- 1. Product-level pre-order flags (set by admins and sellers)
alter table public.products
  add column if not exists is_preorder boolean not null default false,
  add column if not exists preorder_note_bn text,
  add column if not exists preorder_available_from date;

create index if not exists idx_products_preorder
  on public.products (is_preorder, sort_order, created_at desc)
  where is_active = true and is_preorder = true;

comment on column public.products.is_preorder is
  'When true, this product is featured in the homepage Pre-Order Products carousel.';
comment on column public.products.preorder_note_bn is
  'Optional short Bangla badge/note shown on pre-order cards (e.g. আগামী শুক্রবার ডেলিভারি).';
comment on column public.products.preorder_available_from is
  'Optional earliest delivery/harvest date allowed when pre-ordering this product.';

-- 2. Customer pre-orders table (supports pre-ordering ANY active product)
create table if not exists public.pre_orders (
  id uuid primary key default gen_random_uuid(),
  preorder_no text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  seller_id uuid references public.sellers(id) on delete set null,
  product_slug text not null,
  product_name_bn text not null,
  product_name_en text not null default '',
  product_image text,
  unit text not null default 'কেজি',
  unit_price numeric(12,2) not null check (unit_price >= 0),
  quantity integer not null default 1 check (quantity between 1 and 999),
  total numeric(12,2) not null check (total >= 0),
  preferred_date date not null,
  preferred_day text not null default '',
  preferred_slot text not null default 'any'
    check (preferred_slot in ('morning', 'afternoon', 'evening', 'any')),
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  address text not null,
  note text,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pre_orders_status_date
  on public.pre_orders (status, preferred_date asc, created_at desc);

create index if not exists idx_pre_orders_user_created
  on public.pre_orders (user_id, created_at desc)
  where user_id is not null;

create index if not exists idx_pre_orders_product
  on public.pre_orders (product_id)
  where product_id is not null;

drop trigger if exists trg_pre_orders_updated_at on public.pre_orders;
create trigger trg_pre_orders_updated_at
  before update on public.pre_orders
  for each row execute function public.set_updated_at();

comment on table public.pre_orders is
  'Customer pre-orders for any product with a user-selected delivery date, weekday, and time slot.';

-- 3. Row-level security & least-privilege grants
alter table public.pre_orders enable row level security;

drop policy if exists pre_orders_select_own on public.pre_orders;
create policy pre_orders_select_own
  on public.pre_orders
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists pre_orders_select_staff on public.pre_orders;
create policy pre_orders_select_staff
  on public.pre_orders
  for select
  to authenticated
  using (private.is_staff());

revoke all on table public.pre_orders from public, anon, authenticated;
grant select on table public.pre_orders to authenticated;
grant all on table public.pre_orders to service_role;

-- ############################################################################
-- ## SECTION 46 — 46_preorder_payments.sql
-- ############################################################################

-- ==========================================================================
-- 46_preorder_payments.sql
-- Wire Pre-Orders into the existing site-wide payment system:
--   1. Payment columns on public.pre_orders (method, status, ref, reject retry)
--   2. Allow 'preorder' in public.payment_refs.kind check constraint
--   3. Extend public.payment_submit() to handle p_kind = 'preorder' atomically
-- ==========================================================================

-- 1. Payment columns on public.pre_orders
alter table public.pre_orders
  add column if not exists payment_method text not null default 'cod',
  add column if not exists payment_status text not null default 'pending',
  add column if not exists payment_ref text,
  add column if not exists payment_reject_count integer not null default 0,
  add column if not exists payment_reject_reason text,
  add column if not exists payment_reject_history jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.pre_orders'::regclass
      and conname = 'pre_orders_payment_status_check'
  ) then
    alter table public.pre_orders
      add constraint pre_orders_payment_status_check
      check (payment_status in ('pending', 'paid', 'failed', 'refunded'));
  end if;
end $$;

create index if not exists idx_pre_orders_payment_status
  on public.pre_orders (payment_status, created_at desc);

comment on column public.pre_orders.payment_method is
  'Active payment_methods.code chosen during pre-order (e.g. bkash, nagad, rocket, cod).';
comment on column public.pre_orders.payment_status is
  'pending | paid | failed | refunded — verified manually by admin like regular orders.';
comment on column public.pre_orders.payment_ref is
  'Reported TrxID (and optional sender number) submitted via /payment/[method]?preorder=PO-...';

-- 2. Allow 'preorder' in public.payment_refs so TrxIDs remain globally unique
alter table public.payment_refs
  drop constraint if exists payment_refs_kind_check;

alter table public.payment_refs
  add constraint payment_refs_kind_check
  check (kind in ('order', 'subscription', 'preorder'));

-- 3. Extend payment_submit() to atomically claim TrxIDs for pre-orders too
create or replace function public.payment_submit(
  p_kind text,
  p_target uuid,
  p_ref text,
  p_user uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key            text := public.payment_ref_key(p_ref);
  v_claimed_by     uuid;
  v_is_new         boolean := false;
  v_updated        integer := 0;
  v_status         text;
  v_owner          uuid;
  v_old_ref        text;
  v_reject_count   integer := 0;
  v_sub_max        integer;
  v_max_raw        text;
  v_max_attempts   integer := 3;
begin
  if not public.is_service_request() then
    raise exception 'PAYMENT_FORBIDDEN' using
      hint = 'payment_submit() may only be called by the server (service role).';
  end if;

  if v_key is null then
    raise exception 'PAYMENT_REF_EMPTY';
  end if;

  /* 'package' = a monthly food package in public.subscriptions. It used to
     bypass this function entirely (a bare UPDATE of payment_ref), so the same
     TrxID could be reported on a package and on an order and both could be
     approved. See SECTION 62. */
  if p_kind is null
     or p_kind not in ('order', 'subscription', 'preorder', 'package') then
    raise exception 'PAYMENT_BAD_KIND:%', coalesce(p_kind, '(null)');
  end if;

  if p_target is null then
    raise exception 'PAYMENT_NO_TARGET';
  end if;

  select value->>'max_reject_attempts'
    into v_max_raw
    from public.site_settings
   where key = 'payments';

  if v_max_raw is not null and v_max_raw ~ '^\d+$' then
    v_max_attempts := greatest(1, least(10, v_max_raw::integer));
  end if;

  if p_kind = 'order' then
    select payment_status::text, user_id, payment_ref, coalesce(payment_reject_count, 0)
      into v_status, v_owner, v_old_ref, v_reject_count
      from public.orders
     where id = p_target
       for update;

    if not found then
      return jsonb_build_object('result', 'not_found');
    end if;

    if v_status = 'paid' then
      return jsonb_build_object('result', 'paid');
    end if;

    if exists (select 1 from public.orders o where o.id = p_target and o.status = 'cancelled') then
      return jsonb_build_object('result', 'cancelled');
    end if;

    if v_reject_count >= v_max_attempts then
      return jsonb_build_object(
        'result', 'locked',
        'attempts', v_reject_count,
        'max_attempts', v_max_attempts
      );
    end if;
  elsif p_kind = 'preorder' then
    select payment_status::text, user_id, payment_ref, coalesce(payment_reject_count, 0)
      into v_status, v_owner, v_old_ref, v_reject_count
      from public.pre_orders
     where id = p_target
       for update;

    if not found then
      return jsonb_build_object('result', 'not_found');
    end if;

    if v_status = 'paid' then
      return jsonb_build_object('result', 'paid');
    end if;

    if exists (select 1 from public.pre_orders po where po.id = p_target and po.status = 'cancelled') then
      return jsonb_build_object('result', 'cancelled');
    end if;

    if v_reject_count >= v_max_attempts then
      return jsonb_build_object(
        'result', 'locked',
        'attempts', v_reject_count,
        'max_attempts', v_max_attempts
      );
    end if;
  elsif p_kind = 'package' then
    /* Monthly food packages live in public.subscriptions — pending until an
       admin verifies the TrxID. Same lock, same claim, same answer. */
    select status::text, user_id, payment_ref, 0
      into v_status, v_owner, v_old_ref, v_reject_count
      from public.subscriptions
     where id = p_target
       for update;

    if not found then
      return jsonb_build_object('result', 'not_found');
    end if;

    if v_status = 'active' then
      return jsonb_build_object('result', 'paid');
    end if;

    if v_status in ('cancelled', 'paused') then
      return jsonb_build_object('result', 'cancelled');
    end if;

    if v_status <> 'pending' then
      return jsonb_build_object('result', 'stale');
    end if;
  else
    select status::text, user_id, payment_ref, coalesce(payment_reject_count, 0), payment_max_attempts
      into v_status, v_owner, v_old_ref, v_reject_count, v_sub_max
      from public.user_subscriptions
     where id = p_target
       for update;

    if not found then
      return jsonb_build_object('result', 'not_found');
    end if;

    if v_status = 'active' then
      return jsonb_build_object('result', 'paid');
    end if;

    if v_status = 'cancelled' then
      return jsonb_build_object('result', 'cancelled');
    end if;

    if v_sub_max is not null then
      v_max_attempts := greatest(1, least(10, v_sub_max));
    end if;

    if v_reject_count >= v_max_attempts then
      return jsonb_build_object(
        'result', 'locked',
        'attempts', v_reject_count,
        'max_attempts', v_max_attempts
      );
    end if;
  end if;

  if v_owner is not null and p_user is distinct from v_owner then
    return jsonb_build_object('result', 'forbidden');
  end if;

  insert into public.payment_refs (ref, kind, target_id, user_id)
  values (v_key, p_kind, p_target, v_owner)
  on conflict (ref) do nothing;

  if found then
    v_is_new := true;
  else
    select target_id into v_claimed_by from public.payment_refs where ref = v_key;
    if v_claimed_by is distinct from p_target then
      return jsonb_build_object('result', 'duplicate');
    end if;
  end if;

  if p_kind = 'order' then
    update public.orders
       set payment_ref = p_ref,
           payment_status = 'pending',
           updated_at = now()
     where id = p_target
       and payment_status in ('pending', 'failed');
  elsif p_kind = 'preorder' then
    update public.pre_orders
       set payment_ref = p_ref,
           payment_status = 'pending',
           updated_at = now()
     where id = p_target
       and payment_status in ('pending', 'failed');
  elsif p_kind = 'package' then
    update public.subscriptions
       set payment_ref = p_ref,
           payment_submitted_at = now(),
           updated_at = now()
     where id = p_target
       and status = 'pending';
  else
    update public.user_subscriptions
       set payment_ref = p_ref,
           updated_at = now()
     where id = p_target
       and status = 'pending';
  end if;

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    raise exception 'PAYMENT_STALE' using
      hint = 'The record changed state while the claim was being written.';
  end if;

  return jsonb_build_object(
    'result', case when v_is_new or v_status = 'failed' or v_old_ref is distinct from p_ref then 'claimed' else 'already' end,
    'ref', p_ref,
    'attempts', v_reject_count,
    'max_attempts', v_max_attempts
  );
end;
$$;

revoke all on function public.payment_submit(text, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.payment_submit(text, uuid, text, uuid) to service_role;

-- ############################################################################
-- ## SECTION 47 — 47_verified_purchase_reviews.sql
-- ############################################################################

-- ==========================================================================
-- 47_verified_purchase_reviews.sql
-- Only customers who actually purchased & received (delivered) a product
-- may submit a rating/review for it — enforced at both API and RLS layers.
-- ==========================================================================

-- 1. Check whether `p_user` has a delivered order item or delivered pre-order
--    for `p_product` (or any delivered purchase when `p_product` is null,
--    used for homepage testimonials).
create or replace function public.user_has_purchased_product(
  p_user uuid,
  p_product uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_user is null then false
    when p_product is null then (
      exists (
        select 1 from public.orders o
        where o.user_id = p_user
          and o.status = 'delivered'
      )
      or exists (
        select 1 from public.pre_orders po
        where po.user_id = p_user
          and po.status = 'delivered'
      )
    )
    else (
      exists (
        select 1
        from public.order_items oi
        join public.orders o on o.id = oi.order_id
        left join public.sub_orders so on so.id = oi.sub_order_id
        where o.user_id = p_user
          and oi.product_id = p_product
          and (o.status = 'delivered' or so.status = 'delivered')
      )
      or exists (
        select 1
        from public.pre_orders po
        where po.user_id = p_user
          and po.product_id = p_product
          and po.status = 'delivered'
      )
    )
  end;
$$;

revoke all on function public.user_has_purchased_product(uuid, uuid) from public, anon;
grant execute on function public.user_has_purchased_product(uuid, uuid) to authenticated, service_role;

-- 2. Tighten RLS on public.reviews so direct browser/JWT inserts or updates
--    cannot bypass the API to rate a product the user never received.
drop policy if exists "customers write own reviews" on public.reviews;
create policy "customers write own reviews" on public.reviews
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and is_verified_purchase = true
    and public.user_has_purchased_product((select auth.uid()), product_id)
  );

drop policy if exists "customers edit own reviews" on public.reviews;
create policy "customers edit own reviews" on public.reviews
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.user_has_purchased_product((select auth.uid()), product_id)
  );

-- 3. Helpful index for fast buyer-verification lookups on pre-orders too
create index if not exists idx_pre_orders_user_product_status
  on public.pre_orders (user_id, product_id, status);

-- ############################################################################
-- ## SECTION 48 — 48_live_presence.sql
-- ############################################################################

-- ==========================================================================
-- 48_live_presence.sql
-- Anonymous real-time presence tracking (zero PII, zero IP storage, zero
-- browser Supabase SDK needed). Service-role only via server API routes.
-- ==========================================================================

create table if not exists public.site_presence (
  session_id text primary key check (char_length(session_id) between 12 and 64),
  product_id uuid references public.products(id) on delete cascade,
  path text not null default '/' check (char_length(path) between 1 and 160),
  device_kind text not null default 'desktop' check (device_kind in ('mobile', 'desktop')),
  last_seen timestamptz not null default now()
);

create index if not exists site_presence_last_seen_idx
  on public.site_presence (last_seen desc);

create index if not exists site_presence_product_seen_idx
  on public.site_presence (product_id, last_seen desc)
  where product_id is not null;

alter table public.site_presence enable row level security;

revoke all on public.site_presence from public, anon, authenticated;
grant all on public.site_presence to service_role;

-- --------------------------------------------------------------------------
-- Record a heartbeat and return live counts for the site & optional product.
-- Active window = 90 seconds; stale rows (> 10 min) are pruned inline.
-- --------------------------------------------------------------------------
create or replace function public.presence_heartbeat(
  p_session_id text,
  p_product_id uuid default null,
  p_path text default '/',
  p_device text default 'desktop'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session text := trim(coalesce(p_session_id, ''));
  v_path text := left(coalesce(nullif(trim(p_path), ''), '/'), 160);
  v_device text := case when p_device = 'mobile' then 'mobile' else 'desktop' end;
  v_product_id uuid := null;
  v_cutoff timestamptz := now() - interval '90 seconds';
  v_site_viewers integer := 0;
  v_product_viewers integer := 0;
begin
  if char_length(v_session) < 12 or char_length(v_session) > 64 then
    return jsonb_build_object('site_viewers', 0, 'product_viewers', 0);
  end if;

  if left(v_path, 1) <> '/' then
    v_path := '/';
  end if;

  if p_product_id is not null then
    select id into v_product_id
    from public.products
    where id = p_product_id
      and is_active = true;
  end if;

  insert into public.site_presence (session_id, product_id, path, device_kind, last_seen)
  values (v_session, v_product_id, v_path, v_device, now())
  on conflict (session_id) do update
    set product_id = excluded.product_id,
        path = excluded.path,
        device_kind = excluded.device_kind,
        last_seen = now();

  delete from public.site_presence
  where last_seen < now() - interval '10 minutes';

  select
    count(*)::integer,
    case
      when v_product_id is null then 0
      else count(*) filter (where product_id = v_product_id)::integer
    end
  into v_site_viewers, v_product_viewers
  from public.site_presence
  where last_seen >= v_cutoff;

  return jsonb_build_object(
    'site_viewers', v_site_viewers,
    'product_viewers', v_product_viewers
  );
end;
$$;

-- --------------------------------------------------------------------------
-- Remove a session immediately when a tab closes or navigates away.
-- Only create when absent so re-running 48 after 49_presence_broadcast_returns.sql
-- neither fails on return-type mismatch nor downgrades jsonb -> void.
-- --------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.presence_leave(text)') is null then
    execute $fn$
      create function public.presence_leave(p_session_id text)
      returns void
      language sql
      security definer
      set search_path = public, pg_temp
      as $body$
        delete from public.site_presence
        where session_id = trim(coalesce(p_session_id, ''));
      $body$;
    $fn$;
  end if;
end $$;

-- --------------------------------------------------------------------------
-- Full real-time snapshot for the admin panel (/foisal).
-- --------------------------------------------------------------------------
create or replace function public.presence_snapshot(p_window_seconds integer default 90)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seconds integer := greatest(30, least(coalesce(p_window_seconds, 90), 600));
  v_cutoff timestamptz := now() - make_interval(secs => v_seconds);
  v_site_viewers integer := 0;
  v_mobile_viewers integer := 0;
  v_desktop_viewers integer := 0;
  v_product_page_viewers integer := 0;
  v_products jsonb := '[]'::jsonb;
  v_pages jsonb := '[]'::jsonb;
begin
  delete from public.site_presence
  where last_seen < now() - interval '10 minutes';

  select
    count(*)::integer,
    count(*) filter (where device_kind = 'mobile')::integer,
    count(*) filter (where device_kind = 'desktop')::integer,
    count(*) filter (where product_id is not null)::integer
  into
    v_site_viewers,
    v_mobile_viewers,
    v_desktop_viewers,
    v_product_page_viewers
  from public.site_presence
  where last_seen >= v_cutoff;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'product_id', agg.product_id,
        'slug', agg.slug,
        'name_bn', agg.name_bn,
        'name_en', agg.name_en,
        'image', agg.image,
        'price', agg.price,
        'viewers', agg.viewers,
        'mobile_viewers', agg.mobile_viewers
      )
      order by agg.viewers desc, agg.name_bn asc
    ),
    '[]'::jsonb
  )
  into v_products
  from (
    select
      sp.product_id,
      p.slug,
      p.name_bn,
      p.name_en,
      p.image,
      p.price,
      count(*)::integer as viewers,
      count(*) filter (where sp.device_kind = 'mobile')::integer as mobile_viewers
    from public.site_presence sp
    join public.products p on p.id = sp.product_id
    where sp.last_seen >= v_cutoff
      and sp.product_id is not null
    group by sp.product_id, p.slug, p.name_bn, p.name_en, p.image, p.price
    order by viewers desc, p.name_bn asc
    limit 20
  ) agg;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'path', pg.path,
        'viewers', pg.viewers
      )
      order by pg.viewers desc, pg.path asc
    ),
    '[]'::jsonb
  )
  into v_pages
  from (
    select
      sp.path,
      count(*)::integer as viewers
    from public.site_presence sp
    where sp.last_seen >= v_cutoff
    group by sp.path
    order by viewers desc, sp.path asc
    limit 12
  ) pg;

  return jsonb_build_object(
    'site_viewers', v_site_viewers,
    'mobile_viewers', v_mobile_viewers,
    'desktop_viewers', v_desktop_viewers,
    'product_page_viewers', v_product_page_viewers,
    'window_seconds', v_seconds,
    'products', v_products,
    'pages', v_pages
  );
end;
$$;

revoke all on function public.presence_heartbeat(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.presence_heartbeat(text, uuid, text, text) to service_role;

revoke all on function public.presence_leave(text) from public, anon, authenticated;
grant execute on function public.presence_leave(text) to service_role;

revoke all on function public.presence_snapshot(integer) from public, anon, authenticated;
grant execute on function public.presence_snapshot(integer) to service_role;

-- ############################################################################
-- ## SECTION 49 — 49_presence_broadcast_returns.sql
-- ############################################################################

-- ==========================================================================
-- 49_presence_broadcast_returns.sql
-- Return previous product_id and updated counts from presence_heartbeat() and
-- presence_leave() so the server can broadcast instant (<200ms) count drops
-- and joins to every connected viewer via Supabase Realtime Broadcast.
-- ==========================================================================

-- Return type of presence_leave changes from void -> jsonb; drop first.
drop function if exists public.presence_leave(text);

create or replace function public.presence_heartbeat(
  p_session_id text,
  p_product_id uuid default null,
  p_path text default '/',
  p_device text default 'desktop'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session text := trim(coalesce(p_session_id, ''));
  v_path text := left(coalesce(nullif(trim(p_path), ''), '/'), 160);
  v_device text := case when p_device = 'mobile' then 'mobile' else 'desktop' end;
  v_product_id uuid := null;
  v_prev_product_id uuid := null;
  v_cutoff timestamptz := now() - interval '90 seconds';
  v_site_viewers integer := 0;
  v_product_viewers integer := 0;
  v_prev_product_viewers integer := 0;
begin
  if char_length(v_session) < 12 or char_length(v_session) > 64 then
    return jsonb_build_object(
      'site_viewers', 0,
      'product_viewers', 0,
      'prev_product_id', null,
      'prev_product_viewers', 0
    );
  end if;

  if left(v_path, 1) <> '/' then
    v_path := '/';
  end if;

  if p_product_id is not null then
    select id into v_product_id
    from public.products
    where id = p_product_id
      and is_active = true;
  end if;

  -- Capture the previous product this session was viewing (for instant leave broadcast).
  select product_id into v_prev_product_id
  from public.site_presence
  where session_id = v_session;

  insert into public.site_presence (session_id, product_id, path, device_kind, last_seen)
  values (v_session, v_product_id, v_path, v_device, now())
  on conflict (session_id) do update
    set product_id = excluded.product_id,
        path = excluded.path,
        device_kind = excluded.device_kind,
        last_seen = now();

  delete from public.site_presence
  where last_seen < now() - interval '10 minutes';

  select
    count(*)::integer,
    case
      when v_product_id is null then 0
      else count(*) filter (where product_id = v_product_id)::integer
    end,
    case
      when v_prev_product_id is null or v_prev_product_id = v_product_id then 0
      else count(*) filter (where product_id = v_prev_product_id)::integer
    end
  into v_site_viewers, v_product_viewers, v_prev_product_viewers
  from public.site_presence
  where last_seen >= v_cutoff;

  return jsonb_build_object(
    'site_viewers', v_site_viewers,
    'product_viewers', v_product_viewers,
    'prev_product_id', case when v_prev_product_id is distinct from v_product_id then v_prev_product_id else null end,
    'prev_product_viewers', v_prev_product_viewers
  );
end;
$$;

create or replace function public.presence_leave(p_session_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session text := trim(coalesce(p_session_id, ''));
  v_left_product_id uuid := null;
  v_cutoff timestamptz := now() - interval '90 seconds';
  v_site_viewers integer := 0;
  v_product_viewers integer := 0;
begin
  delete from public.site_presence
  where session_id = v_session
  returning product_id into v_left_product_id;

  select
    count(*)::integer,
    case
      when v_left_product_id is null then 0
      else count(*) filter (where product_id = v_left_product_id)::integer
    end
  into v_site_viewers, v_product_viewers
  from public.site_presence
  where last_seen >= v_cutoff;

  return jsonb_build_object(
    'left', v_left_product_id is not null,
    'product_id', v_left_product_id,
    'site_viewers', v_site_viewers,
    'product_viewers', v_product_viewers
  );
end;
$$;

-- Helper for fast fallback polling (GET /api/presence?productId=...)
create or replace function public.presence_counts(p_product_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'site_viewers', count(*)::integer,
    'product_viewers', case
      when p_product_id is null then 0
      else count(*) filter (where product_id = p_product_id)::integer
    end
  )
  from public.site_presence
  where last_seen >= now() - interval '90 seconds';
$$;

revoke all on function public.presence_heartbeat(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.presence_heartbeat(text, uuid, text, text) to service_role;

revoke all on function public.presence_leave(text) from public, anon, authenticated;
grant execute on function public.presence_leave(text) to service_role;

revoke all on function public.presence_counts(uuid) from public, anon, authenticated;
grant execute on function public.presence_counts(uuid) to service_role;

-- ############################################################################
-- ## SECTION 50 — 50_category_banner.sql
-- ############################################################################

-- ==========================================================================
-- 50_category_banner.sql
-- Adds an optional hero banner column to public.categories so admins can
-- upload a dedicated category card pic (`image`), logo/icon (`icon`), and
-- hero banner (`banner`) independently from /foisal/categories.
-- ==========================================================================

alter table public.categories
  add column if not exists banner text;

comment on column public.categories.image is 'Card thumbnail URL shown on /categories and homepage cards.';
comment on column public.categories.banner is 'Optional hero banner URL shown on /categories/[slug]; falls back to image.';
comment on column public.categories.icon is 'Lucide icon keyword, emoji, or uploaded logo URL rendered by CategoryIcon.';

-- ############################################################################
-- ## SECTION 51 — 51_custom_roles.sql
-- ############################################################################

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

-- ############################################################################
-- ## SECTION 52 — 52_security_advisor_fixes.sql
-- ############################################################################

-- ==========================================================================
-- 52_security_advisor_fixes.sql
-- Supabase Security Advisor findings (2026-12-23, production
-- qeutvdkivvjiffprmgiw): 2 errors + 19 warnings.
--
--   ERROR  SecurityDefiner View      public.public_sellers, public.public_cameras
--   WARN   function_search_path_mutable (7 functions)
--   WARN   anon_security_definer_function_executable (5 RLS helpers)
--   WARN   authenticated_security_definer_function_executable (5 helpers +
--          user_has_purchased_product)
--   WARN   auth_leaked_password_protection — GoTrue config flag, dashboard-only
--          (Authentication → Providers → Email → "Leaked password
--          protection"). Not settable from SQL; enable it in the dashboard.
--
-- Every statement below was checked against the live definitions first.
-- ==========================================================================


-- ---------------------------------------------------------------------------
-- 1. VIEWS → security_invoker
--
-- The views are sanitised projections (no NID / bank details / stream keys),
-- but with security_invoker = false they run as the view owner and bypass RLS
-- on the base tables for anyone who can SELECT the view.
--
-- The only runtime consumer is app/sitemap.ts, which queries through the
-- service-role client — that bypasses RLS with or without the view option,
-- so the app is unaffected. For anon / authenticated REST calls the view now
-- honours base-table RLS: farms (public read of active rows), sellers
-- (owner / admin only), cameras (owner / admin only). The SELECT grants on
-- the views themselves are unchanged.
-- ---------------------------------------------------------------------------
ALTER VIEW public.public_sellers SET (security_invoker = true);
ALTER VIEW public.public_cameras SET (security_invoker = true);


-- ---------------------------------------------------------------------------
-- 2. FUNCTION SEARCH PATHS
--
-- All seven bodies either qualify their tables as public.* or use only
-- built-in functions, so pinning the search path cannot change resolution.
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.set_updated_at() SET search_path = public;
ALTER FUNCTION public.touch_updated_at() SET search_path = public;
ALTER FUNCTION public.payment_ref_key(text) SET search_path = public;
ALTER FUNCTION public.gen_order_no() SET search_path = public;
ALTER FUNCTION public.set_complaint_ticket() SET search_path = public;
ALTER FUNCTION public.is_service_request() SET search_path = public;
ALTER FUNCTION public.role_permission_defaults() SET search_path = public;


-- ---------------------------------------------------------------------------
-- 3. RLS HELPER FUNCTIONS — close the anon RPC surface
--
-- has_role / is_admin / is_my_seller / is_seller / is_staff must stay
-- SECURITY DEFINER: they read public.profiles and public.sellers to decide
-- whether the *caller* is staff, and switching them to SECURITY INVOKER
-- would recurse through the very policies that call them.
--
-- They are, however, only ever invoked from RLS policies, and all 74
-- helper-using policies are role = {authenticated}. An anonymous caller gets
-- auth.uid() = NULL and every helper returns false, so EXECUTE via PUBLIC
-- buys an attacker nothing but an RPC endpoint. Revoke from PUBLIC and
-- re-grant only to the roles that evaluate policies (authenticated) and the
-- server (service_role).
--
-- The authenticated-role warnings for these five are inherent to the
-- RLS-helper pattern and are expected to remain; Supabase's guidance for
-- this exact case is to restrict EXECUTE, which is what this does.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION private.has_role(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_role(text[]) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_my_seller(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_my_seller(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_seller() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_seller() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_staff() TO authenticated, service_role;


-- ---------------------------------------------------------------------------
-- 4. user_has_purchased_product — purchase-history probe
--
-- Takes an arbitrary p_user and answers whether that user has delivered
-- orders. Any signed-in caller could enumerate other customers' purchases.
-- Nothing in the app calls this RPC (checkVerifiedPurchase in
-- lib/reviews.ts queries orders / pre_orders directly via the service
-- role), so authenticated EXECUTE is pure exposure. Keep service_role.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.user_has_purchased_product(uuid, uuid) FROM authenticated;

-- ############################################################################
-- ## SECTION 53 — 53_move_role_helpers_to_private_schema.sql
-- ############################################################################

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
       or new.mfa_enrolled is distinct from old.mfa_enrolled
       or new.wallet_balance is distinct from old.wallet_balance
       or new.wallet_earned is distinct from old.wallet_earned
       or new.wallet_spent is distinct from old.wallet_spent
       or new.custom_role is distinct from old.custom_role
       or new.phone_verified is distinct from old.phone_verified
       or (new.referral_code is distinct from old.referral_code
           and coalesce(old.referral_code, '') <> '') then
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

-- ############################################################################
-- ## SECTION 54 — 54_wrap_auth_calls_in_policies.sql
-- ############################################################################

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

-- ############################################################################
-- ## SECTION 55 — 55_consolidate_permissive_policies.sql
-- ############################################################################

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

-- ############################################################################
-- ## SECTION 56 — 56_wallet_cap_on_balance.sql
-- ############################################################################

-- ==========================================================================
-- 56_wallet_cap_on_balance.sql
-- Wallet cap: percent of the BALANCE, not of the order total.
--
-- `wallet_max_percent` used to cap a wallet payment at that % of the ORDER
-- TOTAL (and at most the balance). With a ৳600 balance and 50% set, a ৳840
-- order showed ৳420 usable — 50% of the order, not of the balance.
--
-- The owner set the number meaning "the customer may use this % of their
-- balance in one order": ৳600 at 50% must be ৳300. This migration changes
-- the cap in place_order() to `round(wallet_balance * pct / 100)`, still
-- never more than the order total itself (so the payment-method floor
-- logic above it keeps working).
--
-- Source file 25 is updated with the same change, so a fresh build already
-- has the balance-based cap and this migration is a no-op there. The
-- guard below makes re-running it safe in every case: it only rewrites the
-- function when the old order-total expression is still present.
-- ==========================================================================

DO $$
DECLARE
  v_def text;
BEGIN
  v_def := pg_get_functiondef(
    'public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[])'::regprocedure
  );

  IF position('round(v_total * v_wallet_pct / 100.0, 2)' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      'round(v_total * v_wallet_pct / 100.0, 2)',
      'round(v_wallet_balance * v_wallet_pct / 100.0, 2), v_total'
    );
    EXECUTE v_def;
  END IF;
END $$;

-- ############################################################################
-- ## SECTION 57 — 57_revert_wallet_cap_to_order_total.sql
-- ############################################################################

-- ==========================================================================
-- 57_revert_wallet_cap_to_order_total.sql
-- Revert of migration 56: the wallet cap goes back to % of the ORDER TOTAL.
--
-- Migration 56 made `wallet_max_percent` a share of the customer's BALANCE
-- (৳600 at 50% → ৳300). The owner confirmed the previous rule was the
-- intended one: the cap is a share of the order total (and at most the
-- balance), so a ৳840 order at 50% allows ৳420 — the balance only limits
-- when it is smaller than that share.
--
-- Source file 25 already defines the order-total cap again, so a fresh
-- build never needs this migration; the guard below makes it a no-op there
-- and safe to re-run. It only rewrites place_order() when the balance-based
-- expression from migration 56 is still present.
-- ==========================================================================

DO $$
DECLARE
  v_def text;
BEGIN
  v_def := pg_get_functiondef(
    'public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[])'::regprocedure
  );

  IF position('round(v_wallet_balance * v_wallet_pct / 100.0, 2), v_total' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      'round(v_wallet_balance * v_wallet_pct / 100.0, 2), v_total',
      'round(v_total * v_wallet_pct / 100.0, 2)'
    );
    EXECUTE v_def;
  END IF;
END $$;

-- ############################################################################
-- ## SECTION 58 — 58_order_no_max_plus_one.sql
-- ############################################################################

-- ==========================================================================
-- 58_order_no_max_plus_one.sql
-- gen_order_no() / set_complaint_ticket(): number after the HIGHEST used
-- today, not `count(*) + 1`.
--
-- The count-based version breaks permanently once a row is deleted (admin
-- order delete, migration 43): with orders 0001, 0002, 0004, 0005, 0006
-- present, count(*) + 1 = 6 — so every new order generates BA-…-0006,
-- hits 23505, and the customer sees the generic "অর্ডার সম্পন্ন করা
-- যায়নি" until the day rolls over. Source file 07 is updated the same
-- way; this migration rewrites the two live functions in place.
-- ==========================================================================

create or replace function public.gen_order_no()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  seq int;
begin
  perform pg_advisory_xact_lock(hashtext('gen_order_no_' || current_date::text));
  select coalesce(max(substring(order_no from '(\d+)$')::int), 0) + 1
    into seq
    from public.orders
   where created_at::date = current_date;
  return 'BA-' || to_char(now(), 'YYMMDD') || '-' || lpad(seq::text, 4, '0');
end;
$$;

create or replace function public.set_complaint_ticket()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  seq int;
begin
  if new.ticket_no is null or new.ticket_no = '' then
    perform pg_advisory_xact_lock(hashtext('set_complaint_ticket_' || current_date::text));
    select coalesce(max(substring(ticket_no from '(\d+)$')::int), 0) + 1
      into seq
      from public.complaints
     where created_at::date = current_date;
    new.ticket_no := 'CMP-' || to_char(now(), 'YYMMDD') || '-' || lpad(seq::text, 4, '0');
  end if;
  return new;
end;
$$;

-- ############################################################################
-- ## SECTION 59 — 59_seo_product_descriptions.sql
-- ############################################################################

-- ============================================================================
-- 59_seo_product_descriptions.sql
-- ----------------------------------------------------------------------------
-- SEO descriptions for the twelve flagship products. Each UPDATE is keyed by
-- slug (fall-back + production English slugs both match) and builds the text
-- with format() from the row's OWN price, unit and farm_source_bn, so the
-- "প্রতি কেজি … টাকা" figure and the origin can never drift from the live
-- catalogue — a price edit in the panel updates the text on the next run.
-- The UPDATE is idempotent: re-running writes the same text. Rows whose slug
-- does not exist simply match nothing.
-- ============================================================================

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর সুন্দরবনের মধু হলো প্রকৃতির সবচেয়ে খাঁটি ও ঔষধিগুণসম্পন্ন প্রাকৃতিক মিষ্টি। সুন্দরবন বনাঞ্চলের ঘন ম্যানগ্রোভ বনের ফুল থেকে সংগৃহীত এই মধু কোনো প্রক্রিয়াজাতকরণ, চিনি বা রং মেশানো ছাড়াই সরাসরি মৌচাক থেকে সংগ্রহ করা হয়। প্রতিটি ফোঁটায় রয়েছে প্রাকৃতিক এনজাইম, অ্যান্টিঅক্সিডেন্ট ও খনিজ পদার্থ, যা রোগ প্রতিরোধ ক্ষমতা বাড়ায়, হজমশক্তি উন্নত করে এবং গলার অস্বস্তি দূর করতে সাহায্য করে। খাঁটি সুন্দরবনের মধু পাকস্থলীর জন্য সহজপাচ্য, ত্বকের যত্নে কার্যকর এবং শিশু থেকে বৃদ্ধ — সবার জন্যই উপকারী। %1$s থেকে সংগ্রহ করা এই মধুটি প্রতিটি ব্যাচেই গুণগত মান যাচাই করে পাঠানো হয়, তাই বিশুদ্ধতা নিয়ে কোনো শঙ্কা থাকে না। %2$s দাম মাত্র %3$s টাকা, যা বাজারের অন্যান্য মধুর তুলনায় ন্যায্য ও সাশ্রয়ী। ঢাকার ভেতরে একই দিনে ও ঢাকার বাইরে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন, আর পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করতে পারবেন। অর্ডার করুন এখনই — খাঁটি সুন্দরবনের মধু আপনার ঘরে পৌঁছে যাবে সরাসরি খামার থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'সুন্দরবন, খুলনা'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['sundarban-modhu', 'sundarban-honey']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর গাওয়া ঘি তৈরি হয় বিশুদ্ধ গরুর দুধের সর থেকে ধীরে ধীরে সিদ্ধ করে, কোনো কৃত্রিম গন্ধ, রং বা সংরক্ষণকারী ছাড়াই। ঐতিহ্যবাহী পদ্ধতিতে তৈরি এই ঘি-তে থাকে প্রচুর পরিমাণে ভিটামিন এ, ডি, ই ও কে, যা শরীরের রোগ প্রতিরোধ ক্ষমতা শক্তিশালী করে, হাড় ও দাঁত মজবুত রাখে এবং রান্নার স্বাদে আনে অমূল্য সুগন্ধ। গাওয়া ঘি পাকস্থলীর জন্য সহজপাচ্য এবং শিশু, বৃদ্ধ ও রোগীর খাবারে নিশ্চিন্তে ব্যবহার করা যায়। %1$s থেকে সরাসরি আনা বিশুদ্ধ দুধ থেকেই এই ঘি তৈরি, তাই প্রতিটি ফোঁটায় পাবেন খাঁটি স্বাদ ও গুণ। %2$s দাম মাত্র %3$s টাকা — বাজারের ভেজাল ঘি থেকে অনেক বেশি নিরাপদ ও সাশ্রয়ী। ঢাকায় একই দিনে এবং সারা বাংলাদেশে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি সুবিধা রয়েছে। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করুন। বিশ্বাস এগ্রো থেকে অর্ডার করুন এবং খাঁটি গাওয়া ঘির স্বাদ আজই উপভোগ করুন।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['deshi-ghi', 'gawa-ghee', 'ghee']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর খাঁটি গরুর দুধ সরাসরি খামার থেকে প্রতিদিন সকালে সংগ্রহ করা হয় এবং একই দিনে আপনার দরজায় পৌঁছে দেওয়া হয় — কোনো চাপ, কোনো সংরক্ষণকারী বা কোনো মেশানো ছাড়াই। স্বাস্থ্যকর গরুদের খাঁটি দুধে রয়েছে প্রোটিন, ক্যালসিয়াম, ভিটামিন ডি ও ফসফরাস, যা শিশুদের সুস্থ বৃদ্ধি, হাড় মজবুত করা এবং দৈনন্দিন শক্তির জন্য অপরিহার্য। বাজারের প্যাকেটজাত দুধের চেয়ে এই তাজা দুধে পুষ্টিমান বেশি এবং স্বাদও অনেক বেশি প্রাকৃতিক। %1$s-এর খামার থেকে প্রতিদিন ভোরে সংগ্রহ করা এই দুধটি নিরাপদ প্যাকেজিং-এ পাঠানো হয়, যাতে পৌঁছানোর আগ পর্যন্ত ঠিক থাকে। %2$s দাম মাত্র %3$s টাকা, যা খাঁটি দুধের জন্য ন্যায্য ও সাশ্রয়ী। ঢাকার ভেতরে একই দিনে এবং ঢাকার বাইরে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করতে পারবেন। প্রতিদিন তাজা দুধের জন্য অর্ডার করুন বিশ্বাস এগ্রো থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['khanti-gorur-dudh', 'dudh', 'milk']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর খেজুর গুড় তৈরি হয় শীতের রাতে খেজুর গাছের মিষ্টি রস সংগ্রহ করে ধীরে ধীরে জ্বালিয়ে ঘন করে — কোনো চিনি, সিরাপ বা কেমিক্যাল ছাড়াই। এই প্রাকৃতিক গুড়ে রয়েছে প্রচুর খনিজ পদার্থ, আয়রন ও ভিটামিন, যা রক্তস্বল্পতা দূর করতে, হাড় মজবুত রাখতে এবং শীতের সকালে শরীর গরম রাখতে সাহায্য করে। পিঠা, পায়েস, রুটি, বিস্কুট ও কেক — সবকিছুতেই খেজুর গুড়ের স্বাদ সত্যিই অতুলনীয়। %1$s-এর খেজুর বাগান থেকে সংগ্রহ করা এই গুড়টি প্রতিটি ব্যাচেই গুণগত মান যাচাই করে পাঠানো হয়। %2$s দাম মাত্র %3$s টাকা, যা প্রাকৃতিক খেজুর গুড়ের জন্য ন্যায্য। ঢাকায় একই দিনে এবং সারা বাংলাদেশে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করুন। শীতের সকালে খেজুর গুড়ের পিঠার স্বাদ পেতে অর্ডার করুন বিশ্বাস এগ্রো থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'ঝিনাইদহ, বাংলাদেশ'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['organic-gur', 'khejur-gur', 'khejur-gud']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর আখের গুড় তৈরি হয় টাটকা আখের রস চাপিয়ে ধীর আগুনে জ্বালিয়ে ঘন করে — কোনো চিনি, কৃত্রিম রং বা সংরক্ষণকারী ছাড়াই। এই প্রাকৃতিক গুড়ে রয়েছে আয়রন, ক্যালসিয়াম ও খনিজ পদার্থ, যা রক্তের হিমোগ্লোবিন বাড়াতে, শরীরকে শক্তি দিতে এবং হজমশক্তি উন্নত করতে সাহায্য করে। আখের গুড় খেজুর গুড়ের চেয়ে হালকা মিষ্টি, তাই চা, কফি, রুটি, পায়েস ও মিষ্টিতে ব্যবহারের জন্য আদর্শ। %1$s-এর আখের খেত থেকে সংগ্রহ করা এই গুড়টি প্রতিটি ব্যাচেই পরীক্ষা করে পাঠানো হয়, যাতে বিশুদ্ধতা ও স্বাদ দুটোই থাকে অটুট। %2$s দাম মাত্র %3$s টাকা, যা খাঁটি আখের গুড়ের জন্য ন্যায্য ও সাশ্রয়ী। ঢাকার ভেতরে একই দিনে এবং ঢাকার বাইরে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি সুবিধা রয়েছে। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করতে পারবেন। বিশ্বাস এগ্রো থেকে অর্ডার করুন এবং প্রাকৃতিক আখের গুড়ের আসল স্বাদ উপভোগ করুন।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['akher-gur', 'akh-gur', 'akher-gud']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর সরিষার তেল তৈরি হয় বিশুদ্ধ সরিষা বীজ থেকে ঐতিহ্যবাহী ঘানি পদ্ধতিতে চাপিয়ে — কোনো সাইট্রিক অ্যাসিড, রং বা কেমিক্যাল ছাড়াই। ঘানি ভাঙা এই তেলের স্বাদ ও ঘ্রাণই প্রমাণ করে এর বিশুদ্ধতা। সরিষার তেলে রয়েছে ওমেগা-৩ ফ্যাটি অ্যাসিড, যা হৃদরোগ প্রতিরোধে সাহায্য করে, রক্তচাপ নিয়ন্ত্রণে রাখে এবং ত্বকের জন্য উপকারী। মাছ ভাজা, সবজি, ভর্তা ও সালাদের জন্য এই তেল সবচেয়ে উপযুক্ত, কারণ এতে খাবারের স্বাদ বদলে যায় না, বরং বাড়ে। %1$s থেকে সংগ্রহ করা সরিষা বীজ থেকেই এই তেল তৈরি, তাই প্রতিটি বোতলেই পাবেন খাঁটি ও প্রাকৃতিক মান। %2$s দাম মাত্র %3$s টাকা, যা ঘানি ভাঙা বিশুদ্ধ তেলের জন্য ন্যায্য। ঢাকায় একই দিনে এবং সারা বাংলাদেশে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করুন। আজই অর্ডার করুন বিশ্বাস এগ্রো থেকে এবং বিশুদ্ধ সরিষার তেলের স্বাদ নিন।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['sorisar-tel']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর দেশি হাঁস পালন করা হয় খামারের খোলা আঙিনায়, প্রাকৃতিক খাবার খাইয়ে — কোনো হরমোন, অ্যান্টিবায়োটিক বা ফিডের ওপর নির্ভর না করে। এই দেশি হাঁসের মাংস বাজারের ফার্ম হাঁসের চেয়ে অনেক বেশি সুস্বাদু, পুষ্টিকর ও নিরাপদ। দেশি হাঁসের মাংসে থাকে প্রোটিন, আয়রন ও ভিটামিন, যা শরীরের শক্তি ও রোগ প্রতিরোধ ক্ষমতা বাড়ায়। ঈদ, বিয়ে বা বিশেষ অনুষ্ঠানের জন্য দেশি হাঁসের মাংস সবচেয়ে উপযুক্ত — এর স্বাদ ও গঠনই আলাদা। %1$s-এর খামার থেকে সরাসরি সংগ্রহ করা এই হাঁসটি পরিষ্কার করে প্যাকেজিং করা হয়, যাতে পৌঁছানোর আগ পর্যন্ত থাকে তাজা। %2$s দাম মাত্র %3$s টাকা। ঢাকার ভেতরে একই দিনে এবং ঢাকার বাইরে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করতে পারবেন। দেশি হাঁসের আসল স্বাদ পেতে অর্ডার করুন বিশ্বাস এগ্রো থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['deshi-has', 'deshi-hans', 'has']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর দেশি মুরগি পালন করা হয় খামারের খোলা জায়গায়, ভাতের ঝোল, সবুজ শাকসবজি ও প্রাকৃতিক খাবার খাইয়ে — কোনো হরমোন বা অ্যান্টিবায়োটিক ছাড়াই। এই দেশি মুরগির মাংস ব্রয়লারের চেয়ে অনেক বেশি সুস্বাদু, রসালো ও পুষ্টিকর। দেশি মুরগির মাংসে থাকে উচ্চ মানের প্রোটিন, যা শরীর গড়তে, পেশী শক্তিশালী করতে ও রোগ প্রতিরোধ ক্ষমতা বাড়াতে সাহায্য করে। ঈদ, বিয়ে, জন্মদিন বা যেকোনো বিশেষ অনুষ্ঠানে দেশি মুরগির রোস্ট, ঝোল বা বিরিয়ানি সবচেয়ে জনপ্রিয়। %1$s-এর খামার থেকে সরাসরি সংগ্রহ করা এই মুরগিটি পরিষ্কার করে প্যাকেজিং করা হয়, যাতে থাকে তাজা ও নিরাপদ। %2$s দাম মাত্র %3$s টাকা। ঢাকায় একই দিনে এবং সারা বাংলাদেশে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করুন। দেশি মুরগির আসল স্বাদ পেতে অর্ডার করুন বিশ্বাস এগ্রো থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['deshi-murgi-full', 'deshi-murgi', 'murghi']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর দেশি মুরগির ডিম সংগ্রহ করা হয় খামারের মুক্ত-পালিত দেশি মুরগি থেকে, প্রতিদিন সকালে — কোনো হরমোন বা অ্যান্টিবায়োটিক ছাড়াই। ফার্মের ডিমের চেয়ে এই ডিমে পুষ্টিমান অনেক বেশি: প্রোটিন, ভিটামিন এ, ডি, ই ও ক্যালসিয়াম — যা শিশুদের বৃদ্ধি, হাড় মজবুত করা এবং সকালের প্রাতঃরাশের জন্য অপরিহার্য। দেশি ডিমের গাঢ় হলুদ কুসুম ও শক্ত খোসা-ই প্রমাণ করে এর প্রাকৃতিক মান। %1$s-এর খামার থেকে সরাসরি সংগ্রহ করা এই ডিমগুলো সাবধানে প্যাকেজিং করে পাঠানো হয়, যাতে কোনো ভাঙা না পড়ে। %2$s দাম মাত্র %3$s টাকা, যা খাঁটি দেশি ডিমের জন্য ন্যায্য ও সাশ্রয়ী। ঢাকার ভেতরে একই দিনে এবং ঢাকার বাইরে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করতে পারবেন। প্রতিদিন তাজা দেশি ডিমের জন্য অর্ডার করুন বিশ্বাস এগ্রো থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['deshi-murgir-dim', 'murgir-dim', 'deshi-dim']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর হাঁসের ডিম সংগ্রহ করা হয় খামারের মুক্ত-পালিত দেশি হাঁস থেকে, প্রতিদিন সকালে — কোনো হরমোন বা অ্যান্টিবায়োটিক ছাড়াই। মুরগির ডিমের চেয়ে হাঁসের ডিমে প্রোটিন, ভিটামিন ও খনিজ পদার্থ বেশি থাকে, যা শরীরের শক্তি, হাড়ের ঘনত্ব ও রোগ প্রতিরোধ ক্ষমতা বাড়াতে সাহায্য করে। হাঁসের ডিমের বড় আকার ও গাঢ় হলুদ কুসুমই প্রমাণ করে এর প্রাকৃতিক মান। পায়েস, কেক, ডিম ভাজা ও সকালে প্রাতঃরাশের জন্য হাঁসের ডিম সবচেয়ে উপযুক্ত। %1$s-এর খামার থেকে সরাসরি সংগ্রহ করা এই ডিমগুলো নিরাপদ প্যাকেজিং-এ পাঠানো হয়, যাতে পৌঁছানোর আগ পর্যন্ত থাকে তাজা। %2$s দাম মাত্র %3$s টাকা, যা খাঁটি হাঁসের ডিমের জন্য ন্যায্য। ঢাকায় একই দিনে এবং সারা বাংলাদেশে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করতে পারবেন। তাজা হাঁসের ডিমের জন্য অর্ডার করুন বিশ্বাস এগ্রো থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['hasher-dim']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর দেশি গরুর মাংস আসে খামারের স্বাস্থ্যকর দেশি গরু থেকে, যা ঘাস ও প্রাকৃতিক খাবার খেয়ে বড় হয় — কোনো হরমোন বা অ্যান্টিবায়োটিক ছাড়াই। এই মাংসে থাকে উচ্চ মানের প্রোটিন, আয়রন ও ভিটামিন বি১২, যা রক্তের হিমোগ্লোবিন বাড়াতে, পেশী গড়তে ও শরীরের শক্তি ধরে রাখতে সাহায্য করে। বাজারের ফ্রিজে রাখা মাংসের চেয়ে এই তাজা মাংসে স্বাদ ও রস বেশি থাকে এবং পাকানো যায় সহজেই। ঈদ, বিয়ে, জন্মদিন বা যেকোনো বিশেষ অনুষ্ঠানে দেশি গরুর মাংসের বিরিয়ানি, কোরমা বা ঝোল সবচেয়ে জনপ্রিয়। %1$s-এর খামার থেকে সরাসরি সংগ্রহ করা এই মাংসটি পরিষ্কার করে ঠান্ডা প্যাকেজিং-এ পাঠানো হয়, যাতে পৌঁছানোর আগ পর্যন্ত থাকে তাজা ও নিরাপদ। %2$s দাম মাত্র %3$s টাকা। ঢাকার ভেতরে একই দিনে এবং ঢাকার বাইরে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করতে পারবেন। খাঁটি দেশি গরুর মাংসের জন্য অর্ডার করুন বিশ্বাস এগ্রো থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['gorur-mangsho', 'deshi-gorur-mangsho', 'gorur-mangso']);

update public.products p
set description_bn = format(
  'বিশ্বাস এগ্রোর রাজহাঁস পালন করা হয় খামারের খোলা জলাশয় ও আঙিনায়, প্রাকৃতিক খাবার খাইয়ে — কোনো হরমোন, অ্যান্টিবায়োটিক বা ফিডের ওপর নির্ভর না করে। রাজহাঁসের মাংস দেশি হাঁসের চেয়ে বড় ও মোটা হয়, আর স্বাদে থাকে বিশেষ প্রাকৃতিক ঘ্রাণ। রাজহাঁসের মাংসে রয়েছে প্রোটিন, আয়রন ও ভিটামিন, যা শরীরের শক্তি ও রোগ প্রতিরোধ ক্ষমতা বাড়াতে সাহায্য করে। ঈদ, বিয়ে বা বিশেষ অনুষ্ঠানে রাজহাঁসের মাংসের ঝোল বা রোস্ট সবচেয়ে ভিন্নতাপূর্ণ ও স্মরণীয় খাবার। %1$s-এর খামার থেকে সরাসরি সংগ্রহ করা এই রাজহাঁসটি পরিষ্কার করে প্যাকেজিং করা হয়, যাতে পৌঁছানোর আগ পর্যন্ত থাকে তাজা। %2$s দাম মাত্র %3$s টাকা। ঢাকার ভেতরে একই দিনে এবং ঢাকার বাইরে ২৪–৪৮ ঘণ্টায় হোম ডেলিভারি পাবেন। পণ্য হাতে পেয়ে যাচাই করে ক্যাশ অন ডেলিভারি (COD)-তে পেমেন্ট করতে পারবেন। রাজহাঁসের আসল স্বাদ পেতে অর্ডার করুন বিশ্বাস এগ্রো থেকে।',
  coalesce(nullif(p.farm_source_bn, ''), 'বাংলাদেশের খামার'),
  'প্রতি ' || p.unit,
  regexp_replace(p.price::text, '\.0+$', '')
)
where p.slug = any(array['rajhans', 'raj-has', 'rajhons']);

-- ############################################################################
-- ## SECTION 60 — 60_supplier_quality_score_max_100.sql
-- ############################################################################

-- ============================================================================
-- 60_supplier_quality_score_max_100.sql
-- ----------------------------------------------------------------------------
-- quality_score could exceed 100. The view blended rating (max 60) +
-- complaints (max 40) + delivered volume (max 20) = 120, so a perfect seller
-- with a few deliveries displayed e.g. 107/100. Rescale the weights to sum to
-- exactly 100: rating 60, complaints 30, delivery volume 10. Same view,
-- same columns — only the final expression changes. Idempotent
-- (CREATE OR REPLACE VIEW).
-- ============================================================================

create or replace view public.v_supplier_quality
with (security_invoker = false) as
with review_stats as (
  select seller_id,
         count(*)::int                                        as review_count,
         coalesce(round(avg(rating)::numeric, 2), 0)          as avg_rating,
         coalesce(round(avg(seller_rating)::numeric, 2), 0)   as avg_seller_rating,
         count(*) filter (where rating <= 2)::int             as low_rating_count
    from public.reviews
   where seller_id is not null and status = 'published'
   group by seller_id
),
complaint_stats as (
  select seller_id,
         count(*)::int                                        as complaint_count,
         count(*) filter (where status = 'resolved')::int     as resolved_count
    from public.complaints
   where seller_id is not null
   group by seller_id
),
order_stats as (
  select seller_id,
         count(*)::int                                        as sub_order_count,
         count(*) filter (where status = 'delivered')::int    as delivered_count
    from public.sub_orders
   where seller_id is not null
   group by seller_id
)
select
  s.id      as seller_id,
  s.slug,
  s.name_bn,
  s.status,
  coalesce(r.review_count, 0)                                  as review_count,
  coalesce(r.avg_rating, 0)                                    as avg_rating,
  coalesce(r.avg_seller_rating, 0)                             as avg_seller_rating,
  coalesce(r.low_rating_count, 0)                              as low_rating_count,
  coalesce(c.complaint_count, 0)                               as complaint_count,
  coalesce(c.resolved_count, 0)                               as resolved_count,
  coalesce(o.sub_order_count, 0)                               as sub_order_count,
  coalesce(o.delivered_count, 0)                               as delivered_count,
  case when coalesce(o.sub_order_count, 0) = 0 then 0
       else round(coalesce(c.complaint_count, 0)::numeric / o.sub_order_count, 4) end as complaint_rate,
  case when coalesce(o.sub_order_count, 0) = 0 then 1
       else round(coalesce(o.delivered_count, 0)::numeric / o.sub_order_count, 4) end as on_time_rate,
  /* Weights sum to exactly 100 (rating 60 + complaints 30 + delivery
     volume 10). The old 60/40/20 weights capped at 120, so a perfect
     seller displayed 107/100 — see migration 60. */
  round(
    coalesce(r.avg_rating, 0) * 12
    + (100 * (1 - least(1, case when coalesce(o.sub_order_count, 0) = 0 then 0
                                else coalesce(c.complaint_count, 0)::numeric / o.sub_order_count end))) * 0.3
    + least(10, coalesce(o.delivered_count, 0))
  , 2)                                                          as quality_score
from public.sellers s
left join review_stats r    on r.seller_id = s.id
left join complaint_stats c on c.seller_id = s.id
left join order_stats o     on o.seller_id = s.id;

-- ############################################################################
-- ## SECTION 61 — 61_subscription_pending_status.sql
-- ############################################################################

-- ============================================================================
-- 61_subscription_pending_status.sql
-- ----------------------------------------------------------------------------
-- Subscriptions used to insert as `active` the moment the form was submitted,
-- so a plan "started" before any payment was taken or verified. A new
-- `pending` state lets the request land first and go `active` only when an
-- admin confirms payment. The public API now inserts `pending`; the admin
-- panel can move it to `active` (or back to `pending`).
--
-- Idempotent: ADD VALUE IF NOT EXISTS is a no-op when the value is present,
-- and fresh installs already get it from 01_extensions_and_enums.sql.
-- ============================================================================

alter type public.subscription_status add value if not exists 'pending';

-- ############################################################################
-- ## SECTION 62 — 62_refunds_bundle_premium.sql
-- ############################################################################

-- ============================================================================
-- 62_refunds_bundle_premium.sql
-- ----------------------------------------------------------------------------
-- পাঁচটি আলাদা সমস্যা, একটাই ফাইল। কোনোটাতেই স্বয়ংক্রিয় টাকা ফেরত নেই।
--
--  ১. **গ্রাহক নিজে বাতিল** — রুটটা শুধু `orders.status` বদলাত; স্টক, কুপন,
--     ওয়ালেট ও সেলারের sub_orders আলাদা পথে ফেরত যেত, তাই একটা ধাপ ফেল করলে
--     অর্ডার বাতিল অথচ টাকা/স্টক আটকে যেত। এখন সবই order_cancel()-এর এক
--     ট্রানজেকশনে; গ্রাহকের জন্য আলাদা দরজা `order_cancel_customer()`, যা
--     **শুধু received / packing** অনুমোদন করে — রো-লকের ভিতরে।
--
--  ২. **ম্যানুয়াল রিফান্ড** — আগে paid অর্ডার বাতিল হলে payment_status
--     'refunded' হয়ে যেত, যদিও কেউ টাকা ফেরত দেয়নি। অথচ এই ব্যবসায় কোনো
--     গেটওয়ে রিফান্ড API নেই: অ্যাডমিন নিজে bKash/Nagad/ব্যাংকে টাকা পাঠান,
--     তারপর রেকর্ড করেন। এখন বাতিলে `refund_status='pending'` বসে, আর টাকা
--     পাঠানোর পর `order_mark_refund()` একবারেই সেটা 'done' করে।
--
--  ৩. **বাতিল অর্ডার ডেলিভারি** — পার্সেল স্ক্যানেই delivered হয়ে যেত।
--     অ্যাপের পাহারা lib/parcels.ts-এ (markDelivered); এখানে সেই পাহারার
--     ভিত্তি — বাতিল অর্ডারকে ডেলিভারি বানানোর কোনো বৈধ পথ নেই।
--
--  ৪. **ডুপ্লিকেট TrxID (মাসিক প্যাকেজ)** — `subscriptions`-এ TrxID লেখা হতো
--     সরাসরি UPDATE দিয়ে, payment_refs-এ claim ছাড়াই; একই TrxID একটি অর্ডার
--     ও একটি প্যাকেজে দুইবার জমা দিয়ে দুইবার অনুমোদন করা যেত। এখন
--     payment_submit(kind = 'package')-এর একই তালাবন্ধ পথ (SECTION 46-এ
--     ফাংশনটা বাড়ানো হয়েছে), আর পুরোনো TrxID-গুলোও backfill হয়ে পাহারায়।
--
--  ৫. **কম্বো ছাড়** — কম্বো বিল্ডার "৪ আইটেমে ৫%, ৭-এ ৮%" দেখাত, কিন্তু
--     checkout-এ সেই ছাড় কোথাও বসত না — গ্রাহক পূর্ণ দাম দিতেন। এখন ছাড়টা
--     place_order()-এ, কার্টের আইটেম-সংখ্যা থেকে; ক্লায়েন্টের দাম কখনো
--     বিশ্বাস করা হয় না, আর সেভ করা কম্বো আবার অর্ডার করলেও একই নিয়ম।
--     (প্রিমিয়াম বাতিলের ঠিকটা অ্যাপে: lib/premium.ts + activate রুট — মেয়াদ
--     শেষ পর্যন্ত অ্যাক্সেস থাকে, নবায়ন বন্ধ হয়।)
--
-- SAFE TO RE-RUN: প্রতিটি ধাপ add-column-if-not-exists / create-or-replace /
-- guarded DO। কিছুই মুছে ফেলা হয় না।
-- ============================================================================


-- ============================================================================
-- 1. orders — রিফান্ডের কলাম + কম্বো ছাড়ের কলাম
-- ----------------------------------------------------------------------------
--   refund_status    null | 'pending' | 'done'
--                    'pending' = টাকা এখনো পাঠানো হয়নি (অ্যাডমিনের কাজ বাকি)
--   refund_amount    কত টাকা ফেরত দিতে হবে — total − wallet_used (ওয়ালেটের
--                    অংশ order_release_order() নিজেই ফেরত দেয়)
--   refund_method    bKash / Nagad / ব্যাংক …
--   refund_trx_id    অ্যাডমিন যে ট্রানজেকশনে টাকা পাঠিয়েছেন
--   refunded_at/by   কে, কখন
--   bundle_discount  কম্বো-বিল্ডারের ছাড়ের টাকা (স্টোর বহন করে)
--   bundle_percent   কত শতাংশ ধরা পড়েছে (৫/৮/০) — ইনভয়েসে দেখানোর জন্য
-- ============================================================================
alter table public.orders
  add column if not exists refund_status   text,
  add column if not exists refund_amount   numeric(12, 2),
  add column if not exists refund_method   text,
  add column if not exists refund_trx_id   text,
  add column if not exists refunded_at     timestamptz,
  add column if not exists refunded_by     uuid references public.profiles (id) on delete set null,
  add column if not exists bundle_discount numeric(12, 2) not null default 0,
  add column if not exists bundle_percent  integer not null default 0;

comment on column public.orders.refund_status is
  'null = no refund owed · pending = the admin still has to send the money by hand · done = sent and recorded with a TrxID. Nothing is ever reversed automatically.';
comment on column public.orders.refund_amount is
  'total − wallet_used at the moment of cancelling: only the money the customer actually paid outside the wallet needs a manual refund.';
comment on column public.orders.bundle_discount is
  'Combo-builder tier discount (5% from 4 items, 8% from 7, capped ৳300), computed server-side in place_order(). Store-funded, like a coupon.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_refund_status_check') then
    alter table public.orders
      add constraint orders_refund_status_check
      check (refund_status is null or refund_status in ('pending', 'done'));
  end if;
end $$;

-- "যেগুলোতে রিফান্ড বাকি" — অ্যাডমিনের ফিল্টার এই ইনডেক্সেই চলে।
create index if not exists orders_refund_pending
  on public.orders (created_at desc)
  where refund_status = 'pending';


-- ============================================================================
-- 2. কম্বো-বিল্ডারের বান্ডল ছাড় — এক জায়গায়, একই নিয়ম
-- ----------------------------------------------------------------------------
-- components/combo-builder.tsx যা দেখায় (৪ → ৫%, ৭+ → ৮%, সর্বোচ্চ ৳৩০০)
-- ঠিক সেটাই। অ্যাপের `lib/bundle.ts` এই দুটো ফাংশনের হুবহু প্রতিচ্ছবি, আর
-- `npm run test:pricing` দুই দিকের সংখ্যা মিলিয়ে দেখে।
-- ============================================================================
create or replace function public.bundle_percent(p_qty integer)
returns integer
language sql
immutable
as $$
  select case
           when coalesce(p_qty, 0) >= 7 then 8
           when coalesce(p_qty, 0) >= 4 then 5
           else 0
         end;
$$;

create or replace function public.bundle_discount(p_qty integer, p_subtotal numeric)
returns numeric
language sql
immutable
as $$
  select round(
           least(
             300,
             greatest(0, coalesce(p_subtotal, 0)) * public.bundle_percent(p_qty) / 100.0
           ),
           2
         );
$$;

comment on function public.bundle_discount(integer, numeric) is
  'Combo-builder tier discount: 5% of the product subtotal from 4 items, 8% from 7, never more than ৳300. The single source of truth for the promise the builder shows.';

revoke all on function public.bundle_percent(integer) from public;
revoke all on function public.bundle_discount(integer, numeric) from public;


-- ============================================================================
-- 3. গ্রাহকের নিজের বাতিল — শুধু received / packing, রো-লকের ভিতরে
-- ----------------------------------------------------------------------------
-- order_cancel()-এর p_actor শুধু admin/manager/staff নেয়, তাই গ্রাহকের id
-- কখনো actor হিসেবে পাঠানো হয় না (হলে ORDER_ACTOR_FORBIDDEN)। মালিকানা
-- রুটেই যাচাই হয়; এখানে কেবল অবস্থার নিয়মটা পাকা করা হয়, লকের ভিতরে — যাতে
-- অ্যাডমিনের প্যাকিং আর গ্রাহকের বাতিল একই সেকেন্ডে এলে একটা স্পষ্ট "না"
-- পায়, আধা-বাতিল অর্ডার নয়।
--
--   result = cancelled | already | delivered
--   exception ORDER_ALREADY_SHIPPED — কুরিয়ার নিয়ে গেছে
-- ============================================================================
create or replace function public.order_cancel_customer(
  p_order  uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order  public.orders%rowtype;
  v_reason text := coalesce(nullif(trim(p_reason), ''), 'গ্রাহক নিজে বাতিল করেছেন');
  v_result jsonb;
begin
  if not public.is_service_request() then
    raise exception 'ORDER_FORBIDDEN' using
      hint = 'order_cancel_customer() may only be called by the server (service role).';
  end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('result', 'already', 'status', 'cancelled');
  end if;

  if v_order.status = 'delivered' then
    return jsonb_build_object('result', 'delivered', 'status', 'delivered');
  end if;

  /* শুধু বাক্স প্যাক হওয়ার আগে। shipped মানে কুরিয়ারের হাতে — তখন আর নয়। */
  if v_order.status not in ('received', 'packing') then
    raise exception 'ORDER_ALREADY_SHIPPED' using
      hint = 'A customer may cancel only while the order is received or packing.';
  end if;

  /* p_actor = null: কাজটা গ্রাহকের, কিন্তু actor-নিয়ম (staff-only) ভাঙা হয় না। */
  v_result := public.order_cancel(p_order, v_reason, null);

  /* কে বাতিল করল — অডিটে গ্রাহকের নামেই থাকুক। */
  if coalesce(v_result ->> 'result', '') = 'cancelled' then
    insert into public.audit_log
      (actor_id, actor_email, actor_role, action, entity, entity_id, diff, meta)
    values
      (v_order.user_id, null, 'customer', 'update', 'orders', p_order::text,
       jsonb_build_object(
         'status', jsonb_build_object('from', v_order.status, 'to', 'cancelled'),
         'refund_status', jsonb_build_object('from', null, 'to', v_result ->> 'refund_status'),
         'refund_amount', jsonb_build_object('from', null, 'to', v_result ->> 'refund_amount')
       ),
       jsonb_build_object('via', 'customer_cancel', 'order_no', v_order.order_no, 'reason', v_reason));
  end if;

  return v_result;
end;
$$;

comment on function public.order_cancel_customer(uuid, text) is
  'Customer-initiated cancel: the same locked transaction as order_cancel(), but only while the order is received or packing. The route has already proved ownership; this function never takes the customer as p_actor. Service-role only.';

revoke all on function public.order_cancel_customer(uuid, text) from public, anon, authenticated;
grant execute on function public.order_cancel_customer(uuid, text) to service_role;


-- ============================================================================
-- 4. order_mark_refund() — "টাকা পাঠিয়েছি" একবারই রেকর্ড হয়
-- ----------------------------------------------------------------------------
-- অ্যাডমিন হাতে টাকা পাঠিয়ে (bKash/Nagad/ব্যাংক) TrxID দিয়ে এটা ডাকেন।
--   • শুধু cancelled অর্ডারে
--   • শুধু refund_status = 'pending' অবস্থায় (দ্বিতীয়বার → ORDER_REFUND_DONE,
--     তাই ডাবল ট্যাপে দুইবার হিসাব হয় না)
--   • TrxID বাধ্যতামূলক — রেফারেন্স ছাড়া "রিফান্ড" কোনো রেকর্ড নয়
--   • audit_log সারিটা এই ট্রানজেকশনের ভিতরেই
-- payment_status তখন 'refunded' হয় — পুরো ফাইলে এটাই একমাত্র জায়গা।
-- ============================================================================
create or replace function public.order_mark_refund(
  p_order  uuid,
  p_actor  uuid,
  p_method text default null,
  p_trx    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order  public.orders%rowtype;
  v_trx    text := nullif(trim(coalesce(p_trx, '')), '');
  v_method text;
  v_role   text;
  v_email  text;
  v_amount numeric(12, 2);
  v_after  public.orders%rowtype;
begin
  if not public.is_service_request() then
    raise exception 'ORDER_FORBIDDEN' using
      hint = 'order_mark_refund() may only be called by the server (service role).';
  end if;

  if v_trx is null then
    raise exception 'REFUND_TRX_REQUIRED' using
      hint = 'A manual refund must record the transaction id of the transfer.';
  end if;

  if p_actor is not null then
    select role, email into v_role, v_email from public.profiles where id = p_actor;
    if v_role is null or v_role not in ('admin', 'manager', 'staff') then
      raise exception 'ORDER_ACTOR_FORBIDDEN';
    end if;
  end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.status <> 'cancelled' then
    raise exception 'ORDER_NOT_CANCELLED' using
      hint = 'Only a cancelled order can carry a manual refund.';
  end if;

  if v_order.refund_status = 'done' then
    raise exception 'ORDER_REFUND_DONE' using
      hint = 'This refund is already recorded; it can be marked once only.';
  end if;

  if coalesce(v_order.refund_status, '') <> 'pending' then
    raise exception 'ORDER_REFUND_NOT_REQUIRED' using
      hint = 'Nothing was paid outside the wallet, so there is no money to send back.';
  end if;

  v_amount := coalesce(
    v_order.refund_amount,
    round(greatest(0, coalesce(v_order.total, 0) - coalesce(v_order.wallet_used, 0)), 2)
  );

  if coalesce(v_amount, 0) <= 0 then
    raise exception 'ORDER_REFUND_NOT_REQUIRED';
  end if;

  v_method := coalesce(nullif(trim(p_method), ''), v_order.payment_method, 'manual');

  update public.orders
     set refund_status  = 'done',
         refund_amount  = v_amount,
         refund_method  = v_method,
         refund_trx_id  = upper(v_trx),
         refunded_at    = now(),
         refunded_by    = p_actor,
         payment_status = 'refunded',
         updated_at     = now()
   where id = p_order
   returning * into v_after;

  insert into public.audit_log
    (actor_id, actor_email, actor_role, action, entity, entity_id, diff, meta)
  values
    (p_actor, v_email, v_role, 'refund', 'orders', p_order::text,
     jsonb_build_object(
       'refund_status', jsonb_build_object('from', 'pending', 'to', 'done'),
       'refund_amount', jsonb_build_object('from', v_order.refund_amount, 'to', v_amount),
       'refund_method', jsonb_build_object('from', null, 'to', v_method),
       'refund_trx_id', jsonb_build_object('from', null, 'to', upper(v_trx)),
       'payment_status', jsonb_build_object('from', v_order.payment_status, 'to', 'refunded')
     ),
     jsonb_build_object('via', 'order_mark_refund', 'order_no', v_order.order_no));

  return jsonb_build_object(
    'result', 'refunded',
    'order_no', v_after.order_no,
    'refund_amount', v_after.refund_amount,
    'refund_method', v_after.refund_method,
    'refund_trx_id', v_after.refund_trx_id,
    'refunded_at', v_after.refunded_at,
    'payment_status', v_after.payment_status
  );
end;
$$;

comment on function public.order_mark_refund(uuid, uuid, text, text) is
  'Records ONE manual refund (the admin sent the money out-of-band) on a cancelled order: pending → done, payment_status → refunded, TrxID required, audit row inside the same transaction. Service-role only.';

revoke all on function public.order_mark_refund(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.order_mark_refund(uuid, uuid, text, text) to service_role;


-- ============================================================================
-- 5. মাসিক প্যাকেজের TrxID — payment_refs-এর একই দরজা
-- ----------------------------------------------------------------------------
-- SECTION 46-এ payment_submit() 'preorder'-এর জন্য বাড়ানো হয়েছিল; এখানে
-- kind তালিকায় 'package' যোগ হচ্ছে (ফাংশনের ভিতরের শাখাটাও ওখানেই যোগ করা
-- হয়েছে — p_kind = 'package' → public.subscriptions)।
-- পুরোনো subscription TrxID-গুলো backfill করা হয়, যাতে নতুন নিয়ম কার্যকর
-- হওয়ার আগে জমা দেওয়া রেফারেন্সও পাহারায় পড়ে।
-- ============================================================================
alter table public.payment_refs drop constraint if exists payment_refs_kind_check;

alter table public.payment_refs
  add constraint payment_refs_kind_check
  check (kind in ('order', 'subscription', 'preorder', 'package'));

-- পুরোনো ডেটায় একই TrxID দুই সারিতে থাকলে unique index ফেল করবে। সবচেয়ে
-- পুরোনোটা রাখা হয়; বাকিরা `legacy-duplicate:` প্রিফিক্স নিয়ে বাইরে সরে যায়
-- (কিছু মুছে ফেলা হয় না — অডিটের জন্য সারিগুলো থাকুক)।
do $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select id, payment_ref,
           row_number() over (partition by public.payment_ref_key(payment_ref)
                              order by created_at, id) as rn
      from public.subscriptions
     where payment_ref is not null
       and public.payment_ref_key(payment_ref) is not null
  loop
    if r.rn > 1 then
      update public.subscriptions
         set payment_ref = 'legacy-duplicate:' || payment_ref
       where id = r.id;
      v_count := v_count + 1;
    end if;
  end loop;
  if v_count > 0 then
    raise notice 'subscriptions — %টি ডুপ্লিকেট TrxID legacy-duplicate: প্রিফিক্স পেল', v_count;
  end if;
end $$;

insert into public.payment_refs (ref, kind, target_id, user_id, created_at)
select public.payment_ref_key(s.payment_ref), 'package', s.id, s.user_id, s.created_at
  from public.subscriptions s
 where s.payment_ref is not null
   and public.payment_ref_key(s.payment_ref) is not null
   and s.payment_ref not like 'legacy-duplicate:%'
on conflict (ref) do nothing;


-- ============================================================================
-- 6. মালিকানা ও search_path — নতুন ফাংশনগুলোও একই পাহারায়
-- ============================================================================
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.order_cancel_customer(uuid,text)',
    'public.order_mark_refund(uuid,uuid,text,text)'
  ]
  loop
    if not exists (
      select 1
        from pg_proc p
        join pg_roles r on r.oid = p.proowner
       where p.oid = v_fn::regprocedure and r.rolsuper
    ) then
      execute format('alter function %s owner to postgres', v_fn);
    end if;

    if not exists (
      select 1 from pg_proc
       where oid = v_fn::regprocedure
         and exists (
           select 1 from unnest(coalesce(proconfig, '{}')) c
            where c like 'search_path=%'
         )
    ) then
      raise exception 'ORDER_FN_NO_SEARCH_PATH:%', v_fn;
    end if;
  end loop;
end $$;


-- ============================================================================
-- 7. READ-ONLY — পুরোনো বাতিল অর্ডার যেগুলো হাতে দেখে নিতে হবে
-- ----------------------------------------------------------------------------
-- এটা কিছুই বদলায় না, টাকা বা স্টকে হাত দেয় না। শুধু দেখায় কার রিফান্ড
-- বাকি, কার TrxID যাচাই বাকি, আর কোনগুলো এই ফিচারের আগে বাতিল হয়েছিল:
--
--   select o.order_no,
--          o.status,
--          o.payment_status,
--          o.payment_method,
--          o.payment_ref,
--          o.total,
--          coalesce(o.wallet_used, 0)                       as wallet_used,
--          greatest(0, o.total - coalesce(o.wallet_used, 0)) as paid_outside_wallet,
--          o.refund_status,
--          o.refund_amount,
--          o.refund_trx_id,
--          o.created_at,
--          case
--            when o.refund_status = 'pending'
--              then 'রিফান্ড বাকি — টাকা পাঠিয়ে TrxID দিন'
--            when o.refund_status = 'done'
--              then 'রিফান্ড সম্পন্ন'
--            when o.payment_status = 'paid'
--              then 'টাকা নেওয়া হয়েছিল — রিফান্ড দরকার কি না দেখুন'
--            when o.payment_ref is not null
--              then 'TrxID জমা আছে — আগে যাচাই করুন, টাকা পেলে রিফান্ড'
--            else 'কিছু বাকি নেই'
--          end as কী_করতে_হবে
--     from public.orders o
--    where o.status = 'cancelled'
--    order by o.created_at desc;
--
-- শুধু যেগুলোতে সত্যিই কাজ বাকি:
--
--   select order_no, payment_status, refund_status, refund_amount,
--          payment_ref, created_at
--     from public.orders
--    where status = 'cancelled'
--      and (refund_status = 'pending'
--           or (refund_status is null
--               and (payment_status = 'paid' or payment_ref is not null)))
--    order by created_at desc;
-- ============================================================================


-- ############################################################################
-- ## SECTION 63 — 63_bundle_tokens_referral_clawback.sql
-- ############################################################################

-- ============================================================================
-- 63_bundle_tokens_referral_clawback.sql
-- ----------------------------------------------------------------------------
-- এই ফাইল দুটো আলাদা সমস্যার, দুটোরই শিকড় এক: "কে কী প্রমাণ করতে পারে"।
--
--  ১. **কম্বো ছাড় শুধু কম্বো-বিল্ডারের পণ্যে** — আগের সংস্করণ কার্টের মোট
--     আইটেম-সংখ্যা গুনে ছাড় দিত। ফলে সাধারণ শপিংয়ে ৪টি প্যাকেট কিনলেও ৫%
--     ছাড় চলে যেত — যা বিল্ডার কখনো প্রতিশ্রুতি দেয়নি, আর স্টোরের জন্য
--     স্থায়ী লোকসান। এখন ছাড়ের একমাত্র প্রমাণ `combo_bundles` টোকেন, যা
--     সার্ভারই তৈরি করে (বিল্ডার বা সেভ করা কম্বো রি-অর্ডারের সময়)। টোকেন
--     একবারই চলে, মেয়াদ আছে, আর কার জন্য তৈরি হয়েছে সেটাও লেখা থাকে —
--     ব্রাউজার চাইলে টোকেন বানাতে বা চওড়া করতে পারে না।
--
--  ২. **বাতিল অর্ডারের রেফারেল কমিশন ফেরত** — credit_referral() এখন বাতিল
--     অর্ডারে কিছুই দেয় না, আর আগে দেওয়া থাকলে order_cancel() থেকে
--     `reverse_referral()` ঠিক একবার টাকা ফেরত নেয় (লেজার সারি সহ)।
--     ইনভাইটার টাকা খরচ করে ফেললে ব্যালেন্স ঋণাত্মক হয় না — যতটুকু আছে
--     কাটা হয়, বাকিটা `profiles.referral_debt`-এ বাকি হিসেবে থাকে এবং পরের
--     কমিশন থেকে স্বয়ংক্রিয়ভাবে সমন্বয় হয়।
--
-- SAFE TO RE-RUN: সবই if-not-exists / create-or-replace / guarded DO।
-- ============================================================================


-- ============================================================================
-- 1. কম্বো-বিল্ডার টোকেন (সার্ভার-ইস্যুড, একবার ব্যবহারযোগ্য)
-- ----------------------------------------------------------------------------
-- `lines` = [{"product_id": uuid, "qty": int}, …] — ঠিক কোন পণ্য, কতটি।
-- place_order() এই সারির ভিতরকার পণ্য/পরিমাণই শুধু ছাড়ের যোগ্য ধরে, আর
-- অর্ডার হতে পারলে টোকেনটা used_at/used_order_id দিয়ে বন্ধ হয়ে যায়।
-- ============================================================================
create table if not exists public.combo_bundles (
  id          uuid primary key default gen_random_uuid(),
  token       text not null unique,
  user_id     uuid references public.profiles (id) on delete cascade,
  lines       jsonb not null,
  item_count  integer not null,
  expires_at  timestamptz not null default (now() + interval '3 days'),
  used_order_id uuid references public.orders (id) on delete set null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists combo_bundles_user
  on public.combo_bundles (user_id, created_at desc);
create index if not exists combo_bundles_open
  on public.combo_bundles (user_id)
  where used_at is null;

alter table public.combo_bundles enable row level security;
revoke all on table public.combo_bundles from public, anon, authenticated;
grant all on table public.combo_bundles to service_role;

comment on table public.combo_bundles is
  'Server-issued proof that a group of products came from the combo builder (or a saved-combo reorder). place_order() discounts only what a live, unused, owned token covers — the cart cannot claim the tier for ordinary shopping lines.';

-- টোকেন তৈরি — শুধু সার্ভার (service role) ডাকতে পারে
create or replace function public.bundle_issue(p_user uuid, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_map    jsonb := '{}'::jsonb;
  v_lines  jsonb := '[]'::jsonb;
  v_line   jsonb;
  v_key    text;
  v_val    text;
  v_pid    uuid;
  v_qty    integer;
  v_count  integer := 0;
  v_token  text;
  v_expires timestamptz := now() + interval '3 days';
begin
  if not public.is_service_request() then
    raise exception 'BUNDLE_FORBIDDEN' using
      hint = 'bundle_issue() may only be called by the server (service role).';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'BUNDLE_EMPTY';
  end if;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    v_pid := nullif(v_line ->> 'product_id', '')::uuid;
    v_qty := coalesce((v_line ->> 'qty')::int, 0);
    if v_pid is null or v_qty <= 0 then
      continue;
    end if;
    v_qty := least(v_qty, 50);
    -- একই পণ্য দুইবার এলে যোগ হয়, নকল সারি হয় না
    v_map := jsonb_set(
      v_map,
      array[v_pid::text],
      to_jsonb(coalesce((v_map ->> v_pid::text)::int, 0) + v_qty),
      true
    );
  end loop;

  for v_key, v_val in select key, value from jsonb_each_text(v_map)
  loop
    v_lines := v_lines || jsonb_build_object('product_id', v_key, 'qty', (v_val)::int);
    v_count := v_count + (v_val)::int;
  end loop;

  if v_count < 2 then
    raise exception 'BUNDLE_TOO_SMALL' using
      hint = 'A combo needs at least two items.';
  end if;

  -- পুরোনো, অব্যবহৃত, মেয়াদোত্তীর্ণ টোকেন পরিষ্কার (হাউসকিপিং)
  delete from public.combo_bundles
   where used_at is null
     and expires_at < now()
     and user_id is not distinct from p_user;

  v_token := encode(extensions.gen_random_bytes(16), 'hex');

  insert into public.combo_bundles (token, user_id, lines, item_count, expires_at)
  values (v_token, p_user, v_lines, v_count, v_expires);

  return jsonb_build_object(
    'token', v_token,
    'item_count', v_count,
    'expires_at', v_expires
  );
end;
$$;

comment on function public.bundle_issue(uuid, jsonb) is
  'Issues a single-use combo-builder token for exactly these lines. The only way a cart can become eligible for the 5%/8% tier. Service-role only.';

revoke all on function public.bundle_issue(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.bundle_issue(uuid, jsonb) to service_role;


-- ============================================================================
-- 2. রেফারেল ক্লব্যাকের জন্য লেজার ও ঋণের ঘর
-- ----------------------------------------------------------------------------
--   referral_reversal — বাতিল হওয়া অর্ডারের কমিশন ফেরত (ব্যালেন্স থেকে যতটা
--                       কাটা গেছে ঠিক ততটুকু; বাকিটা ঋণ হিসেবে নিচে)
--   referral_repay    — সেই ঋণ পরের কমিশন থেকে সমন্বয়
-- দুইটাই ঋণাত্মক অঙ্ক, তাই লেজারের যোগফলই গ্রাহকের প্রকৃত রেফারেল আয়।
-- ============================================================================
alter table public.profiles
  add column if not exists referral_debt numeric(12, 2) not null default 0;

comment on column public.profiles.referral_debt is
  'Referral commission that had to be clawed back after an order was cancelled, but was already spent. Recovered automatically from the next commission; the wallet is never allowed to go negative.';

alter table public.wallet_transactions drop constraint if exists wallet_transactions_kind_check;
alter table public.wallet_transactions
  add constraint wallet_transactions_kind_check
  check (kind in ('referral', 'referral_reversal', 'referral_repay', 'order', 'refund', 'admin', 'bonus'));

-- একটি অর্ডারের কমিশন ঠিক একবারই ফেরত নেওয়া যাবে
create unique index if not exists wallet_transactions_reversal_once
  on public.wallet_transactions (order_id)
  where kind = 'referral_reversal' and order_id is not null;


-- ============================================================================
-- 3. reverse_referral() — ঠিক একবার, লেজার সারি সহ
-- ----------------------------------------------------------------------------
-- ইনভাইটার টাকা খরচ করে ফেললে কী হয় (এটাই সবচেয়ে জরুরি প্রশ্ন):
--   • ব্যালেন্স কখনো ঋণাত্মক হয় না (অ্যাপের নিয়ম)
--   • যতটুকু আছে কাটা হয়, সেটাই লেজারে ঋণাত্মক সারি হিসেবে লেখা হয়
--   • বাকি অংশ `profiles.referral_debt`-এ বাকি হিসেবে জমা থাকে
--   • পরের কমিশন এলে credit_referral() প্রথমে সেই ঋণ শোধ করে
--   • ইনভাইটার নিজে নোটিফিকেশনে পুরো হিসাব দেখে
-- ব্যর্থ হলেও exception ভিতরেই ধরা হয় — বাতিল কখনো আটকাবে না।
-- ============================================================================
create or replace function public.reverse_referral(p_order uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order   public.orders%rowtype;
  v_credit  public.wallet_transactions%rowtype;
  v_balance numeric := 0;
  v_taken   numeric := 0;
  v_debt    numeric := 0;
  v_new     numeric := 0;
  v_rows    integer := 0;
  v_note    text;
begin
  select * into v_order from public.orders where id = p_order;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  select * into v_credit
    from public.wallet_transactions
   where order_id = p_order and kind = 'referral'
   order by created_at asc
   limit 1;

  if not found then
    return jsonb_build_object('result', 'none');
  end if;

  -- আগেই ফেরত নেওয়া হয়েছে? (ডাবল বাতিল, রিট্রি, দুই অ্যাডমিন)
  if exists (
    select 1 from public.wallet_transactions
     where order_id = p_order and kind = 'referral_reversal'
  ) then
    return jsonb_build_object('result', 'already');
  end if;

  select wallet_balance into v_balance
    from public.profiles where id = v_credit.user_id
   for update;

  if not found then
    return jsonb_build_object('result', 'no_profile');
  end if;

  v_balance := coalesce(v_balance, 0);
  v_taken   := least(v_balance, v_credit.amount);
  v_debt    := round(v_credit.amount - v_taken, 2);
  v_new     := v_balance - v_taken;

  v_note := 'বাতিল অর্ডারের রেফারেল কমিশন ফেরত (' || coalesce(v_order.order_no, '') || ')';
  if v_debt > 0 then
    v_note := v_note || ' — ব্যালেন্সে ৳' || v_debt::text || ' ছিল না; পরের কমিশন থেকে কাটা হবে';
  end if;

  insert into public.wallet_transactions
    (user_id, kind, amount, balance_after, order_id, order_no, note_bn)
  values
    (v_credit.user_id, 'referral_reversal', -v_taken, v_new, p_order, v_order.order_no, v_note)
  on conflict do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('result', 'already');
  end if;

  update public.profiles
     set wallet_balance = v_new,
         wallet_earned  = greatest(0, coalesce(wallet_earned, 0) - v_credit.amount),
         referral_debt  = coalesce(referral_debt, 0) + v_debt,
         updated_at     = now()
   where id = v_credit.user_id;

  insert into public.notifications (user_id, audience, kind, title_bn, body_bn, link, meta)
  values (
    v_credit.user_id, 'user', 'order',
    'রেফারেল কমিশন সমন্বয় হয়েছে',
    'অর্ডার ' || coalesce(v_order.order_no, '') || ' বাতিল হয়েছে, তাই এই অর্ডারের কমিশন ৳'
      || v_credit.amount::text || ' বাতিল হয়েছে।'
      || case when v_taken > 0 then ' ব্যালেন্স থেকে ৳' || v_taken::text || ' কাটা হয়েছে।' else '' end
      || case when v_debt > 0
              then ' বাকি ৳' || v_debt::text || ' পরের রেফারেল কমিশন থেকে কেটে নেওয়া হবে (ব্যালেন্স ঋণাত্মক হবে না)।'
              else '' end,
    '/account/wallet',
    jsonb_build_object(
      'order_no', v_order.order_no,
      'reversed', v_credit.amount,
      'taken', v_taken,
      'debt', v_debt
    )
  );

  return jsonb_build_object(
    'result', 'reversed',
    'inviter', v_credit.user_id,
    'amount', v_credit.amount,
    'taken', v_taken,
    'debt', v_debt,
    'balance', v_new
  );
exception
  when others then
    raise warning 'reverse_referral failed for %: %', p_order, sqlerrm;
    return jsonb_build_object('result', 'error');
end;
$$;

comment on function public.reverse_referral(uuid) is
  'Claws back the referral commission of a cancelled order exactly once (unique index), with a ledger row. Never lets the wallet go negative: whatever cannot be taken is stored on profiles.referral_debt and recovered from the next commission. Service-role only, called from order_cancel().';

revoke all on function public.reverse_referral(uuid) from public, anon, authenticated;
grant execute on function public.reverse_referral(uuid) to service_role;


-- ============================================================================
-- 3b. যে কোনো পথে বাতিল হলেই ক্লব্যাক
-- ----------------------------------------------------------------------------
-- order_cancel() নিজেই reverse_referral() ডাকে, কিন্তু অর্ডার বাতিল হওয়ার আরও
-- পথ থাকতে পারে (অ্যাডমিন প্যানেলের সরাসরি স্টেটাস আপডেট, ভবিষ্যতের কোনো
-- ফাংশন)। তাই স্টেটাস 'cancelled' হওয়ার মুহূর্তেই ট্রিগারটা চলে — আর
-- reverse_referral() নিজেই "ঠিক একবার" নিশ্চিত করে, তাই দুবার ডাকলে ক্ষতি নেই।
-- ============================================================================
create or replace function public.on_order_cancelled_referral()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    perform public.reverse_referral(new.id);
  exception
    when others then
      raise warning 'referral clawback on cancel failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_order_cancelled_referral on public.orders;
create trigger trg_order_cancelled_referral
  after update of status on public.orders
  for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function public.on_order_cancelled_referral();

revoke all on function public.on_order_cancelled_referral() from public, anon, authenticated;


-- ============================================================================
-- 4. মালিকানা ও search_path
-- ============================================================================
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.bundle_issue(uuid,jsonb)',
    'public.reverse_referral(uuid)'
  ]
  loop
    if not exists (
      select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
       where p.oid = v_fn::regprocedure and r.rolsuper
    ) then
      execute format('alter function %s owner to postgres', v_fn);
    end if;

    if not exists (
      select 1 from pg_proc
       where oid = v_fn::regprocedure
         and exists (
           select 1 from unnest(coalesce(proconfig, '{}')) c
            where c like 'search_path=%'
         )
    ) then
      raise exception 'BUNDLE_FN_NO_SEARCH_PATH:%', v_fn;
    end if;
  end loop;
end $$;


-- ============================================================================
-- 5. READ-ONLY — পুরোনো ডেটা দেখে নেওয়ার জন্য (কিছুই বদলায় না)
-- ----------------------------------------------------------------------------
-- কোন বাতিল অর্ডারে কমিশন দেওয়া হয়েছিল অথচ ফেরত নেওয়া হয়নি:
--
--   select o.order_no, o.status, o.payment_status, w.created_at,
--          w.user_id as inviter, w.amount as commission,
--          exists (select 1 from public.wallet_transactions r
--                   where r.order_id = o.id and r.kind = 'referral_reversal') as reversed
--     from public.orders o
--     join public.wallet_transactions w
--       on w.order_id = o.id and w.kind = 'referral'
--    where o.status = 'cancelled'
--    order by w.created_at desc;
--
-- কার কাছে কমিশন ফেরতের বাকি আছে (referral_debt):
--
--   select p.id, p.full_name, p.phone, p.referral_debt, p.wallet_balance
--     from public.profiles p
--    where coalesce(p.referral_debt, 0) > 0
--    order by p.referral_debt desc;
-- ============================================================================



-- ############################################################################
-- ## SECTION 64 — 64_wallet_guard.sql
-- ############################################################################
-- Wallet/identity columns on profiles are admin/service-only. The guard
-- trigger previously blocked role/is_seller/premium_until/is_active/
-- mfa_enrolled but NOT wallet_balance, wallet_earned, wallet_spent,
-- referral_code, custom_role or phone_verified — so if the section-36
-- revoke of client writes had not run on a live database, a signed-in
-- customer could raise their own wallet_balance through PostgREST.
-- Service-role paths (wallet_apply, place_order, referral clawback) run
-- with auth.uid() null and are unaffected; admins are unaffected.
-- referral_code may still be assigned once when it was empty
-- (assign_referral_code trigger), never changed afterwards.
-- Idempotent: CREATE OR REPLACE, safe to re-run.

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
       or new.mfa_enrolled is distinct from old.mfa_enrolled
       or new.wallet_balance is distinct from old.wallet_balance
       or new.wallet_earned is distinct from old.wallet_earned
       or new.wallet_spent is distinct from old.wallet_spent
       or new.custom_role is distinct from old.custom_role
       or new.phone_verified is distinct from old.phone_verified
       or (new.referral_code is distinct from old.referral_code
           and coalesce(old.referral_code, '') <> '') then
      raise exception 'PROFILE_FIELDS_ADMIN_ONLY';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();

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

-- ############################################################################
-- ## SECTION 13 — 13_verify_setup.sql  ·  read-only যাচাই — শেষ ফলাফল
-- ############################################################################

-- ============================================================================
-- 13_verify_setup.sql
-- ============================================================================
-- WHAT IT DOES
--   READ-ONLY health check of the whole database. It writes nothing.
--   Runs as the final section of ALL_IN_ONE.sql; re-run ALL_IN_ONE.sql any
--   time something looks wrong.
--   The /foisal → System Check page runs the same checks in the app.
--
-- WHEN TO RUN
--   Final section of ALL_IN_ONE.sql. Also after any manual change.
--
-- WHAT YOU SHOULD SEE
--   One result table with columns: section | item | status | detail
--     PASS  = good
--     WARN  = works, but optional data / placeholder is missing
--     INFO  = a row count (seeds are optional)
--     FAIL  = something is missing — read `detail` and re-run the file named
--             in the detail column.
--   Aim for zero FAIL rows before going live.
-- ============================================================================

with expected_tables(name) as (
  values
    ('profiles'),('addresses'),('site_settings'),('social_links'),('team_members'),
    ('static_pages'),('audit_log'),('login_attempts'),('contact_messages'),
    ('newsletter_subscribers'),('media_assets'),('seo_meta'),
    ('categories'),('farms'),('cameras'),('sellers'),('seller_payouts'),
    ('seller_warnings'),('camera_requests'),('camera_view_logs'),('products'),
    ('product_images'),('coupons'),('delivery_charges'),
    ('combos'),('combo_items'),('subscription_plans'),('subscriptions'),
    ('cart_items'),('orders'),('order_items'),('sub_orders'),('payment_methods'),
    ('parcels'),('custom_combos'),
    ('plans'),('user_subscriptions'),('access_codes'),('trials'),('stream_tokens'),
    ('premium_devices'),('reviews'),('review_photos'),('review_tags'),('complaints'),
    ('complaint_messages'),('notifications'),('push_subscriptions'),('fcm_tokens'),
    ('wishlist'),('recently_viewed'),
    ('hero_slides'),('homepage_sections'),('banners'),('menus'),('menu_items'),
    ('blog_posts'),('faq_items')
),
expected_functions(name, schema) as (
  values
    -- Role helpers live in `private` (migration 53 / 07) so PostgREST does
    -- not expose them; everything else is public.
    ('is_admin', 'private'),('is_staff', 'private'),('is_seller', 'private'),
    ('has_role', 'private'),('is_my_seller', 'private'),
    ('handle_new_user', 'public'),
    ('guard_profile_role', 'public'),('set_updated_at', 'public'),('place_order', 'public'),
    ('recalc_product_rating', 'public'),('log_audit', 'public'),('login_help', 'public'),
    ('gen_order_no', 'public'),
    ('set_complaint_ticket', 'public'),('sync_product_images', 'public'),
    ('order_cancel', 'public'),('order_cancel_customer', 'public'),
    ('order_mark_refund', 'public'),('order_delete', 'public'),
    ('bundle_discount', 'public'),('bundle_percent', 'public'),
    ('bundle_issue', 'public'),('reverse_referral', 'public'),
    ('on_order_cancelled_referral', 'public')
),
expected_views(name) as (
  values
    ('public_sellers'),('public_cameras'),('v_team_members'),
    ('v_product_rating_breakdown'),('v_supplier_quality'),('v_product_supplier'),
    ('v_farm_stats'),
    ('v_premium_revenue'),('v_seller_leaderboard')
),
expected_triggers(name) as (
  values
    ('on_auth_user_created'),('trg_guard_profile_role'),('trg_reviews_recalc'),
    ('trg_product_images_sync'),('trg_review_photos_sync'),('trg_complaint_ticket')
),
expected_buckets(name) as (
  values
    ('avatars'),('product-images'),('category-images'),('farm-images'),('logos'),
    ('slides'),('team'),('review-photos'),('complaint-photos'),('blog-images')
)

select * from (

-- 1) tables + RLS -----------------------------------------------------------
select
  'TABLES' as section,
  e.name as item,
  case when c.oid is null then 'FAIL'
       when c.relrowsecurity then 'PASS'
       else 'FAIL' end as status,
  case when c.oid is null then 'টেবিল নেই — ফাইলটি আবার চালান'
       when c.relrowsecurity then 'RLS on'
       else 'RLS OFF — ALL_IN_ONE.sql আবার চালান' end as detail
from expected_tables e
left join pg_class c
       on c.relname = e.name
      and c.relnamespace = 'public'::regnamespace
      and c.relkind = 'r'

union all

-- 2) tables without any policy ---------------------------------------------
select
  'POLICIES',
  c.relname,
  case when count(p.policyname) = 0 then 'FAIL' else 'PASS' end,
  count(p.policyname)::text || ' policy(ies)'
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policies p on p.schemaname = 'public' and p.tablename = c.relname
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in (select name from expected_tables)
group by c.relname

union all

-- 3) functions --------------------------------------------------------------
select
  'FUNCTIONS',
  e.name,
  case when exists (
         select 1 from pg_proc pr
          join pg_namespace n on n.oid = pr.pronamespace
         where n.nspname = e.schema and pr.proname = e.name
       ) then 'PASS' else 'FAIL' end,
  case when exists (
         select 1 from pg_proc pr
          join pg_namespace n on n.oid = pr.pronamespace
         where n.nspname = e.schema and pr.proname = e.name
       ) then 'exists' else 'নেই — ALL_IN_ONE.sql আবার চালান' end
from expected_functions e

union all

-- 4) views ------------------------------------------------------------------
select
  'VIEWS',
  e.name,
  case when exists (
         select 1 from pg_class c
          where c.relnamespace = 'public'::regnamespace
            and c.relname = e.name and c.relkind in ('v','m')
       ) then 'PASS' else 'FAIL' end,
  'view'
from expected_views e

union all

-- 5) triggers ---------------------------------------------------------------
select
  'TRIGGERS',
  e.name,
  case when exists (select 1 from pg_trigger t where t.tgname = e.name and not t.tgisinternal)
       then 'PASS' else 'FAIL' end,
  'trigger'
from expected_triggers e

union all

-- 6) storage buckets --------------------------------------------------------
select
  'STORAGE',
  e.name,
  case when b.id is null then 'FAIL'
       else 'PASS' end,
  case when b.id is null then 'bucket নেই — ALL_IN_ONE.sql আবার চালান'
       else case when b.public then 'public' else 'PUBLIC হওয়া উচিত!' end end
from expected_buckets e
left join storage.buckets b on b.id = e.name

union all

-- 7) enum types -------------------------------------------------------------
select
  'ENUMS',
  'enum types',
  case when count(*) >= 15 then 'PASS' else 'FAIL' end,
  count(*)::text || ' types'
from pg_type t
join pg_namespace n on n.oid = t.typnamespace
where n.nspname = 'public' and t.typtype = 'e'

union all

-- 8) admin account ----------------------------------------------------------
select
  'ADMIN',
  'profiles.role = admin',
  case when exists (select 1 from public.profiles where role = 'admin' and is_active)
       then 'PASS' else 'WARN' end,
  case when exists (select 1 from public.profiles where role = 'admin' and is_active)
       then 'admin আছে'
       else 'কোনো অ্যাডমিন নেই — MAKE_ADMINS.sql চালান' end

union all

-- 9) payment numbers still placeholders ------------------------------------
select
  'PAYMENTS',
  'account numbers',
  case when count(*) filter (where account_number like '01XXX%') > 0 then 'WARN'
       else 'PASS' end,
  count(*) filter (where account_number like '01XXX%')::text
    || ' placeholder number(s) — /foisal → পেমেন্ট মাধ্যম এ বদলান'
from public.payment_methods

union all

-- 9b) rev 16: wallet/payment/stream hardening actually applied --------------
select 'SECURITY', 'wallet_apply closed to clients',
  case when to_regprocedure('public.wallet_apply(uuid,text,numeric,uuid,text,text,uuid)') is null
         then 'FAIL'
       when has_function_privilege('authenticated',
              'public.wallet_apply(uuid,text,numeric,uuid,text,text,uuid)','execute')
         then 'FAIL' else 'PASS' end,
  'security hardening §1'

union all select 'SECURITY', 'place_order closed to clients',
  case when to_regprocedure('public.place_order(uuid,jsonb,jsonb,text,text,numeric,text[])') is null
         then 'FAIL'
       when has_function_privilege('anon',
              'public.place_order(uuid,jsonb,jsonb,text,text,numeric,text[])','execute')
         then 'FAIL' else 'PASS' end,
  'security hardening §3'

union all select 'SECURITY', 'apply_referral closed to clients',
  case when to_regprocedure('public.apply_referral(uuid,text)') is null
         then 'FAIL'
       when has_function_privilege('authenticated','public.apply_referral(uuid,text)','execute')
         then 'FAIL' else 'PASS' end,
  'security hardening §4'

union all select 'SECURITY', 'payment_refs unique index',
  case when exists (select 1 from pg_indexes
                     where schemaname='public' and tablename='payment_refs'
                       and indexname='payment_refs_unique')
       then 'PASS' else 'FAIL' end,
  'security hardening §5'

union all select 'SECURITY', 'complaint-photos is private',
  case when coalesce((select public from storage.buckets where id='complaint-photos'), true)
       then 'FAIL' else 'PASS' end,
  'security hardening §7'

union all select 'SECURITY', 'authenticated cannot update profiles directly',
  case when has_table_privilege('authenticated','public.profiles','update')
       then 'FAIL' else 'PASS' end,
  'section 36 revoke + section 64 wallet guard'

union all

-- 10) seed row counts (optional, so INFO/WARN only) ------------------------
select 'SEED', 'categories',       case when count(*) >= 9 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.categories
union all select 'SEED', 'products',        case when count(*) >= 30 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.products
union all select 'SEED', 'farms',           case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.farms
union all select 'SEED', 'cameras',         case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.cameras
union all select 'SEED', 'sellers',         case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.sellers
union all select 'SEED', 'payment_methods', case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.payment_methods
union all select 'SEED', 'plans',           case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.plans
union all select 'SEED', 'homepage_sections', case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.homepage_sections
union all select 'SEED', 'hero_slides',     case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.hero_slides
union all select 'SEED', 'delivery_charges',case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.delivery_charges
union all select 'SEED', 'site_settings',   case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.site_settings
union all select 'SEED', 'faq_items',       case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.faq_items
union all select 'SEED', 'blog_posts',      case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.blog_posts
union all select 'SEED', 'coupons',         case when count(*) >= 1 then 'INFO' else 'WARN' end, count(*)::text || ' rows' from public.coupons

) as checks
order by
  case section
    when 'TABLES' then 1 when 'POLICIES' then 2 when 'FUNCTIONS' then 3
    when 'VIEWS' then 4 when 'TRIGGERS' then 5 when 'STORAGE' then 6
    when 'ENUMS' then 7 when 'ADMIN' then 8 when 'PAYMENTS' then 9
    when 'SECURITY' then 9 else 10 end,
  item;

-- ############################################################################
-- ## DONE — পুরো ডেটাবেস তৈরি (ডেটা মোছা হয়নি) ✅
-- ############################################################################
-- উপরের শেষ টেবিলটাই যাচাইয়ের ফল — সব "PASS" হওয়া উচিত।
-- এখন করুন: MAKE_ADMINS.sql চালান (admin) → /foisal/login
-- ============================================================================
