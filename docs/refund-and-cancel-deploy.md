# রিফান্ড, গ্রাহক-বাতিল ও কম্বো ছাড় — লাইভ ডেটাবেসে চালানোর ধাপ

> **এই কাজে প্রোডাকশনে কিছু চালানো হয়নি।** নিচের স্টেটমেন্টগুলোই একমাত্র কাজ —
> Supabase SQL editor-এ (`qeutvdkivvjiffprmgiw`) চালাবেন, নাহলে নতুন কলামগুলো না
> থাকায় গ্রাহক-বাতিল ও রিফান্ড রুট ৫০৩ দেবে (অর্ডার নষ্ট হবে না, কিন্তু বাতিলও হবে না)।
>
> প্রতিটি ধাপ **আবার চালানো নিরাপদ** (`add column if not exists`,
> `create or replace`, guarded `DO`)। কিছুই মুছে ফেলা হয় না।

সোর্স: `supabase/sql/ALL_IN_ONE.sql` → **SECTION 62 — 62_refunds_bundle_premium.sql**.
নতুন ফাইলে ওই সেকশনটা নিজে থেকেই আছে; নিচে আলাদা করে শুধু যেটুকু দরকার।

---

## ১. রিফান্ডের কলাম + কম্বো ছাড়ের কলাম

```sql
alter table public.orders
  add column if not exists refund_status   text,
  add column if not exists refund_amount   numeric(12, 2),
  add column if not exists refund_method   text,
  add column if not exists refund_trx_id   text,
  add column if not exists refunded_at     timestamptz,
  add column if not exists refunded_by     uuid references public.profiles (id) on delete set null,
  add column if not exists bundle_discount numeric(12, 2) not null default 0,
  add column if not exists bundle_percent  integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_refund_status_check') then
    alter table public.orders
      add constraint orders_refund_status_check
      check (refund_status is null or refund_status in ('pending', 'done'));
  end if;
end $$;

create index if not exists orders_refund_pending
  on public.orders (created_at desc)
  where refund_status = 'pending';
```

## ২. কম্বো-বিল্ডারের ছাড়ের ফাংশন (সার্ভারের সত্য)

```sql
create or replace function public.bundle_percent(p_qty integer)
returns integer language sql immutable as $$
  select case
           when coalesce(p_qty, 0) >= 7 then 8
           when coalesce(p_qty, 0) >= 4 then 5
           else 0
         end;
$$;

create or replace function public.bundle_discount(p_qty integer, p_subtotal numeric)
returns numeric language sql immutable as $$
  select round(least(300, greatest(0, coalesce(p_subtotal, 0))
                          * public.bundle_percent(p_qty) / 100.0), 2);
$$;

revoke all on function public.bundle_percent(integer) from public;
revoke all on function public.bundle_discount(integer, numeric) from public;
```

## ৩. গ্রাহকের নিজের বাতিল (শুধু received / packing, রো-লকের ভিতরে)

```sql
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
    raise exception 'ORDER_FORBIDDEN'
      using hint = 'order_cancel_customer() may only be called by the server (service role).';
  end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('result', 'already', 'status', 'cancelled');
  end if;
  if v_order.status = 'delivered' then
    return jsonb_build_object('result', 'delivered', 'status', 'delivered');
  end if;
  if v_order.status not in ('received', 'packing') then
    raise exception 'ORDER_ALREADY_SHIPPED'
      using hint = 'A customer may cancel only while the order is received or packing.';
  end if;

  v_result := public.order_cancel(p_order, v_reason, null);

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

revoke all on function public.order_cancel_customer(uuid, text) from public, anon, authenticated;
grant execute on function public.order_cancel_customer(uuid, text) to service_role;
```

## ৪. `order_mark_refund()` — "টাকা পাঠিয়েছি" একবারই

```sql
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
    raise exception 'ORDER_FORBIDDEN'
      using hint = 'order_mark_refund() may only be called by the server (service role).';
  end if;

  if v_trx is null then
    raise exception 'REFUND_TRX_REQUIRED'
      using hint = 'A manual refund must record the transaction id of the transfer.';
  end if;

  if p_actor is not null then
    select role, email into v_role, v_email from public.profiles where id = p_actor;
    if v_role is null or v_role not in ('admin', 'manager', 'staff') then
      raise exception 'ORDER_ACTOR_FORBIDDEN';
    end if;
  end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status <> 'cancelled' then raise exception 'ORDER_NOT_CANCELLED'; end if;
  if v_order.refund_status = 'done' then raise exception 'ORDER_REFUND_DONE'; end if;
  if coalesce(v_order.refund_status, '') <> 'pending' then
    raise exception 'ORDER_REFUND_NOT_REQUIRED';
  end if;

  v_amount := coalesce(v_order.refund_amount,
    round(greatest(0, coalesce(v_order.total, 0) - coalesce(v_order.wallet_used, 0)), 2));
  if coalesce(v_amount, 0) <= 0 then raise exception 'ORDER_REFUND_NOT_REQUIRED'; end if;

  v_method := coalesce(nullif(trim(p_method), ''), v_order.payment_method, 'manual');

  update public.orders
     set refund_status = 'done', refund_amount = v_amount, refund_method = v_method,
         refund_trx_id = upper(v_trx), refunded_at = now(), refunded_by = p_actor,
         payment_status = 'refunded', updated_at = now()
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
    'result', 'refunded', 'order_no', v_after.order_no,
    'refund_amount', v_after.refund_amount, 'refund_method', v_after.refund_method,
    'refund_trx_id', v_after.refund_trx_id, 'refunded_at', v_after.refunded_at,
    'payment_status', v_after.payment_status);
end;
$$;

revoke all on function public.order_mark_refund(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.order_mark_refund(uuid, uuid, text, text) to service_role;
```

## ৫. মাসিক প্যাকেজের TrxID — payment_refs-এ `package`

```sql
alter table public.payment_refs drop constraint if exists payment_refs_kind_check;
alter table public.payment_refs
  add constraint payment_refs_kind_check
  check (kind in ('order', 'subscription', 'preorder', 'package'));
```

পুরোনো `subscriptions.payment_ref`-গুলো backfill (আগে এগুলো কোথাও পাহারায় ছিল না):

```sql
-- পুরোনো ডুপ্লিকেট থাকলে unique index ফেল করবে — সবচেয়ে পুরোনোটা রাখা হয়,
-- বাকিরা legacy-duplicate: প্রিফিক্স পেয়ে বাইরে সরে যায় (কিছু মোছা হয় না)।
do $$
declare r record; v_count integer := 0;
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
  raise notice 'deduped %', v_count;
end $$;

insert into public.payment_refs (ref, kind, target_id, user_id, created_at)
select public.payment_ref_key(s.payment_ref), 'package', s.id, s.user_id, s.created_at
  from public.subscriptions s
 where s.payment_ref is not null
   and public.payment_ref_key(s.payment_ref) is not null
   and s.payment_ref not like 'legacy-duplicate:%'
on conflict (ref) do nothing;
```

## ৬. তিনটি ফাংশন নতুন করে তৈরি (বডি বদলেছে)

`ALL_IN_ONE.sql`-এর ভিতরে **ইতিমধ্যে বদলানো** — লাইভে শুধু ওই তিনটা ফাংশন
আবার চালাতে হবে, পুরো ফাইল নয়:

| ফাংশন | কী বদলেছে |
|---|---|
| `place_order(uuid,jsonb,jsonb,text,text,numeric)` | কম্বো ছাড় সার্ভারে হিসাব হয়; `bundle_discount` / `bundle_percent` কলামে বসে |
| `order_cancel(uuid,text,uuid)` | paid অর্ডারে আর `refunded` হয় না — `refund_status='pending'` + `refund_amount = total − wallet_used` |
| `order_delete(uuid,uuid,boolean)` | রিফান্ড বাকি থাকলে ফোর্স ডিলিটও আটকায় (`ORDER_REFUND_PENDING`) |
| `payment_submit(text,uuid,text,uuid)` | `p_kind='package'` (মাসিক প্যাকেজ) একই claim-পথে |

সবচেয়ে সহজ ও নিরাপদ: `supabase/sql/ALL_IN_ONE.sql` পুরোটা আরেকবার চালান —
ফাইলটা পুরোপুরি idempotent (CI-তে দুইবার চালিয়ে যাচাই করা হয়)।

---

## ৭. READ-ONLY — পুরোনো বাতিল অর্ডার যেগুলো হাতে দেখে নিতে হবে

কিছুই বদলায় না, টাকা বা স্টকে হাত দেয় না। শুধু দেখায় কার রিফান্ড বাকি:

```sql
select o.order_no,
       o.status,
       o.payment_status,
       o.payment_method,
       o.payment_ref,
       o.total,
       coalesce(o.wallet_used, 0)                        as wallet_used,
       greatest(0, o.total - coalesce(o.wallet_used, 0)) as paid_outside_wallet,
       o.refund_status,
       o.refund_amount,
       o.refund_trx_id,
       o.created_at,
       case
         when o.refund_status = 'pending'
           then 'রিফান্ড বাকি — টাকা পাঠিয়ে TrxID দিন'
         when o.refund_status = 'done'
           then 'রিফান্ড সম্পন্ন'
         when o.payment_status = 'paid'
           then 'টাকা নেওয়া হয়েছিল — রিফান্ড দরকার কি না দেখুন'
         when o.payment_ref is not null
           then 'TrxID জমা আছে — আগে যাচাই করুন, টাকা পেলে রিফান্ড'
         else 'কিছু বাকি নেই'
       end as কী_করতে_হবে
  from public.orders o
 where o.status = 'cancelled'
 order by o.created_at desc;
```

শুধু যেগুলোতে সত্যিই কাজ বাকি:

```sql
select order_no, payment_status, refund_status, refund_amount, payment_ref, created_at
  from public.orders
 where status = 'cancelled'
   and (refund_status = 'pending'
        or (refund_status is null
            and (payment_status = 'paid' or payment_ref is not null)))
 order by created_at desc;
```

---

## যা ইচ্ছাকৃতভাবে করা হয়নি

- **কোনো গেটওয়ে রিফান্ড API নেই।** কোনো অর্ডার নিজে থেকে "refunded" হয় না —
  `payment_status='refunded'` হয় শুধু `order_mark_refund()`-এ, অর্থাৎ অ্যাডমিন
  হাতে টাকা পাঠিয়ে TrxID দেওয়ার পর।
- **ডেলিভারি হয়ে যাওয়া অর্ডার** (`BA-261224-0001..0008` সহ) ছোঁয়া হয়নি; কোনো
  write statement লাইভ ডেটাবেসে চালানো হয়নি।
- **পুরোনো বাতিল অর্ডারের টাকা** নিজে থেকে "রিফান্ড বাকি" হিসেবে চিহ্নিত হয়নি —
  সেগুলো উপরের read-only কোয়েরি দেখে হাতে ঠিক করবেন (অ্যাডমিন প্যানেলের
  "রিফান্ড সম্পন্ন করুন" বোতাম কাজ করবে `refund_status='pending'` থাকলে)।
