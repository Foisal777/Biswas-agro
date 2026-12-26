# কম্বো ছাড় · রেফারেল ক্লব্যাক · অ্যাডমিন গার্ড — লাইভ ডেটাবেসে চালানোর SQL

**কিছুই প্রোডাকশনে চালানো হয়নি।** এই ডকুমেন্টের কোনো স্টেটমেন্ট এই রিপো থেকে
অটোমেটিকভাবে কোথাও যায় না — আপনি নিজে Supabase SQL Editor-এ বসিয়ে চালাবেন
(live project: `qeutvdkivvjiffprmgiw`), তারপর অ্যাপ ডিপ্লয় করবেন।

| # | সমস্যা | সমাধান | কোথায় |
|---|--------|---------|--------|
| ১ | কার্টে ৪টি আইটেম থাকলেই ৫% ছাড় — কম্বো বিল্ডার ছাড়া অন্য কার্টেও | ছাড়ের একমাত্র প্রমাণ সার্ভার-ইস্যুড, এক-বার-ব্যবহারযোগ্য `combo_bundles` টোকেন | ধাপ ১ + ধাপ ৩ |
| ২ | বাতিল অর্ডারের কমিশনও ইনভাইটারকে দেওয়া হচ্ছিল | `credit_referral()` বাতিল অর্ডারে কিছুই দেয় না | ধাপ ২ |
| ৩ | বাতিল হলে আগে দেওয়া কমিশন ফেরত নেওয়ার উপায় ছিল না | `reverse_referral()` — ঠিক একবার, লেজার সারি সহ; খরচ হয়ে গেলে `profiles.referral_debt` | ধাপ ১ |
| ৪ | অ্যাডমিন প্যানেল একই সময়ে বাতিল হওয়া অর্ডারকে আবার "shipped" করে দিতে পারত | রাইট কন্ডিশনাল (যে স্টেটাস পড়া হয়েছিল তার উপর) + শুদ্ধ গার্ড | শুধু অ্যাপ কোড — কোনো SQL লাগে না |

> ধাপ ১ → ২ → ৩ ক্রমে চালান। প্রতিটি ব্লক **আবার চালানো নিরাপদ** (idempotent)।

---

## ০. আগে দেখে নিন (read-only — কিছুই বদলায় না)

```sql
-- বর্তমানে কোন কোন বাতিল অর্ডারে কমিশন দেওয়া হয়ে আছে:
select o.order_no, o.status, o.payment_status, w.amount as commission, w.created_at
  from public.orders o
  join public.wallet_transactions w on w.order_id = o.id and w.kind = 'referral'
 where o.status = 'cancelled'
 order by w.created_at desc;

-- ভুল করে দেওয়া কম্বো ছাড়ের আর্থিক আকার:
select count(*) as orders, coalesce(sum(bundle_discount), 0) as taka
  from public.orders where coalesce(bundle_discount, 0) > 0;

-- নতুন অবজেক্ট আগে থেকেই আছে কি না:
select to_regprocedure('public.bundle_issue(uuid,jsonb)')      as bundle_issue,
       to_regprocedure('public.reverse_referral(uuid)')        as reverse_referral,
       to_regprocedure('public.place_order(uuid,jsonb,jsonb,text,text,numeric,text[])') as place_order_7,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'profiles'
                  and column_name = 'referral_debt')           as has_referral_debt;
```

---

## ধাপ ১. টোকেন টেবিল, রেফারেল ঋণ, ক্লব্যাক ফাংশন ও ক্যান্সেল ট্রিগার

> এই ব্লকে একটা `create unique index` আর একটা `check constraint` আছে — কয়েক
> সেকেন্ডের জন্য `wallet_transactions`-এ লেখা আটকে থাকতে পারে। তাই কম ব্যস্ত
> সময়ে (রাতের দিকে) চালানো ভালো।

```sql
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
```

---

## ধাপ ২. `credit_referral()` — বাতিল অর্ডারে কিছুই নয়, আর ঋণ শোধ

পুরো ফাংশনটা নিচেরটা দিয়ে **রিপ্লেস** হবে (`create or replace`)। দুটো নতুন আচরণ:

* `if v_order.status = 'cancelled' then return; end if;` — পেমেন্ট পরে
  ভেরিফাই হলেও (রিফান্ডের জন্য যেটা দরকার) ইনভাইটার কিছু পায় না।
* কমিশন দেওয়ার পরে `profiles.referral_debt > 0` থাকলে সেটা এই কমিশন থেকেই
  কেটে নেওয়া হয় (`referral_repay` লেজার সারি সহ)।

```sql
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
```

```sql
revoke execute on function public.credit_referral(uuid) from public, anon, authenticated;
grant execute on function public.credit_referral(uuid) to service_role;
```

---

## ধাপ ৩. `place_order()` — শুধু টোকেন-কভার করা লাইনেই ছাড়

⚠️ **তিনটি ব্লক আলাদা আলাদা চালান, এই ক্রমে।** আগে ৬-আর্গুমেন্টের ভার্সনটা
ড্রপ করতে হবে, নাহলে PostgREST দুটো ওভারলোড দেখে
"could not choose the best candidate function" দেবে।

```sql
drop function if exists public.place_order(uuid, jsonb, jsonb, text, text);
drop function if exists public.place_order(uuid, jsonb, jsonb, text, text, numeric);
```

```sql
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
       • here each token is re-read from its own row: unused, unexpired and
         owned by this customer. Its stored lines say exactly which products
         and how many are covered.
     Anything else — a token this customer does not own, one already spent on
     another order, an expired one, a hand-written string — contributes
     nothing. The amount is then computed from the SERVER prices of the
     covered lines, so a client price is irrelevant.
     Like a coupon the discount is store-funded: sellers are paid on the gross. */
  v_bundle_qty := 0;
  v_bundle_base := 0;
  v_claimed := '{}'::jsonb;

  if p_bundles is not null and coalesce(array_length(p_bundles, 1), 0) > 0 then
    foreach v_token in array p_bundles
    loop
      v_bundle_lines := null;
      select b.lines into v_bundle_lines
        from public.combo_bundles b
       where b.token = v_token
         and b.used_at is null
         and b.expires_at > now()
         and b.user_id is not distinct from p_user
       limit 1;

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

  /* Each token is single-use: the same bundle can never discount two orders. */
  if coalesce(array_length(v_used_tokens, 1), 0) > 0 then
    update public.combo_bundles
       set used_order_id = v_order_id,
           used_at = now()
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
```

```sql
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
```

```sql
revoke execute on function public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[]) from public, anon, authenticated;
grant execute on function public.place_order(uuid, jsonb, jsonb, text, text, numeric, text[]) to service_role;

revoke execute on function public.credit_referral(uuid) from public, anon, authenticated;
grant execute on function public.credit_referral(uuid) to service_role;
```

> গার্ড ব্লকটা (`ORDER_FORBIDDEN`) আগেই বসানো থাকলে নিজেই `return` করে — তাই
> নিশ্চিন্তে আবার চালানো যায়। এটা বাদ দিলে ব্রাউজার নিজের হয়ে অন্যের `p_user`
> পাঠিয়ে অর্ডার করতে পারবে, তাই **বাদ দেবেন না**।

---

## ধাপ ৪. পরে যাচাই (read-only)

```sql
select to_regprocedure('public.bundle_issue(uuid,jsonb)')   is not null as bundle_issue,
       to_regprocedure('public.reverse_referral(uuid)')     is not null as reverse_referral,
       to_regprocedure('public.place_order(uuid,jsonb,jsonb,text,text,numeric,text[])') is not null as place_order_7,
       (select count(*) from information_schema.columns
         where table_schema='public' and table_name='profiles'
           and column_name='referral_debt') = 1            as referral_debt,
       (select count(*) from pg_trigger
         where tgname = 'trg_order_cancelled_referral')     as cancel_trigger;

-- ব্রাউজার রোলগুলো এখনো ব্লকড? (সব false আশা করছি)
select has_function_privilege('anon', 'public.bundle_issue(uuid,jsonb)', 'execute')  as anon_bundle,
       has_function_privilege('anon', 'public.reverse_referral(uuid)', 'execute')    as anon_reverse,
       has_function_privilege('anon',
         'public.place_order(uuid,jsonb,jsonb,text,text,numeric,text[])', 'execute') as anon_place_order;

-- authorization গার্ডটা বসেছে? (true আশা করছি)
select position('ORDER_FORBIDDEN' in pg_get_functiondef(
         'public.place_order(uuid,jsonb,jsonb,text,text,numeric,text[])'::regprocedure)) > 0 as guard_ok;

-- যাঁদের কমিশন ফেরত নেওয়া বাকি (খরচ করে ফেলেছিলেন, পরের কমিশন থেকে কাটা হবে):
select id, full_name, phone, referral_debt, wallet_balance
  from public.profiles where coalesce(referral_debt, 0) > 0 order by referral_debt desc;

-- পুরোনো বাতিল অর্ডার যেগুলোতে কমিশন গেছে কিন্তু ফেরত নেওয়া হয়নি:
select o.id, o.order_no, w.amount
  from public.orders o
  join public.wallet_transactions w on w.order_id = o.id and w.kind = 'referral'
 where o.status = 'cancelled'
   and not exists (select 1 from public.wallet_transactions r
                    where r.order_id = o.id and r.kind = 'referral_reversal');
```

ঐ পুরোনো সারিগুলো একবারে ঠিক করতে চাইলে — **আগে উপরের SELECT-টা চোখে দেখে
নিন**, তারপর এই ব্লক (প্রতিটির জন্য ঠিক একবার, লেজার সারি সহ):

```sql
do $$
declare r record;
begin
  for r in
    select o.id
      from public.orders o
      join public.wallet_transactions w on w.order_id = o.id and w.kind = 'referral'
     where o.status = 'cancelled'
       and not exists (select 1 from public.wallet_transactions x
                        where x.order_id = o.id and x.kind = 'referral_reversal')
  loop
    perform public.reverse_referral(r.id);
  end loop;
end $$;
```

---

## ধাপ ৫. ডিপ্লয়ের ক্রম

1. উপরের SQL ধাপ ১ → ২ → ৩ চালান (Supabase SQL Editor)।
2. অ্যাপ ডিপ্লয় করুন (Vercel)। **SQL আগে, কোড পরে** — নতুন কোড ছাড় শুধু টোকেন
   দেখে দেয়, আর টোকেন ছাড়া পুরোনো কোড ছাড় দেয় না; তাই এই ক্রমে সাময়িকভাবে
   কারও বেশি টাকা কাটা যাবে না। উল্টো ক্রমে কিছু সময় ছাড়ই পাওয়া যেত না।
3. ব্রাউজারে যাচাই: কম্বো বিল্ডারে ৪টি পণ্য → কার্টে "কম্বো ছাড় ৫%";
   সাধারণ শপিংয়ে (প্রোডাক্ট পেজ থেকে) ৪টি পণ্য → কোনো ছাড় নেই।

## ধাপ ৬. যা ইচ্ছাকৃতভাবে করা হয়নি

* **কোনো গেটওয়ে রিফান্ড API কল নেই।** বাইরের টাকা (bKash/Nagad) এখনও অ্যাডমিন
  হাতে পাঠিয়ে "রিফান্ড সম্পন্ন" রেকর্ড করেন।
* **ব্যালেন্স কখনো ঋণাত্মক হয় না।** ইনভাইটার কমিশন খরচ করে ফেললে যতটুকু আছে
  ততটুকুই কাটা হয়; বাকিটা `profiles.referral_debt`-এ বাকি থাকে এবং পরের কমিশন
  থেকে স্বয়ংক্রিয়ভাবে কেটে নেওয়া হয়। ইনভাইটার নোটিফিকেশনে পুরো হিসাব দেখে
  ("বাকি ৳X পরের কমিশন থেকে কেটে নেওয়া হবে"), আর অ্যাডমিন প্যানেলের ওয়ালেট
  পেজে নামের পাশে "(৳X বাকি)" দেখা যায়।
* **ডেলিভারি হয়ে যাওয়া অর্ডার** আগের নিয়মেই বাতিল হয় না (`order_cancel` আটকায়),
  তাই ওখানে ক্লব্যাকের প্রশ্নই ওঠে না।
* **অতীতের ভুল কম্বো ছাড় ফেরত নেওয়া হয়নি।** পুরোনো অর্ডারের টাকা ফেরত চাইলে
  সেটা ব্যবসায়িক সিদ্ধান্ত — ধাপ ০-এর দ্বিতীয় কুয়েরি দিয়ে আকারটা দেখা যায়।

## ধাপ ৭. রোলব্যাক

কোড আগের কমিটে ফিরিয়ে নিলে SQL অবজেক্টগুলো থাকলেও ক্ষতি নেই: পুরোনো কোড
`p_bundles` পাঠাবে না → কোনো ছাড় নেই (আগের চেয়ে কম, বেশি নয়), আর
`reverse_referral` শুধু বাতিলের সময় চলে। জরুরি হলে শুধু ট্রিগারটা নামাতে পারেন:

```sql
drop trigger if exists trg_order_cancelled_referral on public.orders;
-- টেবিল/ফাংশন রেখে দিন, আর লেজার সারি কখনো মুছবেন না — সেটাই অডিট ট্রেইল।
```
