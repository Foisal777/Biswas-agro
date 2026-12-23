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
