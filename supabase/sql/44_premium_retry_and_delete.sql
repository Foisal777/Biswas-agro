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
