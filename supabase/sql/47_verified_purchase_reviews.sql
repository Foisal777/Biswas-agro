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
