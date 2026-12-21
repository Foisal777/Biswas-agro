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

  if p_kind is null or p_kind not in ('order', 'subscription', 'preorder') then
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
