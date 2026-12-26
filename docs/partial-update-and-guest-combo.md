# PATCH নিরাপত্তা, গেস্ট কম্বো টোকেন ও নোটিফিকেশন লেখা — ২০২৬-১২-২৪

তিনটি আলাদা বাগ, একই রানে ঠিক করা হয়েছে। কোনো স্কিমা/কলাম বদলায়নি — শুধু
`place_order()`-এর বডি, তিনটি PATCH রুট, আর অ্যাডমিনের generic resource রুট।

---

## ১. PATCH এখন শুধু যা পাঠানো হয় তাই বদলায়

**সমস্যা।** Zod 4-এ `.partial()` ব্যবহার করলে `z.string().default("কেজি")`
জাতীয় ডিফল্ট **মুছে যায় না** — যে ফিল্ড পাঠানোই হয়নি, সেটিও ডিফল্ট মান নিয়ে
আউটপুটে ঢুকে যায়:

```ts
const create = z.object({ unit: z.string().default("কেজি"), price: z.number() });
create.partial().parse({ price: 90 }); // → { unit: "কেজি", price: 90 }  ← ক্ষতি
```

অর্থাৎ একটা ফিল্ড বদলাতে গেলে বাকি সব ডিফল্ট কলাম আবার লেখা হচ্ছিল:

| রুট | নাম বদলালে যা হচ্ছে (আগে) |
| --- | --- |
| `PATCH /api/foisal/payment-methods` | `code`, `kind="mfs"`, `min_amount=1`, `requires_trx/requires_sender/requires_trx/is_active/show_on_checkout=true`, `sort_order=0` — মালিকের সব কনফিগ রিসেট |
| `PATCH /api/sellers/products` | `unit="কেজি"`, `unit_en="kg"` — লিটার/ডজন-এ বিক্রি হওয়া পণ্যও কেজি হয়ে যেত |
| `PATCH /api/addresses` | `label="বাসা"`, `is_default=false` — বাড়ির নম্বর ঠিক করতে গেলে ডিফল্ট ঠিকানা unflagged হয়ে যেত |

**সমাধান।** প্রতিটি রিসোর্সে এখন **দুইটা schema**, একটাই ফিল্ড-সেট:

```ts
const addressFields = { full_name: …, phone: bdPhone, … };            // ডিফল্ট নেই
export const addressSchema      = z.object(addressFields).extend({ … default … }); // CREATE
export const addressPatchSchema = z.object(addressFields).partial();  // PATCH
```

PATCH রুট আর কখনো `XSchema.partial()` ডাকে না (`scripts/test-partial-updates.mjs`
সেটাই পাহারা দেয়)। ফাঁকা প্যাচ (শুধু `id`) হলে রো-টা আবার পড়ে `ok()` ফেরত যায় —
PostgREST-এ ফাঁকা UPDATE 400 দিত।

`unit`/`unit_en`-এর মতো ফিল্ড আগের মতোই **পাঠানো হলে** কাজ করে — শুধু না পাঠালে
হাত দেওয়া হয় না। (অ্যাপ্রুভড প্রোডাক্ট এডিটে re-approval লাগবে না — এটি ইচ্ছাকৃত।)

## ২. গেস্টের বানানো কম্বো টোকেন লগইনের পরেও কাজ করে

কম্বো বিল্ডার গেস্টকেও খোলা, তাই `bundle_issue(null, …)` যে রসিদ লেখে তার
`combo_bundles.user_id` হয় `NULL`। কিন্তু `place_order()`-এর শর্ত ছিল:

```sql
and b.user_id is not distinct from p_user
```

চেকআউটে একই লোক লগইন করলে `p_user` সেট হয়ে যেত — আর তার নিজের রসিদই
"পরের" হয়ে ৫%/৮% ছাড় শেষ স্ক্রিনে silent হয়ে যেত। এখন:

```sql
and (b.user_id is null or b.user_id = p_user)
   limit 1
     for update          -- একই রসিদ দুটো অর্ডারে খরচ হবে না
```

টোকেন খরচের সময়ই গেস্ট-রসিদটি বায়ারের নামে বাঁধা পড়ে:

```sql
update public.combo_bundles
   set used_order_id = v_order_id, used_at = now(), user_id = coalesce(user_id, p_user)
 where token = any (v_used_tokens) and used_at is null;
```

ফলে গেস্ট-থেকে-গেস্ট চেকআউটেও ছাড় ঠিক থাকে, আর একবার বাঁধা পড়ার পর ওই
টোকেন অন্য কারো কার্টে কিছু দেয় না (টোকেন ১২৮-বিট, অনুমান করা যায় না)।

## ৩. নোটিফিকেশন লেখা: শক্ত অনুমতি + শুধু নিজের সাইটের লিংক

1. **অনুমতি** — আগে `notifications` পড়া ও লেখা দুটোই `customers.read`-এ চলত;
   কাস্টমার দেখতে পারলেই যে কেউ কারো বেল-এ মেসেজ (লিংক সহ) ঢুকিয়ে দিতে পারত।
   এখন লেখার জন্য `settings.write` (অ্যাডমিন), পড়ার জন্য আগের `customers.read`।
   `components/admin/simple-manager.tsx`-এর ক্লায়েন্ট-কপিও এক করা হয়েছে।
2. **লিংক** — `lib/internal-link.ts`-এর `internalLinkPath()` শুধু একক `/` দিয়ে
   শুরু হওয়া, `//`, `\`, whitespace/control character, ৩০০ অক্ষরের বেশি — এসব
   বাদ দিয়ে ইন-অ্যাপ পাথ ফেরত দেয়; নাহলে `null`। `lib/notify.ts` এই ফিল্টার করা
   মানটাই in-app রো-তে রাখে ও web push-এ পাঠায়, তাই `javascript:` বা বাইরের URL
   কখনো বেল-এ বসবে না।
3. **pass-through বন্ধ** — `lightSchema()` (কলাম-তালিকা optional) সরিয়ে
   `columnSchema({ columns, numeric, dates, links })` এসেছে যেখানে `columns`
   বাধ্যতামূলক। নোটিফিকেশন, seo, cms-pages, faq, menus, static-pages,
   premium-plans, access-codes, payouts, coupon-audiences — প্রতিটার জন্য
   `lib/database.types.ts` থেকে নেওয়া সত্যিকারের কলাম-তালিকা। `wallet`-এ
   **কোনো** কলাম লেখা যায় না (আগে `profiles`-এর যেকোনো কলাম, এমনকি `role`,
   generic রুট দিয়ে update হওয়ার ঝুঁকি ছিল); ম্যানুয়াল ক্রেডিট `wallet_apply()`-এ যায়।

---

## পরীক্ষা

- `npm run test:partial` (নতুন) — তিন রিসোর্সের patch schema, `.partial()`-এর
  ফাঁদ, `internalLinkPath()`-এর ১২টি প্রত্যাখ্যান, generic রুটে pass-through নেই
  কি না, এবং `settings.write`-এ staff/manager আটকায় কি না।
- `npm run test:combo` — গেস্ট টোকেন → লগইন → ছাড়, গেস্ট-থেকে-গেস্ট, বায়ারের
  নামে বাঁধা পড়া, এবং পুনরায় ব্যবহারে কিছু না পাওয়া।
- `npm run verify` / `npm run build` — সবুজ।

## লাইভ প্রজেক্টে (`qeutvdkivvjiffprmgiw`) যা করা হয়েছে

1. `ba_backup_20261224.function_snapshots`-এ **আগের** `place_order` ডেফিনিশন
   রাখা হয়েছে (rollback লাগলে `execute` করে দিলেই আগের অবস্থা)।
2. লাইভ ফাংশনের উপর শুধু দুটি নির্দিষ্ট পরিবর্তন বসানো হয়েছে (পুরো বডি
   প্রতিস্থাপন নয়, যাতে অন্য কিছু হারায় না) — তারপর
   `place_order(null,'{}','[]')` ডেকে দেখা গেছে `CUSTOMER_INCOMPLETE` আসে,
   অর্থাৎ ফাংশন ঠিকঠাক কম্পাইল ও চলছে।
3. `for update` ও গেস্ট-শর্ত — দুইটাই যাচাই করা হয়েছে `pg_get_functiondef`-এ।
4. **Vercel:** এই রানের পর deploy করলেই কার্যকর (কোড + DB দুটোই লাগে)।
