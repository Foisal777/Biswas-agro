# লাইভ ডেটাবেজে SQL চালানোর রেকর্ড — Biswas agro 2.0

**প্রজেক্ট:** `Biswas agro 2.0` (`qeutvdkivvjiffprmgiw`, ap-southeast-1, PostgreSQL 17.12)
**তারিখ:** 2026-12-24
**কোড:** `main` @ `0847ab7` (PR #108 merge) — অর্থাৎ `supabase/sql/ALL_IN_ONE.sql`-এর বর্তমান সংস্করণ।
**কী চালানো হয়েছে:** পুরো `ALL_IN_ONE.sql`-এর বাস্তব ডেল্টা, ধাপে ধাপে, আগে ডেটার snapshot নিয়ে।

> সংক্ষেপে: লাইভ ডেটাবেজ কোডের চেয়ে **দুই রাউন্ড পিছিয়ে ছিল** (refund/cancel + combo/referral clawback)।
> এখন প্রোডাকশন স্কিমা repo-র সাথে মিলে গেছে; গ্রাহকের ৬টি অর্ডারের একটি বাইটও বদলায়নি।

---

## ১. আগে snapshot (rollback-এর একমাত্র ভরসা)

| কী | কীভাবে | ফল |
|---|---|---|
| schema `ba_backup_20261224` | ৭২টি public টেবিলের সম্পূর্ণ কপি (`create table … as select *`) | ৭২ টেবিল |
| `ba_backup_20261224._functions` | সব public ফাংশনের `pg_get_functiondef` | signature + definition |

ফিরিয়ে নিতে:

```sql
-- একটা টেবিল ফেরানো
insert into public.orders select * from ba_backup_20261224.orders;
-- একটা ফাংশন ফেরানো
-- _functions থেকে definition তুলে execute করো
```

> ⚠️ snapshot শুধু *আগের* অবস্থা ধরে রাখে; এতে নতুন কলাম (`bundle_discount`, `refund_*`, `profiles.referral_debt`) নেই — ফেরানোর সময় কলামের তালিকা মিলিয়ে নিতে হবে।

---

## ২. লাইভ vs repo — আসল ডেল্টা

প্রথমে তুলনা করা হয় (PGlite-এ `ALL_IN_ONE.sql` পুরো চালিয়ে যা হয়, তার সাথে):

| ধরন | লাইভে ছিল | repo চায় | ব্যবধান |
|---|---|---|---|
| টেবিল | ৭১ | ৭২ | `combo_bundles` নেই |
| `orders` কলাম | ৩১ | ৩৯ | `bundle_discount`, `bundle_percent`, `refund_*` (৬) |
| `profiles` কলাম | ২৬ | ২৭ | `referral_debt` |
| ফাংশন | ৫৩ | ৬১ | `bundle_percent`, `bundle_discount`, `bundle_issue`, `order_cancel_customer`, `order_mark_refund`, `reverse_referral`, `on_order_cancelled_referral`, `place_order` ৭-arg |
| index | ২৩০ | ২৩১ | `profiles_custom_role_idx` |
| policy | ২১৯ | ২১৯ | `custom_roles`-এ একটির নাম বদলেছে (নিচে) |
| ট্রিগার | ৫১ | ৫২ | `trg_order_cancelled_referral` |

শুধু "নতুন জিনিস" নয় — কয়েকটি ফাংশনের **পুরোনো সংস্করণ** লাইভে সক্রিয় ছিল, যা চুপচাপ ভুল আচরণ করছিল:

- `order_cancel()` — `refund_status='pending'` বসাত না, বরং টাকা না ফেরিয়েই `payment_status='refunded'` করে দিত।
- `order_delete()` — `ORDER_REFUND_PENDING` গার্ড ছিল না (রিফান্ড বাকি থাকলেও অর্ডার মুছে যেত)।
- `payment_submit()` — `'package'` kind চিনত না।
- `credit_referral()` — বাতিল অর্ডারেও কমিশন দিত, `referral_debt` মেটাত না।

---

## ৩. ধাপে ধাপে যা চালানো হলো

1. **SECTION 62** — refund + bundle কলাম, `orders_refund_pending` index, `bundle_percent()`, `bundle_discount()`, `order_cancel_customer()`, `order_mark_refund()`, `payment_refs` kind-এ `'package'` + পুরোনো subscription TrxID-র ব্যাকফিল।
2. **SECTION 63** — `combo_bundles` টেবিল (RLS on, শুধু service_role), `bundle_issue()`, `profiles.referral_debt`, `wallet_transactions` kind-এ `referral_reversal` / `referral_repay` + `wallet_transactions_reversal_once` unique index, `reverse_referral()`, `on_order_cancelled_referral()` + `trg_order_cancelled_referral`।
3. **`credit_referral()`** — বাতিল অর্ডার গার্ড + পরের কমিশন থেকে ঋণ শোধ।
4. **`place_order(…, p_bundles text[])`** — পুরোনো ৫/৬-arg সংস্করণ drop করে ৭-arg, তারপর `ORDER_FORBIDDEN` গার্ড বসানো (একই কৌশল যা SECTION 29 ব্যবহার করে), এবং `execute` শুধু `service_role`-এ।
5. **ফাংশন সিঙ্ক** — যে ১১টি ফাংশনের body লাইভে পুরোনো ছিল, সেগুলো repo-র সংস্করণে replace: `order_cancel`, `order_delete`, `wallet_apply`, `apply_referral`, `payment_submit`, `chat_claim`, `chat_close`, `presence_heartbeat`, `role_permissions_reset`, `role_permissions_set`, `support_touch_chat`।
6. **index + policy** — `profiles_custom_role_idx` (partial), `custom_roles`-এ `custom_roles_read_authenticated`।
7. **প্রিভিলেজ সাফাই** — `anon` / `authenticated`-এর কাছ থেকে `MAINTAIN, TRUNCATE, TRIGGER, REFERENCES` সব public টেবিলে revoke (Supabase-এর ডিফল্ট গ্রান্ট থেকে জমে ছিল; `ALL_IN_ONE.sql`-এর নিজের `revoke all … from anon, authenticated` লাইনগুলো ঠিক এটাই চায়)।

---

## ৪. যাচাই (সব read-only)

| পরীক্ষা | ফল |
|---|---|
| `place_order` আর্গুমেন্ট | ৭, `ORDER_FORBIDDEN` গার্ড আছে, bundle হিসাব আছে |
| `bundle_percent(3/4/7)` | `0 / 5 / 8` |
| `bundle_discount(4, ৳1000)` / `(7, ৳10000)` | `৳50.00` / `৳300.00` (ক্যাপ ঠিক) |
| `reverse_referral(<অজানা id>)` | `{"result":"not_found"}` |
| `combo_bundles` | টেবিল আছে, RLS on |
| `trg_order_cancelled_referral` | ১ |
| `wallet_transactions_reversal_once` | ১ |
| `wallet_transactions_kind_check` | `referral, referral_reversal, referral_repay, order, refund, admin, bonus` |
| নতুন ফাংশন | ৬/৬ |
| `orders.refund*` / `orders.bundle*` / `profiles.referral_debt` | `6 / 2 / 1` |
| ফাংশন প্রিভিলেজ (anon/authenticated/public) | repo-র সাথে **হুবহু** (৩৯টি এন্ট্রি, hash মিলেছে) |
| sequence প্রিভিলেজ | মিলেছে |
| constraint নাম (২৮৮) | মিলেছে |
| index / trigger / policy নাম | মিলেছে (`profiles_custom_role_idx`, `trg_order_cancelled_referral`, `custom_roles_read_authenticated` যোগ করার পর) |
| `public.orders` | **৬টি সারি**, `BA-261224-0001…0008`, snapshot-এর সাথে hash অভিন্ন |

`place_order` ও `order_cancel_customer`-কে ভুল ইনপুট দিয়ে ডাকা হয়েছে (exception handler-এর ভিতরে) — কোনো লেখা হয়নি, শুধু প্রত্যাশিত error-ই এসেছে।

---

## ৫. যা এখনো অমিল (জেনে রাখুন)

1. **`v_team_members`** — লাইভে এই view-টি repo-র চেয়ে **নতুন**: ১১ কলামের বদলে ১২ (বাড়তি `custom_role`), `security_invoker = true`। এটি ইচ্ছাকৃতভাবে **হাত দেওয়া হয়নি** — repo-র সংস্করণ চাপালে প্রোডাকশনের একটা কলাম মুছে যেত। ঠিক করতে চাইলে `ALL_IN_ONE.sql`-এর SECTION 51-এ view-টির সংজ্ঞা লাইভের সাথে মিলিয়ে নিন, তারপর `npm run verify`।
2. **`anon` / `authenticated`-এর SELECT-INSERT-UPDATE-DELETE** — লাইভে repo-র চেয়ে কিছুটা বেশি (Supabase-এর ডিফল্ট ACL)। সারি-স্তরে RLS আগেই আটকায়, তাই خطر কম; তবু হুবহু মেলাতে চাইলে `grant`-গুলোর তালিকা ধরে ধরে revoke করতে হবে। ধ্বংসাত্মক চারটি প্রিভিলেজ (`TRUNCATE`, `TRIGGER`, `REFERENCES`, `MAINTAIN`) এই রানে বন্ধ করা হয়েছে।

---

## ৬. এরপর

- **Vercel:** কোডের দিক থেকে নতুন কিছু নেই — `main` আগেই `0847ab7`-এ। স্কিমা এখন কোডের সাথে মিলে গেছে, তাই deploy করলেই কাজ করবে (আগে করলে refund/cancel/combo সব ফিচার error দিত)।
- **পরীক্ষা:** সাইটে গিয়ে একটা কম্বো বানিয়ে দেখুন — কার্টে ৪+ আইটেম যোগ করলেই ডিসকাউন্ট আসবে **না**; কম্বো বিল্ডার/সেভড কম্বো থেকে যোগ করলেই আসবে। অ্যাডমিন প্যানেলে cancelled অর্ডারে "রিফান্ড বাকি" ব্যাজ দেখা উচিত।
- **backup schema:** `ba_backup_20261224` আপাতত রেখে দেওয়া হয়েছে। নিশ্চিন্ত হলে `drop schema ba_backup_20261224 cascade;`।

---

## ৭. পরের রান (একই দিনে, `place_order` টোকেন লক)

গেস্টের বানানো কম্বো টোকেন লগইনের পরেও কাজ করানো হয়েছে — বিস্তারিত
[`docs/partial-update-and-guest-combo.md`](partial-update-and-guest-combo.md)-এ।

- `ba_backup_20261224.function_snapshots`-এ আগের `place_order` ডেফিনিশন রাখা হয়েছে।
- লাইভ `place_order`-এ শুধু দুটি টার্গেটেড বদল: `(b.user_id is null or b.user_id = p_user)`,
  আর ওই SELECT-এ `for update`; টোকেন খরচের UPDATE-এ `user_id = coalesce(user_id, p_user)`।
- প্রিভিলেজ (postgres / service_role EXECUTE) আগের মতোই আছে — `create or replace`
  ACL ধরে রাখে।
