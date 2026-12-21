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
