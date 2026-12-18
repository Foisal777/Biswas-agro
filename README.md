# বিশ্বাস এগ্রো (Biswas Agro) — Farm to Family

**বিশুদ্ধতার আস্থায়, খামার থেকে আপনার ঘরে।**

Bangla-first, mobile-first organic food & fresh-produce e-commerce for
Bangladesh — storefront, multi-seller marketplace, live farm cameras,
premium subscriptions, wallet/referral/coupons, and a complete Bangla
admin panel. This repository (`Foisal777/Biswas-agro-2.0`) is the full
production codebase: Next.js 15.5 + React 19 + TypeScript + Tailwind 3 +
Supabase (Postgres + Auth + Storage).

| | |
|---|---|
| **Live site** | https://bishwasagro.vercel.app/ |
| **Admin panel** | `/foisal` (changeable via `ADMIN_PATH` + `NEXT_PUBLIC_ADMIN_PATH`) |
| **Address** | Mirpur, Dhaka, Bangladesh |
| **Phone / WhatsApp** | +8801703500518 |
| **Email** | support@bishwasagro.com |
| **Hours** | 07:00–22:00, every day |
| **Language / currency** | Bangla-first UI (English toggle), ৳ (BDT) |
| **Node** | 22 (pinned: `engines`, `.nvmrc`, `nixpacks.toml`) |
| **Deploy** | Vercel (primary) or Railway — both documented below |

> **Payments are in sandbox/demo mode** (`PAYMENTS_SANDBOX=true`) until live
> merchant keys are added **and** a real end-to-end test order is completed.
> Never present bKash / Nagad / SSLCommerz as live before that test passes.

---

## সূচিপত্র (Contents)

0. [🚑 অ্যাডমিন প্যানেলে লগইন হচ্ছে না — সমাধান](#0--অ্যাডমিন-প্যানেলে-লগইন-হচ্ছে-না--সমাধানadmin-login)
1. [Storefront features](#1-storefront-features-স্টোরফ্রন্ট)
2. [Admin panel (`/foisal`)](#2-admin-panel-foisal-অ্যাডমিন-প্যানেল)
3. [Tech stack](#3-tech-stack)
4. [Project structure](#4-project-structure)
5. [Local setup](#5-local-setup-লোকাল-সেটআপ)
6. [Environment variables](#6-environment-variables-env-ভ্যারিয়েবল)
7. [Supabase setup & SQL order](#7-supabase-setup--sql-order)
8. [Admin account setup](#8-admin-account-setup)
9. [Payments](#9-payments-পেমেন্ট)
10. [Coupons & delivery rules](#10-coupons--delivery-rules)
11. [Deploy: Vercel](#11-deploy-vercel)
12. [Deploy: Railway](#12-deploy-railway)
13. [npm scripts](#13-npm-scripts)
14. [Security notes](#14-security-notes)
15. [Products not loading after deploy?](#15-products-not-loading-after-deploy-ডিপ্লয়ের-পর-পণ্য-লোড-হচ্ছে-না)
16. [বাংলা বিস্তারিত গাইড](#বিশ্বাস-এগ্রো-biswas-agro--farm-to-family-1) (full Bangla guide below)

---

## 0. 🚑 অ্যাডমিন প্যানেলে লগইন হচ্ছে না — সমাধান (Admin login)

> এই অংশটা শুধু অ্যাডমিন লগইন নিয়ে। সেটআপ শূন্য থেকে করতে চাইলে
> [§7](#7-supabase-setup--sql-order) → [§8](#8-admin-account-setup) দেখুন।

### ০.১ — আগে এটা জেনে নিন

| প্রশ্ন | উত্তর |
|---|---|
| প্যানেলের ঠিকানা? | `/foisal` — `ADMIN_PATH` + `NEXT_PUBLIC_ADMIN_PATH` দিয়ে বদলানো যায় |
| `/admin` কেন ৪০৪? | ইচ্ছাকৃত। পুরোনো ঠিকানা কখনো redirect হয় না, নাহলে প্যানেলের অস্তিত্ব ফাঁস হয়ে যায় |
| ডিফল্ট পাসওয়ার্ড? | **নেই।** অ্যাডমিন = Supabase Auth user + `profiles.role = 'admin'` |
| প্যানেল কে খুলতে পারে? | `admin` সব; `manager`/`staff` শুধু নিজের permission-এর পাতা (`lib/paths.ts`) |
| লগইন কোথায় চেক হয়? | ৩ স্তরে — middleware (`middleware.ts`), panel layout (`app/foisal/(protected)/layout.tsx`), প্রতিটি API (`requirePermission`) |

### ০.২ — লক্ষণ দেখে কারণ ধরুন

লগইন পেজ (`/foisal`) যা দেখায় → সেটাই আসল কারণ। নিচের টেবিল ধরে ধরে মিলিয়ে নিন:

| লগইন পেজে যা দেখছেন | আসল কারণ | কোন ধাপ |
|---|---|---|
| ফর্ম খোলেই "সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না" | `NEXT_PUBLIC_SUPABASE_URL` / `..._PUBLISHABLE_KEY` নেই, **অথবা** env বসিয়ে redeploy করা হয়নি (`NEXT_PUBLIC_*` build-এ bake হয়) | ০.৩ |
| "ইমেইল বা পাসওয়ার্ড মিলছে না" | পাসওয়ার্ড ভুল, user-ই তৈরি হয়নি, অথবা **Auto Confirm** টিক দেওয়া হয়নি | ০.৪ |
| "লগইন হয়েছে, কিন্তু এই অ্যাকাউন্টের রোল … অ্যাডমিন অনুমতি নেই" | `profiles.role` এখনো `customer` — `MAKE_ADMINS.sql` চালানো হয়নি বা **অন্য project**-এ চালানো হয়েছে | ০.৫ |
| "এই অ্যাকাউন্টটি বন্ধ (`is_active = false`)" | অ্যাকাউন্ট suspend করা আছে | ০.৫ |
| "সার্ভার আপনার লগইন সেশন যাচাই করতে পারেনি" | Supabase ধীর/নেটওয়ার্ক সমস্যা, অথবা `SUPABASE_SECRET_KEY` ভুল | ০.৩, ০.৭ |
| লগইন সফল, কিন্তু আবার লগইন পেজে ফিরে আসে | কুকি/সেশন — এই রাউন্ডে কোডে ঠিক করা হয়েছে (০.৮), তারপরও হলে Incognito + কুকি ক্লিয়ার | ০.৭ |
| `/foisal` খুললেই সাদা ৪০৪ | আপনি `/admin`-এ আছেন, অথবা `ADMIN_PATH` বদলে redeploy করেননি | ০.৬ |

### ০.৩ — ধাপ ১: env vars + **redeploy**

```bash
# লোকাল
cp .env.example .env.local
# ন্যূনতম ৩টি লাইন পূরণ করুন:
#   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
#   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
#   SUPABASE_SECRET_KEY=sb_secret_...          # server-only, কখনো NEXT_PUBLIC_ নয়
npm run dev
```

Vercel হলে: **Settings → Environment Variables** → উপরের ৩টি (লোকাল হলে `NEXT_PUBLIC_SITE_URL`-ও)
→ **Deployments → Redeploy**। শুধু env যোগ করলে কাজ হবে না — `NEXT_PUBLIC_*` build-এর সময়
বান্ডলে বসে যায়।

কনফিগ ঠিক আছে কি না দেখার দ্রুত উপায় (ডিপ্লয় করা সাইটে):

```bash
curl -s https://<your-site>/api/auth/admin-check | head -c 400
# "missingEnv": []  →  env ঠিক আছে
# "projectRef": "xxxx" →  সাইট যে project-এ কথা বলছে
```

### ০.৪ — ধাপ ২: Supabase-এ ইউজার তৈরি (Auto Confirm বাধ্যতামূলক)

Supabase Dashboard → **Authentication → Users → Add user → Create new user**

- e-mail: যে ইমেইল দিয়ে লগইন করবেন
- password: ১২+ অক্ষর
- ☑ **Auto Confirm User** ← টিক না দিলে Supabase login আটকে দেয়
  ("Email not confirmed")

ইমেইল যাচাই বন্ধ রাখতে চাইলে: Authentication → Providers → Email → *Confirm email* বন্ধ করুন
(লোকাল টেস্টে সুবিধা; প্রোডাকশনে চালু রাখাই ভালো)।

### ০.৫ — ধাপ ৩: রোল `admin` বানান (একবার, SQL Editor-এ)

**একই project-এ** (যে `ref` লগইন পেজে দেখাচ্ছে) → SQL Editor:

1. পুরো সেটআপ না থাকলে আগে `supabase/sql/FULL_SETUP_ONE_FILE.sql` চালান (একবার)।
2. তারপর `supabase/sql/MAKE_ADMINS.sql` — ফাইলের **EDIT HERE** অংশে আপনার ইমেইল বসিয়ে Run।

```sql
-- MAKE_ADMINS.sql যা করে (আপনার হয়ে):
--   profiles.role = 'admin', profiles.is_active = true
--   auth.users.raw_app_meta_data = { role: 'admin' }   -- app-এর fallback
```

নিচে একটি ছোট টেবিল আসবে। `ADMIN DONE` দেখলেই কাজ শেষ:
`email | status | role` → `you@gmail.com | ADMIN DONE | admin`

- `NOT FOUND — create user first`: ০.৪ ধাপ করা হয়নি (বা ইমেইল ভুল টাইপ)।
- `SKIPPED placeholder`: `admin2@example.com` জাতীয় নমুনা লাইন — আসল ইমেইল বসান।
- যেকোনো সময় আবার চালানো নিরাপদ (duplicate হয় না)।

একজনের জন্য `supabase/sql/12_make_admin.sql`-ও আছে (এতে ইমেইলটা ফাইলের ভেতরে হার্ডকোড করা —
নিজের ইমেইল না হলে বদলে নিন)।

তারপর `/foisal` → লগইন। রোল মিললে সরাসরি ড্যাশবোর্ড।

### ০.৬ — ধাপ ৪: প্যানেলের ঠিকানা (ঐচ্ছিক)

`ADMIN_PATH` আর `NEXT_PUBLIC_ADMIN_PATH` **দুটোই একই** মানে রাখুন (ডিফল্ট `foisal`), তারপর
**redeploy**। `next.config.ts` নিজেই `/{ADMIN_PATH}/*` → `/foisal/*` rewrite করে এবং
middleware দুটো base-ই গার্ড করে — তবু দুটো env আলাদা হলে লিংক আর গার্ড আলাদা পথে যাবে।

### ০.৭ — ধাপ ৫: তবু ঢুকছে না? "লগইন যাচাই" বক্স

**আগে এটা জানুন:** প্যানেল থেকে লগইন পেজে ফেরত পাঠানো মানে প্রায় সবসময়ই
"পাসওয়ার্ড ভুল" নয় — পাসওয়ার্ড ঠিকই থাকে, কিন্তু **ওই অ্যাকাউন্টের `role` = admin নয়**
(অথবা `is_active = false`, অথবা `profiles` row নেই, অথবা deploy পুরোনো)।

এখন লগইন পেজ নিজেই কারণটা বলে দেয়:
`/foisal/login?error=not_admin` নিয়ে এলে ফর্ম উপরে লাল বাক্সে লেখা থাকে —
*"লগইন ঠিক হয়েছে (আপনার@মেইল), কিন্তু প্রজেক্ট “abcd”-এ এই অ্যাকাউন্টের role “customer” …"* —
আর নিচের **লগইন যাচাই** কার্ডে ঠিক আপনার ইমেইল দিয়ে সাজানো **SQL** ও
**"SQL কপি করুন"** বাটন থাকে। Supabase → SQL Editor-এ paste করে Run → তারপর
**"আবার যাচাই করুন"** → **"প্যানেলে ঢুকুন"**। **আবার লগইন করার দরকার নেই** — সেশন ঠিক আছে,
শুধু role বদলায়।

লগইন ফর্মের নিচে **সমস্যা যাচাই করুন** চাপলে সার্ভার যা দেখছে, হুবহু তা-ই দেখাবে:

| দেখাবে | মানে |
|---|---|
| `configured: false` / missing env | ০.৩ ধাপ |
| `সেশন কুকি সার্ভারে পৌঁছেছে: না` | ব্রাউজার কুকি আটকাচ্ছে (Incognito / কুকি ক্লিয়ার / third-party block) |
| `সার্ভার লগইন দেখতে পাচ্ছে: না` | প্রায়ই env ভুল project বা পুরোনো build |
| `রোল: customer · is_active: true` | ০.৫ ধাপ (MAKE_ADMINS) |
| `রোল: … · is_active: false` | অ্যাকাউন্ট suspend — `is_active` ঠিক করুন |
| `ফলাফল: সব ঠিক আছে` | নিচের **প্যানেলে ঢুকুন** বাটন |

**লগইন ছাড়াই, টার্মিনাল থেকে একই উত্তর** (কোনো key প্রিন্ট হয় না, কিছু লেখাও হয় না):

```bash
npm run doctor                  # env + project + reachability
npm run doctor -- you@mail.com  # + আপনার auth user, ইমেইল কনফার্মেশন, role, is_active
```

সাথে `/foisal/system-check` (অ্যাডমিন হিসেবে ঢোকার পর) ডেটাবেস, স্টোরেজ বাকেট, env নাম —
সব এক পাতায় যাচাই করে; `supabase/sql/13_verify_setup.sql` ১৭৮টি চেক চালায়।

### ০.৮ — লোকাল ডেভেলপমেন্ট: Supabase ছাড়াই প্যানেল খুলুন

কোনো Supabase project নেই, ইমেইল কনফার্মেশন নেই, পাসওয়ার্ড নেই — তবু প্যানেল নিয়ে কাজ করতে
হবে? `.env.local`-এ শুধু এই লাইনগুলো দিন:

```bash
SUPABASE_DEV_USER_ID=11111111-1111-1111-1111-111111111111
SUPABASE_DEV_USER_ROLE=admin        # admin | manager | staff | seller | premium | customer
SUPABASE_DEV_USER_EMAIL=dev@local
SUPABASE_DEV_USER_NAME=ডেভ অ্যাডমিন
```

`npm run dev` → `http://localhost:3000/foisal` সরাসরি খুলবে (হেডারে **DEV মোড** ব্যাজ)।

- এটা `lib/dev-auth.ts`-এ; `NODE_ENV=production` হলে ফাংশনটি **প্রথম লাইনেই `null`** ফেরত দেয়,
  তাই Vercel/Railway-তে ভ্যারিয়েবলটা থেকে গেলেও কিছুই খোলে না।
- বন্ধ করতে: `DEV_AUTH_DISABLED=1` (ভ্যারিয়েবল মুছতে না চাইলে)।
- ডেটাবেস ছাড়া অনেক পাতা ফাঁকা/ ফলব্যাক দেখাবে — স্বাভাবিক। আসল ডেটার জন্য ধাপ ০.৩ + ০.৫।

### ০.৯ — এই রাউন্ডে লগইন নিয়ে যা ঠিক করা হলো

| সমস্যা | কারণ | ঠিক করা হয়েছে |
|---|---|---|
| লগইন সফল, তবু বারবার লগইন পেজে ফেরা / সেশন হারানো | `middleware.ts`-এর প্রতিটি redirect `NextResponse.redirect()` দিয়ে নতুন response বানাত, ফলে `@supabase/ssr`-এর **refresh করা নতুন কুকি** হারিয়ে যেত → পুরোনো (একবার-ব্যবহারযোগ্য) refresh token দিয়ে পরের request → Supabase reject | নতুন `redirectKeepingSession()` — ৯টি গার্ড redirect-ই এখন rotated cookie + session header বহন করে |
| লোকাল ডেভে প্যানেল কখনো খোলেনি | `SUPABASE_DEV_USER_ID` override `profiles` row খুঁজত, না পেলে role হতো `customer` → `not_admin` | `lib/dev-auth.ts` একটি জায়গায় identity+role দেয়; middleware ও `getSessionUser()` দুটোই সেটা মানে; role ডিফল্ট `admin`; প্রোডাকশনে হার্ড-অফ |
| DEV সেশন আসল লগইনের মতো দেখাত | কোনো ব্যাজ ছিল না | প্যানেল হেডারে **DEV মোড** ব্যাজ + লগইন পেজে ডেভ-নোট |
| পাবলিক `/login` বান্ডলে অ্যাডমিন URL | `LoginForm` নিজেই `ADMIN_BASE` import করত | বেসটা এখন প্রপ হিসেবে আসে (`adminBase`), পাবলিক বান্ডলে প্যানেলের পথ যায় না — `npm run security` আবার ০ error |
| লগআউট/আইডল-লগআউট কাস্টমার `/login`-এ পাঠাত | হার্ডকোড `/login` | `ADMIN_LOGIN_PATH` |
| custom `ADMIN_PATH`-এ panel noindex হারিয়ে যেত | `next.config.ts`-এ `/foisal` হার্ডকোড | দুটো base-ই `X-Robots-Tag: noindex` পায় |
| `.env.example` ভুল ফাইল বলত (`supabase/admin.sql`) | ফাইলটাই নেই | `supabase/sql/MAKE_ADMINS.sql` (ও `12_make_admin.sql`) |
| `npm run budget` dev server চলাকালীন ১৩/১৩ over দেখাত | `.next/` ছিল `next dev`-এর | dev build শনাক্ত করে স্পষ্ট বার্তা দেয় |

নতুন রিগ্রেশন টেস্ট: `npm run test:admin-login` (cookie-preserving redirect, dev role,
প্রোডাকশন গার্ড, path leak — সব একসাথে)। এটা `npm run verify`-তেও আছে।

### ০.১০ — ডিপ্লয়ের আগে এক কমান্ড

```bash
npm run verify
```

`typecheck → lint → ১৩টি SQL/লজিক টেস্ট → security scan → bundle budget` — সব সবুজ হলে তবেই
ডিপ্লয় করুন। অ্যাডমিন লগইন সংক্রান্ত চেকগুলো আলাদা করে: `npm run test:admin-login`।

### ০.১১ — ডেমো পণ্য/ক্যাটাগরি/কম্বো/ফুড প্ল্যান এডিট করা

ওয়েবসাইট কখনো ফাঁকা দেখায় না: ডেটাবেসে কিছু না থাকলে `lib/fallback-catalog.ts`-এর বিল্ট-ইন
**ডেমো ক্যাটালগ** (৯ ক্যাটাগরি, ৪৭ পণ্য, ৪ কম্বো, ৩ ফুড প্ল্যান) দেখানো হয়। এগুলো কোডের ভেতরে
থাকে, ডেটাবেসে থাকে না — তাই প্যানেলে দেখা যায়, কিন্তু **এডিট করা যায় না** (আগে এডিট করলে
"সংরক্ষণ ব্যর্থ" আসত)।

এখন প্যানেলের **পণ্য / ক্যাটাগরি / কম্বো বক্স / মাসিক ফুড সাবস্ক্রিপশন** পেজে একটা সবুজ ব্যানার
আসে — **“ডেমো ক্যাটালগ ডেটাবেসে আনুন”**। এক ক্লিকে:

| কী | কোথায় যায় |
|---|---|
| ৯ ডেমো ক্যাটাগরি | `categories` |
| ৪৭ ডেমো পণ্য | `products` (ক্যাটাগরি UUID সহ) |
| ৪ কম্বো | `combos` |
| ৩ ফুড প্ল্যান | `subscription_plans` |

তারপর সব সারি সাধারণ রেকর্ড — এডিট, দাম বদল, স্টক, সক্রিয়/নিষ্ক্রিয়, ডিলিট সবই চলবে।

- **একবারই কাজ করে (slug অনুযায়ী):** দ্বিতীয়বার চাপলে কিছু যোগ হয় না — আপনার বদলানো দাম
  ওভাররাইট হয় না।
- **কোনো ডেটা মুছবে না।**
- API: `POST /api/foisal/products/import-demo` (পারমিশন `products.write`, অডিট লগে লেখা হয়)।
- SQL পছন্দ হলে বিকল্প একই: Supabase SQL Editor-এ `supabase/sql/11_seed_sample_data.sql`।

> ব্যানার দেখা যায় না? তার মানে ডেটাবেসে ইতিমধ্যেই সারি আছে — তখন সবকিছু স্বাভাবিকভাবেই এডিটযোগ্য।

---

## 1. Storefront features (স্টোরফ্রন্ট)

- **Home:** announcement ticker, hero slider, আজকের বাছাই (today's picks),
  9 categories, daily/weekly combos, live-farm preview, family subscription
  packages, rotating product wheel, why-Biswas-Agro, blog, FAQ, newsletter.
- **9 categories:** তাজা শাকসবজি (vegetables), ফলমূল (fruits), দেশি ডিম
  (eggs), মাংস — গরু/ছাগল/মুরগি (meat & poultry), মাছ (fish), দুধ ও
  দুগ্ধজাত (milk & dairy), চাল/ডাল/তেল/মসলা (rice, lentils, oil, spices),
  মধু ও অর্গানিক (honey & organic), কৃষি উপকরণ (agri inputs).
- **Shop:** product list with search, category filter, sort; product detail
  with photos, price/discount, rating, farm source, live-TV block, reviews,
  related products, এখনই অর্ডার (order now).
- **Cart & checkout:** cart drawer + cart page, wishlist, coupon apply,
  division → district → upazila address (all of Bangladesh), delivery charge
  by area, order summary with exact money math.
- **Payments at checkout:** Cash on Delivery, manual bKash / Nagad / Rocket
  (send money + TrxID), SSLCommerz — sandbox until live keys + test order.
- **Order tracking:** order code + phone; steps অর্ডার গৃহীত → প্যাকিং →
  ডেলিভারির পথে → ডেলিভারি সম্পন্ন.
- **Combos:** ready daily/weekly combos, combo detail, and নিজের কম্বো বানান
  (custom combo builder with tiered discount, saved combos).
- **Family subscriptions:** monthly packages by family size, pause/resume,
  subscription form and account management.
- **Marketplace:** seller stores (`/market`, `/market/[slug]`), seller
  application (`/seller/apply`), seller panel (orders, receipts, reviews,
  cameras).
- **Live farm:** farm directory + detail, 10-minute free trial, premium
  plans, dairy live, camera cloud bridge (Imou / EZVIZ) and MediaMTX/go2rtc
  streaming options — see `docs/live-camera-*.md`.
- **Account:** login/signup (email + Google via Supabase Auth), profile,
  addresses, orders, reviews, wishlist, wallet, premium, subscriptions,
  complaints, notifications, security.
- **Content:** blog list + full articles, FAQ, about, contact, policies
  (privacy / terms / refund), offers page, newsletter signup, live chat
  support.
- **Extras:** PWA (manifest + service worker), push notifications (Web Push
  VAPID + FCM for Android), Capacitor Android shell config, SEO (sitemap,
  robots, canonical, Open Graph, JSON-LD), GA4 + Search Console hooks,
  Farm Paper design (cream/forest-green, CSS-3D produce ring, tilt cards,
  scroll reveal, `prefers-reduced-motion` respected).
- **Images:** no local photo/font/icon binaries. Hero/category/farm photos
  load remotely from Unsplash (`lib/remote-images.ts`, `ASSETS.md`), logo is
  a local SVG (`public/brand/logo.svg`, `public/favicon.svg`), Hind Siliguri
  / Noto Sans Bengali load from Google Fonts. Product photos uploaded in the
  admin panel live in Supabase Storage.

## 2. Admin panel `/foisal` (অ্যাডমিন প্যানেল)

Login-gated Bangla admin (Supabase Auth user with admin role — see §8).
Sections, exactly as in `app/foisal/(protected)/`:

| Group | Sections |
|---|---|
| Overview | Dashboard (sales/orders stats), Reports, System Check, Audit log |
| Sales | Orders (+ printable label), Customers, Subscriptions, Complaints, Live Chats |
| Catalog | Products, Categories, Combos, Coupons, Food Plans, Reviews |
| Marketplace | Sellers, Seller Sales, Farms, Cameras, Camera Requests, Suppliers / Quality |
| Premium & money | Premium, Plans, Wallet, Wallet Settings, Access Codes, Payment Methods, Delivery charges |
| Content / CMS | Homepage sections, Banners, Slides, Blog, FAQ, CMS pages, Media library, Social links, SEO |
| Team & settings | Team & permissions, Access control, Settings (store info, phone, social, delivery/payment toggles) |

Changes made in the admin panel (products, prices, coupons, banners, blog,
delivery charges, payment methods, store phone/social) reflect on the
storefront. The panel path is one env var pair — `ADMIN_PATH` and
`NEXT_PUBLIC_ADMIN_PATH` (default `foisal`); change both together and
redeploy.

## 3. Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15.5 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS 3, Hind Siliguri / Noto Sans Bengali |
| Database / Auth / Storage | Supabase (Postgres, RLS, Auth, Storage buckets) |
| Validation / security | Zod, bcryptjs, jose (signed stream tokens), middleware CSP |
| Live video | hls.js, MediaMTX (HLS), go2rtc (WebRTC), Imou / EZVIZ cloud bridge |
| Maps | Leaflet / react-leaflet, MapLibre GL |
| Icons / misc | lucide-react, qrcode |
| Mobile shell | Capacitor (Android) |
| Runtime | Node.js 22 |
| Hosting | Vercel (primary, `vercel.json`, region `sin1`) or Railway (Nixpacks) |

Database shape: 60 tables, 11 views, 11 storage buckets, RPCs including
`place_order()` (one-transaction price/stock/coupon/delivery/order) and
`approve_payment()`. Roles: customer / seller / premium / staff / admin,
enforced by Row Level Security. There is **no migration runner** — SQL files
in `supabase/sql/` are run manually in the Supabase SQL Editor (§7).

## 4. Project structure

```
app/
  (storefront)/     Public shop: home, products, categories, combos, cart,
                    checkout frame, account, market, live, blog, faq, track…
  (auth-frame)/     Login / signup / reset-password screens
  (checkout-frame)/ Checkout flow
  auth/             Supabase auth callback + native (Capacitor) return
  foisal/           Admin panel (login + protected sections, §2)
  api/              Server routes: orders, payments, coupons, cart, search,
                    reviews, sellers, farms, stream, cam, wallet, premium,
                    subscriptions, support chat, upload, push, foisal admin…
components/         UI: home, shop, cart, checkout, admin, seller, live,
                    farm, account, chat, payment, 3d (hero ring, tilt, reveal)
lib/                Data layer: queries, orders, payments, premium, wallet,
                    referral, coupons, delivery, SEO, Supabase clients,
                    remote-images, bd-locations, validation, permissions…
supabase/sql/       RESET_AND_FULL_SETUP.sql (§7, সব মুছে নতুন) + FULL_SETUP_ONE_FILE.sql
                    (01–37 এক ফাইলে) + MAKE_ADMINS.sql (admin, আলাদা) + 00–37 নাম্বার করা ফাইল
scripts/            Type generator, SQL/column/permission checkers, security
                    scan, bundle budget, payment/order/tracking tests
docs/               Live-camera guides, security/audit/deploy notes
public/             brand/logo.svg, favicon.svg, category images
middleware.ts       CSP, admin-path guard, Supabase session refresh
next.config.ts      Image remote patterns, security headers
vercel.json         Vercel framework/region/headers
railway.json        Railway builder (Nixpacks)
nixpacks.toml       Railway Node 22 pin + install/build/start phases
.nvmrc              22
capacitor.config.ts Android shell
Caddyfile*          Stream-edge reverse proxy (live cameras)
docker-compose.*.yml MediaMTX / go2rtc stream stack
mediamtx.yml, go2rtc.yaml  Stream server config
.env.example        Every env var, explained inline (§6)
ASSETS.md           Remote image sources
SECURITY_REPORT.md  Security review notes
CHANGELOG.md        Project history
```

## 5. Local setup (লোকাল সেটআপ)

Prerequisites: **Node.js 22** and a Supabase project (§7).

```bash
git clone https://github.com/Foisal777/Biswas-agro-2.0.git
cd Biswas-agro-2.0
npm install
cp .env.example .env.local
# Edit .env.local: fill NEXT_PUBLIC_SUPABASE_URL,
# NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY (see §6)
npm run dev
```

Open http://localhost:3000 — storefront. Admin: http://localhost:3000/foisal

Verify before deploying:

```bash
npm run typecheck
npm run build
npm start          # production server on $PORT (default 3000)
```

Without Supabase keys the pages still render with friendly empty states,
but products/orders/admin need the database set up (§7).

## 6. Environment variables (Env ভ্যারিয়েবল)

Copy `.env.example` to `.env.local` locally; add the same keys in
Vercel → Project → Settings → Environment Variables, or as Railway service
variables. **Never commit real secret values.** `.env.example` in this repo
contains placeholders only.

### Required (Supabase + site)

| Variable | Meaning |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL, e.g. `https://<your-project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key (`sb_publishable_…`). Public by design; RLS is the real boundary. Legacy fallback name: `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| `SUPABASE_SECRET_KEY` | Secret key (`sb_secret_…`). **Server only** — never prefix with `NEXT_PUBLIC_`. Legacy fallback: `SUPABASE_SERVICE_ROLE_KEY` |
| `SUPABASE_TIMEOUT_MS` | Hard deadline per server query (default `8000`) |
| `SUPABASE_PROBE_AFTER_MS` | Pause before re-probing Supabase after a network failure (default `3000`) |
| `NEXT_PUBLIC_SITE_URL` | The one place the deployment address is spelled (metadata, sitemap, canonical, OG). No trailing slash. Changing it needs a redeploy |
| `ADMIN_PATH` / `NEXT_PUBLIC_ADMIN_PATH` | Admin panel path (default `foisal`). Change both together, then redeploy |

### Store contact & analytics

| Variable | Meaning |
|---|---|
| `NEXT_PUBLIC_PHONE` | Store phone, e.g. `+8801703500518` |
| `NEXT_PUBLIC_WHATSAPP` | WhatsApp number without `+`, e.g. `8801703500518` |
| `NEXT_PUBLIC_GA_ID` | GA4 measurement ID; empty = analytics off |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` | Google Search Console HTML-tag value |
| `NEXT_PUBLIC_BING_SITE_VERIFICATION` | Bing Webmaster value (optional) |

### SMS / OTP

| Variable | Meaning |
|---|---|
| `SMS_PROVIDER` | `sslwireless` \| `bulksmsbd` \| `none`; unset = OTP returned in API response in non-production (dev mode) |
| `SMS_API_KEY`, `SMS_SENDER_ID`, `SMS_API_URL` | Provider credentials/endpoint |

### Payments (sandbox by default — §9)

| Variable | Meaning |
|---|---|
| `PAYMENTS_SANDBOX` | `true` until live gateways are configured and tested |
| `BKASH_BASE_URL` | Sandbox: `https://tokenized.sandbox.bka.sh/v1.2.0-beta` |
| `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD` | bKash merchant credentials |
| `BKASH_CALLBACK_URL` | e.g. `https://bishwasagro.vercel.app/api/payments/bkash/callback` |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX` | SSLCommerz store credentials + sandbox flag |
| `NAGAD_MERCHANT_ID`, `NAGAD_MERCHANT_PRIVATE_KEY`, `NAGAD_BASE_URL` | Nagad merchant credentials; sandbox base `https://sandbox-ssl.mynagad.com` |

### Live farm streaming (optional — leave empty to keep dark)

| Variable | Meaning |
|---|---|
| `STREAM_PROXY_TARGET`, `STREAM_PUBLIC_BASE` | MediaMTX/go2rtc edge location / public HLS base |
| `GO2RTC_WHEP_URL` | go2rtc WebRTC endpoint |
| `IMOU_APP_ID`, `IMOU_APP_SECRET`, `IMOU_API_HOST`, `IMOU_STREAM_ID` | Imou Life cloud bridge (BD accounts: Singapore host; stream `1`=SD, `0`=HD) |
| `CAM_PLAYLIST_TTL_MS` | Vendor playlist cache TTL (default `20000`) |
| `EZVIZ_APP_KEY`, `EZVIZ_APP_SECRET`, `EZVIZ_API_HOST` | EZVIZ cloud bridge |
| `CAM_ALLOW_DIRECT_HLS` | Allow public `.m3u8` camera links (bypasses proxy origin check) |
| `STREAM_PROXY_SECRET`, `STREAM_EDGE_SECRET`, `STREAM_TOKEN_SECRET` | Shared/signing secrets for the stream edge and 5-minute tokens |
| `MEDIAMTX_PUBLISH_PASS`, `MEDIAMTX_READ_PASS`, `MEDIAMTX_READ_AUTH` | MediaMTX publish/read passwords (required by docker-compose) |
| `APP_INTERNAL_URL` | Public app URL for stream-edge `forward_auth` |

### Push, email, misc

| Variable | Meaning |
|---|---|
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push VAPID pair + contact (`mailto:…`) |
| `FCM_SERVER_KEY` | Firebase Cloud Messaging (Android push) |
| `RESEND_API_KEY`, `EMAIL_FROM` | Transactional email via Resend |
| `ORDER_QR_SECRET` | Salt for parcel QR tokens (derived from Supabase keys if unset) |
| `CAPACITOR_SERVER_URL` | Android shell target URL (see `.env.example` notes) |

Not used by this app — do **not** add: `JWT_SECRET`, `ADMIN_EMAIL`,
`ADMIN_PASSWORD`, `SEED_SECRET`. Sessions are Supabase cookies
(`@supabase/ssr`); there is no bootstrap endpoint (§8).

## 7. Supabase setup & SQL order

**⭐ সবচেয়ে সহজ পথ / Easiest path — এক ফাইলেই সব:**
`supabase/sql/FULL_SETUP_ONE_FILE.sql` — 01 থেকে 37 পর্যন্ত সব SQL এক
ফাইলে, ঠিক order-এ (seed, admin, payment, security lock 36+37 সহ)।
শুধু `00_RESET_ALL_DANGEROUS.sql` নেই (ওটা ডেটাবেস মুছে ফেলে)।
1. আগে admin user বানান: Authentication → Users → Add user,
   email `foysaliqbal09@gmail.com` (বা ফাইলের 12 নম্বর section-এ
   `v_email` বদলে নিন), শক্ত password, ☑ **Auto Confirm User**।
2. SQL Editor-এ পুরো `FULL_SETUP_ONE_FILE.sql` paste করে **Run** চাপুন — একবারই।
3. শেষে **"FULL SETUP DONE"** দেখলেই হয়ে গেছে। তারপর site redeploy করুন।
আগে শুধু `ALL_IN_ONE.sql` (পুরোনো, 01–10) চালিয়ে থাকলেও এই ফাইল পুরোটা চালানো
নিরাপদ — guarded/idempotent, duplicate হবে না।

**সব মুছে একেবারে নতুন করে শুরু করতে চান?** → `RESET_AND_FULL_SETUP.sql`
(ওই একটাই ফাইল: প্রথমে 00 রিসেট, তারপর 01–37)। ⚠️ এতে সব অর্ডার/পেমেন্ট/পণ্য মুছে যাবে,
আগে Backup নিন। admin আলাদাই: `MAKE_ADMINS.sql`।

**Alternative — numbered path:**
1. Create a project at https://supabase.com/dashboard (region:
   Southeast Asia / Singapore is closest to Bangladesh).
2. SQL Editor → run the files in `supabase/sql/` **in number order**.
   `FULL_SETUP_ONE_FILE.sql` (and its identical copy `ALL_IN_ONE.sql`) does
   everything at once; `RESET_AND_FULL_SETUP.sql` wipes first and then rebuilds.
3. Create the admin user, then run `12_make_admin.sql` (§8).
4. Authentication → URL Configuration: Site URL
   `https://bishwasagro.vercel.app`, Redirect URLs
   `https://bishwasagro.vercel.app/**` and `http://localhost:3000/**`.
5. Verify with `13_verify_setup.sql` and `/foisal` → System Check.

| Order | File | What it does |
|---|---|---|
| 00 | `00_RESET_ALL_DANGEROUS.sql` | ⚠️ Wipes the schema. Fresh/reset only, after backup |
| 01 | `01_extensions_and_enums.sql` | Extensions + enum types |
| 02 | `02_core_tables.sql` | Profiles, settings, core tables |
| 03 | `03_catalog_tables.sql` | Categories, farms, cameras, sellers, products, coupons, delivery, combos, packages |
| 04 | `04_orders_payments_tables.sql` | Orders, items, payments, parcels |
| 05 | `05_premium_reviews_tables.sql` | Premium, reviews |
| 06 | `06_homepage_cms_tables.sql` | Homepage sections, banners, blog, FAQ |
| 07 | `07_functions_and_triggers.sql` | RPCs (`place_order`, …) + triggers |
| 08 | `08_rls_policies.sql` | Row Level Security policies |
| 09 | `09_storage_buckets_and_policies.sql` | 11 storage buckets + policies |
| 10 | `10_indexes_and_views.sql` | Indexes + 11 views |
| 11 | `11_seed_sample_data.sql` | Optional demo data: 9 categories, 5 farms, 10 cameras, 47 products, 4 combos, 3 packages, 3 coupons, 4 payment methods, 3 plans, 12 home sections, 6 blog, 6 FAQ (idempotent) |
| 12 | `12_make_admin.sql` | Promotes the admin email to admin role (after §8 step 1) |
| 13 | `13_verify_setup.sql` | Setup verification queries |
| 14 | `14_storage_fix.sql` | Storage bucket fixes |
| 15 | `15_seller_applications_and_panel_path.sql` | Seller applications + panel path |
| 16 | `16_verify_seller_rls_and_storage.sql` | Seller RLS/storage verification |
| 17–21 | `17_payments_reset.sql` … `21_payments_seed.sql` | Payment system schema, functions, RLS, seed |
| 22 | `22_seller_logo_banner.sql` | Seller logo/banner |
| 23 | `23_premium_payment_approval.sql` | Premium payment approval |
| 24 | `24_camera_cloud_bridge.sql` | Imou/EZVIZ camera bridge |
| 25 | `25_coupons_referrals_wallet.sql` | Coupons, referrals, wallet |
| 26 | `26_footer_payments.sql` | Footer payment methods |
| 27 | `27_live_chat.sql` | Live support chat |
| 28–29 | `28_security_hardening.sql`, `29_security_hardening.sql` | Security hardening |
| 30–31 | `30_critical_fixes.sql`, `31_security_reliability_fixes.sql` | Critical + reliability fixes |
| 32 | `32_team_permission_console.sql` | Team permissions |
| 33 | `33_seller_farm_profile_sync.sql` | Seller ↔ farm profile sync |
| 34–35 | `34_live_tv_channels.sql`, `35_seller_tv_channels.sql` | Live TV channels |
| 36 | `36_lock_client_writes.sql` | 🔴 **Must run** (after 35): stops logged-in customers changing wallet balance via direct REST calls. Re-run if 08/14 are re-run |
| 37 | `37_lock_cameras_and_leftovers.sql` | 🔴 **Must run** (after 36): locks camera stream links/keys and channel writes |

Full click-by-click Bangla instructions, checklist, troubleshooting and the
launch checklist are in the Bangla guide below (§২).

## 8. Admin account setup

> লগইন হচ্ছে না? আগে **[§0](#0--অ্যাডমিন-প্যানেলে-লগইন-হচ্ছে-না--সমাধানadmin-login)** দেখুন —
> সেখানে লক্ষণ ধরে ধরে সমাধান, ডায়াগনস্টিক বক্স আর লোকাল DEV মোডের কথা আছে।

There is no bootstrap endpoint and no default password:

1. Supabase → Authentication → Users → **Add user** (admin email + strong
   password, tick **Auto Confirm**). The seeded admin email in
   `12_make_admin.sql` is `foysaliqbal09@gmail.com` — edit that file first if
   your admin email is different.
2. SQL Editor → run `supabase/sql/12_make_admin.sql`.
3. Sign in at `/foisal` (or your `ADMIN_PATH`) and open **System Check**.

**একসাথে ২-৩ জন admin / Multiple admins at once:** run
`supabase/sql/MAKE_ADMINS.sql` separately anytime — create each user in
Authentication → Users (Auto Confirm), put their e-mails in the file's
EDIT HERE list, paste the whole file in the SQL Editor and Run. One
NOT FOUND user does not block the others; safe to re-run.

**Admin login হচ্ছে কিন্তু প্যানেল খুলছে না? / Login succeeds but panel
does not open:** the admin login page has a **লগইন যাচাই** (diagnostic) box —
press **সমস্যা যাচাই করুন**. It shows the build version, the Supabase
project ref the site is pointing at, whether the session cookie reaches
the server, your profile row and role. Check in order: (1) you redeployed
the latest commit (build id on the login page changes every deploy);
(2) FULL_SETUP / MAKE_ADMINS SQL was run in the SAME Supabase project
whose ref is shown on the login page; (3) MAKE_ADMINS returned
`ADMIN DONE` for the exact e-mail you log in with, and that user was
created with **Auto Confirm**; (4) `ADMIN_PATH` and
`NEXT_PUBLIC_ADMIN_PATH` match each other or are both unset/`foisal`,
then redeploy (NEXT_PUBLIC values bake in at build time); (5) try an
Incognito window to rule out stale cookies/service worker.

## 9. Payments (পেমেন্ট)

- **Cash on Delivery** works out of the box.
- **Manual bKash / Nagad / Rocket:** customer sends money to the number set
  in Admin → Payment Methods and submits the TrxID; admin verifies and
  approves (`approve_payment()`). Seed numbers are placeholders
  (`01XXXXXXXXX`) — replace them in the admin panel before launch.
- **Gateway bKash / SSLCommerz / Nagad:** code + sandbox endpoints are wired
  via env vars (§6). Keep `PAYMENTS_SANDBOX=true` and
  `SSLCOMMERZ_SANDBOX=true` until live merchant keys are added **and** a real
  end-to-end test order (pay → callback → order status → refund path) passes.
  Only then set sandbox flags to `false`.

## 10. Coupons & delivery rules

Live store coupons: **NEW200**, **FRESH100**, **BISWAS15** (manage in
Admin → Coupons). Seed coupons from `11_seed_sample_data.sql`:
`BISWAS10` (10%, min ৳500, max discount ৳200), `FRESH100` (৳100 off,
min ৳900), `NEW200` (৳200 off, min ৳1500).

Delivery (seed defaults, editable in Admin → Delivery):
**Dhaka ৳60 · outside Dhaka ৳120 · free over ৳1200**; combos get free
delivery. District-wise rates/ETAs are seeded in `delivery_charges`.
Same-day delivery in Dhaka city for orders before 10:00.

## 11. Deploy: Vercel

1. Vercel → Add New → Project → import `Foisal777/Biswas-agro-2.0`.
2. Framework preset: **Next.js** (auto-detected; `vercel.json` sets region
   `sin1` + security headers). Build: `npm run build`. Node: 22.
3. Settings → Environment Variables: add every key from `.env.example`
   with real values (§6). Set `NEXT_PUBLIC_SITE_URL` to the deployment URL.
4. Deploy, then update Supabase Auth URL Configuration (§7 step 4) and
   `BKASH_CALLBACK_URL` to the live domain. Changing
   `NEXT_PUBLIC_SITE_URL` needs a redeploy.

## 12. Deploy: Railway

Node 22 is pinned three ways so Nixpacks cannot fall back to Node 20
(Supabase JS deprecates Node ≤20): `engines.node >=22` in `package.json`,
`.nvmrc` (`22`), and `nixpacks.toml` (`NIXPACKS_NODE_VERSION=22`,
`nixPkgs=["nodejs_22"]`, install `npm ci --include=dev`, build
`npm run build`, start `npm start`). `railway.json` pins the Nixpacks
builder. The `start` script listens on `$PORT` (Railway injects it),
falling back to 3000 locally.

1. Railway → New Project → Deploy from GitHub repo `Foisal777/Biswas-agro-2.0`.
2. Service → Variables: add the env vars from `.env.example` (§6).
3. Deploy. A **fresh deploy** is required for the Node 22 pin to take
   effect; check the build log shows Node 22 and no Supabase Node warning.
4. If the demo-catalogue notice shows, the Supabase variables are missing
   in Railway — see §15.

## 13. npm scripts

| Script | What it does |
|---|---|
| `npm run dev` | Dev server on port 3000 |
| `npm run build` | Production build |
| `npm start` | Production server on `$PORT` (default 3000) |
| `npm run lint` | ESLint (next lint) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run verify` | Full check suite: typecheck, lint, SQL/chat/column/permission checks, security **+ admin-login** + order/payment/tracking/stream/slot/seller tests, security scan, bundle budget (needs a `npm run build` first for the budget step) |
| `npm run db:types` | Regenerate `lib/database.types.ts` from SQL |
| `npm run db:check` | Validate SQL files |
| `npm run db:columns` / `db:permissions` / `db:chat` / `db:stream` | Schema, RLS permission, live-chat, stream checks |
| `npm run test:admin-login` | Admin door: cookie-preserving redirects, dev-mode role, production guard, no admin-path leak |
| `npm run test:security` / `test:orders` / `test:payments` / `test:tracking` / `test:stream` / `test:slots` / `test:sellersync` / `test:cctv` | Focused test scripts in `scripts/` |
| `npm run doctor` / `doctor -- you@mail.com` | Terminal admin-login diagnosis (env, project, auth user, profile role) — read-only |
| `npm run security` | Security scan |
| `npm run budget` / `budget:report` | Bundle-size budget check/report |
| `npm run analyze` | Bundle analysis build |
| `npm run lighthouse` | Lighthouse audit |
| `npm run cap:sync` | Capacitor Android sync |

## 14. Security notes

- RLS is the security boundary; the publishable key is public by design.
  The secret key is server-only — never expose it with `NEXT_PUBLIC_`.
- Run SQL **36** and **37** (§7) — without them, wallet balances and camera
  stream keys are writable/readable via direct REST calls.
- No default admin password; admin is a Supabase Auth user + role (§8).
- Middleware sets CSP and guards the admin path; `vercel.json` adds HSTS,
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy`. Account pages are `noindex`.
- Stream tokens are signed and short-lived (5 minutes); MediaMTX requires
  publish/read passwords — an unset password must never become an open camera.
- Replace seed placeholder payment numbers and demo catalog/coupons before
  public launch; keep payments in sandbox until the live test order passes.
- See `SECURITY_REPORT.md` and `docs/security-*.md` for the full reviews.


## 15. Products not loading after deploy? (ডিপ্লয়ের পর পণ্য লোড হচ্ছে না)

If the deployed site shows a yellow **"ডেমো ক্যাটালগ দেখানো হচ্ছে"** notice,
the shop is serving the built-in fallback catalogue
(`lib/fallback-catalog.ts`, 47 seed products) because the database returned
no products. The shop is never blank, but real products need these steps:

1. **Set the Supabase env vars in the deployment** (Vercel → Settings →
   Environment Variables, or Railway → Service → Variables), then
   **redeploy** — `NEXT_PUBLIC_*` values are baked in at build time, so
   changing them without a fresh deploy changes nothing:
   - `NEXT_PUBLIC_SUPABASE_URL` — your Supabase project URL
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or legacy
     `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`) —
     server-only, never prefix it with `NEXT_PUBLIC_`
   - `NEXT_PUBLIC_SITE_URL` — the deployed site URL
2. **Run the SQL files** in Supabase → SQL Editor, in order
   `supabase/sql/FULL_SETUP_ONE_FILE.sql` (01–37 এক ফাইলে) — অথবা numbered `01` → `37`. 🔴 **36 and 37 must run** (FULL_SETUP ফাইলে ভেতরেই আছে)
   (§7). Without the schema, every product query errors and the fallback
   catalogue is served.
3. **Seed the catalogue**: run `11_seed_sample_data.sql` for the demo
   catalogue (9 categories, 47 products, combos, plans), or add your own
   products in `/foisal` → পণ্য. An empty `products` table also triggers the
   fallback catalogue.
4. **Check RLS**: if products exist in the table but the site still shows the
   demo notice, the read policies from `08_rls_policies.sql` (and later
   hardening files) were not applied, or the secret key above is wrong.
   `/foisal/system-check` reports product counts and missing setup.
5. **Redeploy after any env change** and hard-refresh (Ctrl/Cmd+Shift+R).
   Product photos come from Supabase Storage (`*.supabase.co` is allowed in
   `next.config.ts` image patterns) and Unsplash; a broken photo falls back
   to a category image automatically.

The site is responsive for mobile, iPhone/iOS Safari, tablet, laptop and
desktop: fluid grids (2 columns on phones → 4 on desktop), `dvh` viewport
units, safe-area insets, 16px inputs (no iOS focus zoom), 44px touch
targets, and admin tables that scroll inside their card.

---

# বিশ্বাস এগ্রো (Biswas Agro) — Farm to Family

খামার থেকে সরাসরি পরিবারের টেবিলে — অর্ডার, ম্যানুয়াল পেমেন্ট, মাল্টি-সেলার মার্কেটপ্লেস,
লাইভ খামার ক্যামেরা, প্রিমিয়াম সাবস্ক্রিপশন, ব্লগ আর একটি সম্পূর্ণ বাংলা অ্যাডমিন প্যানেল।

| | |
|---|---|
| **স্ট্যাক** | Next.js 15.5 (App Router) · React 19 · TypeScript · Tailwind 3 · Supabase (Postgres + Auth + Storage) |
| **ভাষা** | পুরো ইন্টারফেস বাংলা, মুদ্রা ৳, তারিখ বাংলায় |
| **অ্যাডমিন প্যানেল** | `/foisal` (`NEXT_PUBLIC_ADMIN_PATH` দিয়ে বদলানো যায়) |
| **ডেটাবেস** | `supabase/sql/FULL_SETUP_ONE_FILE.sql` — 01–37 সব এক ফাইলে, SQL Editor-এ একবার paste করে Run (আলাদা নম্বরযুক্ত ফাইলও আছে) |
| **টাইপ** | `lib/database.types.ts` — SQL থেকে জেনারেট করা (`npm run db:types`) |
| **ডিপ্লয়** | Vercel (প্রধান) অথবা Railway (Node 22) |

> **এই রিপোতে কোনো মাইগ্রেশন রানার নেই।** অ্যাপ কখনো নিজে SQL চালায় না, কখনো
> `db push` করে না। স্কিমা বদলাতে হলে SQL Editor-এ ফাইল চালাতে হবে — নিচের
> “Supabase সেটআপ” অংশটি ঠিক সেই কাজটির জন্য লেখা।

---

## 🔴 জরুরি: `36_lock_client_writes.sql` চালান

Supabase → SQL Editor → `supabase/sql/36_lock_client_writes.sql` → Run
(35-এর পরে)। এটি না চালালে লগইন করা যেকোনো গ্রাহক সরাসরি REST কল দিয়ে নিজের
ওয়ালেট ব্যালেন্স বদলাতে পারে। `08` বা `14` পরে আবার চালালে এটিও আবার চালান।
ফাইলের নিচের query দিয়ে দেখে নিন আগে কেউ ব্যালেন্স বদলেছে কি না।

## 🔴 এরপর `37_lock_cameras_and_leftovers.sql` চালান

36-এর পরে একই ভাবে Run করুন। ক্যামেরার stream link/key সরাসরি REST দিয়ে পড়া বা
চ্যানেল যোগ করা বন্ধ করে। ফাইলের নিচের query দুটি দিয়ে দেখে নিন কোনো বিক্রেতা
অন্যের খামারের সাথে যুক্ত হয়ে আছে কি না।

---

## ১. দ্রুত চেহারা (৩০ সেকেন্ডে)

```
supabase/sql/        ৩৮টি SQL ফাইল (00–37) — এটাই ডেটাবেসের একমাত্র সত্য
scripts/             টাইপ জেনারেটর, SQL ভ্যালিডেটর, কলাম-চেক, সিকিউরিটি ও বাজেট স্ক্যান
lib/                 ডেটা লেয়ার (queries, data, orders, manual-payments, premium, …)
app/(storefront)/    পাবলিক সাইট
app/foisal/          অ্যাডমিন প্যানেল (লগইন + ৩৫ পেজ)
app/api/             সার্ভার রুট (চেকআউট, পেমেন্ট, রিভিউ, CRUD, সিস্টেম চেক)
components/          UI (admin/, shop/, live/, payments/, home/, account/)
```

পাবলিক সাইট কখনো ভুলের স্ক্রিন দেখায় না: ডেটাবেস ডাউন থাকলে বা টেবিল খালি থাকলে
সেকশনটি সুন্দর “এখনো কিছু নেই” অবস্থায় রেন্ডার হয় (`lib/data.ts` → `safe()`),
এরর শুধু সার্ভার লগে যায়।

---

## ২. Supabase সেটআপ — ধাপে ধাপে (কোড না জানলেও পারবেন)

নিচের ১১টি ধাপ ঠিক ক্রমে করুন। প্রতিটি ধাপে বলা আছে **কোথায় ক্লিক করবেন**,
**কী দেখবেন** আর **সমস্যা হলে কী করবেন**।

### চেকলিস্ট (প্রিন্ট করে টিক দিন)

- [ ] **১.** Supabase-এ নতুন প্রজেক্ট
- [ ] **২.** SQL Editor-এ `00` → `37` ফাইলগুলো ক্রমে চালানো (৩৬ ও ৩৭ অবশ্যই)
- [ ] **৩.** Authentication → Users-এ অ্যাডমিন ইউজার, তারপর `12_make_admin.sql`
- [ ] **৪.** Auth → URL Configuration (Site URL + Redirect URLs)
- [ ] **৫.** (ঐচ্ছিক) Google লগইন
- [ ] **৬.** Storage-এ ১১টি বাকেট আছে কি না দেখা
- [ ] **৭.** Vercel-এ Environment Variables
- [ ] **৮.** `13_verify_setup.sql` + `/foisal` → System Check
- [ ] **৯.** রিসেটের আগে ব্যাকআপ
- [ ] **১০.** লঞ্চ-পূর্ব চেকলিস্ট
- [ ] **১১.** সমস্যা হলে Troubleshooting

---

### ধাপ ১ — নতুন প্রজেক্ট তৈরি

1. <https://supabase.com/dashboard> → **New project**
2. **Organization** বেছে নিন → **Name**: `biswas-agro`
3. **Database Password**: শক্ত পাসওয়ার্ড, পাসওয়ার্ড ম্যানেজারে রাখুন
4. **Region**: `Southeast Asia (Singapore)` — বাংলাদেশ থেকে সবচেয়ে কাছের
5. **Create new project** → ২ মিনিট অপেক্ষা করুন
6. **Project Settings → Data API** থেকে কপি করে রাখুন:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **Publishable key** (`sb_publishable_…`) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - **Secret key** (`sb_secret_…`) → `SUPABASE_SECRET_KEY` (শুধু সার্ভারে, কখনো `NEXT_PUBLIC_` নয়)

### ধাপ ২ — SQL ফাইল চালানো (সবচেয়ে গুরুত্বপূর্ণ ধাপ)

বাম মেনু → **SQL Editor** → **New query** → ফাইল খুলে পুরোটা পেস্ট → **Run**
(`Ctrl/⌘ + Enter`)। **একবারে একটি ফাইল**, নিচের ক্রমে।

| ফাইল | কী করে | কখন চালাবেন | সফল হলে দেখবেন | এরর হলে |
|---|---|---|---|---|
| `00_RESET_ALL_DANGEROUS.sql` | **সব** অ্যাপ টেবিল/ভিউ/ফাংশন/ট্রিগার/পলিসি/এনাম/স্টোরেজ পলিসি/বাকেট মুছে ফেলে। `auth.users`-কে **স্পর্শ করে না** | শুধু তখন, যখন পুরোনো/নোংরা ডেটাবেস পরিষ্কার করতে চান (নতুন প্রজেক্টে দরকার নেই) | `Success. No rows returned` | `permission denied` → প্রজেক্টের owner হিসেবে লগইন করুন |
| `01_extensions_and_enums.sql` | `pgcrypto`, `pg_trgm` এক্সটেনশন + ৩০টি enum + `set_updated_at()` | ০০-এর পরে (বা নতুন প্রজেক্টে সবার আগে) | `Success. No rows returned` | `extension already exists` → উপেক্ষা করুন, ইডেমপোটেন্ট |
| `02_core_tables.sql` | `profiles`, `addresses`, `site_settings`, `social_links`, `team_members`, `static_pages`, `audit_log`, `media_assets`, `seo_meta`, `contact_messages`, `newsletter_subscribers`, `login_attempts` | ০১-এর পরে | `Success. No rows returned` | `relation already exists` → ঠিক আছে, `if not exists` ব্যবহার করা হয়েছে |
| `03_catalog_tables.sql` | ক্যাটাগরি, খামার, ক্যামেরা, সেলার, পেআউট, পণ্য, কুপন, ডেলিভারি চার্জ, কম্বো, প্যাকেজ | ০২-এর পরে | `Success` | `type … does not exist` → ০১ চালাননি |
| `04_orders_payments_tables.sql` | কার্ট, অর্ডার, `order_items`, `sub_orders`, পেমেন্ট মাধ্যম/পেমেন্ট/লগ, পার্সেল, কাস্টম কম্বো | ০৩-এর পরে | `Success` | একই — আগের ফাইল বাদ পড়েছে |
| `05_premium_reviews_tables.sql` | `user_subscriptions`, `access_codes`, `trials`, `stream_tokens`, `premium_devices`, রিভিউ+ছবি+ট্যাগ, অভিযোগ, নোটিফিকেশন, পুশ/FCM, উইশলিস্ট | ০৪-এর পরে | `Success` | আগের ফাইল বাদ পড়েছে |
| `06_homepage_cms_tables.sql` | হিরো স্লাইড, হোমপেজ সেকশন, ব্যানার, মেনু, ব্লগ, FAQ | ০৫-এর পরে | `Success` | — |
| `07_functions_and_triggers.sql` | `is_admin()`/`is_seller()` ইত্যাদি, `handle_new_user()` (signup কখনো ফেল করবে না), `place_order()` (এক ট্রানজ্যাকশনে অর্ডার), `approve_payment()`, রেটিং/কমপ্লেইন/অডিট হেল্পার, সব ট্রিগার | ০৬-এর পরে | `Success` | `function … already exists` → ঠিক আছে |
| `08_rls_policies.sql` | **প্রতিটি** টেবিলে RLS: পাবলিক শুধু প্রকাশিত, নিজের ডেটা নিজের, সেলার নিজের, অ্যাডমিন `is_admin()` | ০৭-এর পরে | `Success` | `policy … already exists` → ঠিক আছে |
| `09_storage_buckets_and_policies.sql` | ১১টি বাকেট + সাইজ/টাইপ গার্ড + পলিসি (`payment-proofs` প্রাইভেট) | ০৮-এর পরে | `Success` | `bucket already exists` → ঠিক আছে |
| `10_indexes_and_views.sql` | ইনডেক্স + ১১টি ভিউ (`public_sellers`, `public_cameras`, `v_payment_queue`, …) | ০৯-এর পরে | `Success` | — |
| `11_seed_sample_data.sql` | **ঐচ্ছিক** ডেমো ডেটা: ৯ ক্যাটাগরি, ৫ খামার, ১০ ক্যামেরা, ৪৭ পণ্য, ৪ কম্বো, ৩ প্যাকেজ, ৩ কুপন, ৪ পেমেন্ট মাধ্যম, ৩ প্ল্যান, ১২ হোম সেকশন, ৬ ব্লগ, ৬ FAQ | ১০-এর পরে (খালি দোকানে দরকার নেই) | `Success` | ডেটা দুবার যোগ হবে না — ইডেমপোটেন্ট |
| `12_make_admin.sql` | `foysaliqbal09@gmail.com`-কে অ্যাডমিন বানায় (profiles.role + auth app_metadata) | ধাপ ৩-এ ইউজার বানানোর **পরে** | `Success` | `no user with that email` → আগে Authentication → Users-এ ইউজার বানান |
| `13_verify_setup.sql` | **রিড-অনলি** চেকলিস্ট: প্রতিটি টেবিল/ফাংশন/ভিউ/ট্রিগার/বাকেট/এনাম/অ্যাডমিন | সবশেষে, আর যেকোনো সময় সন্দেহ হলে | `PASS` সারি (FAIL ০ হওয়া উচিত) | `FAIL` থাকলে `detail` কলামে বলা ফাইলটি আবার চালান |

**`13`-এর পরে — বাড়তি ফাইল (শুধু একবার, পুরোনো ডেটাবেসে):** `14` → `28` পরপর চালান।
এগুলো নতুন ফিচার/ফিক্স যোগ করে; ২৮-টা **সিকিউরিটি হার্ডেনিং** (চ্যাট/ট্রায়াল/স্টাফ ভিউ
ক্লায়েন্ট থেকে বন্ধ, `chat_claim` শুধু সার্ভার থেকে)। **২৮ চালানো বাধ্যতামূলক** —
নাহলে যেকোনো লগইন করা গ্রাহক ব্রাউজারের key দিয়ে সব চ্যাট, স্টাফদের ফোন/ইমেইল আর
নিজের ট্রায়ালের মেয়াদ পর্যন্ত পড়তে/লিখতে পারবে। বিস্তারিত ওই ফাইলের মাথায়।

**⭐ সবচেয়ে সহজ (৩টি ফাইল, সবই `supabase/sql/`-এ):**
`RESET_AND_FULL_SETUP.sql` = প্রথমে সব মুছে ফেলে, তারপর `01`–`37` পুরোটা বানায় (এক ফাইল, এক paste);
`FULL_SETUP_ONE_FILE.sql` = একই জিনিস কিন্তু **ডেটা মোছে না** (`ALL_IN_ONE.sql` এখন এটারই হুবহু কপি);
`MAKE_ADMINS.sql` = শুধু admin বানানোর আলাদা ফাইল (আপনার e-mail বসিয়ে যতবার খুশি চালান)।
বিস্তারিত: `supabase/sql/README.md`।
SQL Editor-এ একবারে পেস্ট করা যায়; কিন্তু কোনো ফাইলে এরর হলে খুঁজে পাওয়া কঠিন —
তাই প্রথমবার আলাদা আলাদা চালানোই ভালো।

**একই ফাইল দুবার চালালে?** সমস্যা নেই — সব ফাইল ইডেমপোটেন্ট (`if not exists`,
`create or replace`, `on conflict`)। `npm run db:check` এই আচরণটাই যাচাই করে।

### ধাপ ৩ — অ্যাডমিন ইউজার তৈরি + `12_make_admin.sql`

1. **Authentication → Users → Add user → Create new user**
2. Email: `foysaliqbal09@gmail.com`, Password: শক্ত পাসওয়ার্ড
3. **Auto Confirm User** টিক দিন (নাহলে লগইনে “invalid login” আসবে)
4. **Save** → তালিকায় ইউজারটি দেখা যাবে
5. **SQL Editor** → `12_make_admin.sql` খুলে ইমেইলটা নিজের ইমেইলে বদলান (দরকার হলে) → **Run**
6. যাচাই: `select email, role from public.profiles where role = 'admin';`

`12` যা করে: `profiles.role = 'admin'`, `is_active = true`, আর
`auth.users.raw_app_meta_data.role = 'admin'` (middleware ও RLS দুটোই একমত থাকে)।

### ধাপ ৪ — Auth → URL Configuration

**Authentication → URL Configuration**

| ফিল্ড | মান |
|---|---|
| **Site URL** | `https://bishwasagro.vercel.app` (কাস্টম ডোমেইন থাকলে সেটি) |
| **Redirect URLs** | `https://bishwasagro.vercel.app/auth/callback` |
| | `http://localhost:3000/auth/callback` |
| | `https://*-<your-team>.vercel.app/auth/callback` (প্রিভিউ ডিপ্লয়ের জন্য) |

**Authentication → Providers → Email**: *Enable email provider* চালু, *Confirm email*
বন্ধ রাখতে পারেন (নাহলে প্রতিটি কাস্টমারকে মেইল কনফার্ম করতে হবে)।
**Authentication → Sessions**: *JWT expiry* ডিফল্ট রাখুন।

### ধাপ ৫ — (ঐচ্ছিক) Google লগইন

1. Google Cloud Console → **APIs & Services → Credentials → Create OAuth client ID**
2. Type: **Web application**; **Authorized redirect URI**:
   `https://<project-ref>.supabase.co/auth/v1/callback`
3. Client ID + Secret কপি করুন
4. Supabase → **Authentication → Providers → Google** → চালু করুন, দুটো মান বসান → **Save**
5. Google Cloud Console-এ **Authorized JavaScript origin**: `https://bishwasagro.vercel.app`

Google লগইন বন্ধ থাকলেও ইমেইল+পাসওয়ার্ড ঠিকঠাক কাজ করে — কিছু ভাঙবে না।

### ধাপ ৬ — Storage বাকেট যাচাই

**Storage** মেনুতে ঠিক এই ১১টি বাকেট থাকবে (১০টি public, ১টি private):

`avatars` · `product-images` · `category-images` · `farm-images` · `logos` ·
`slides` · `team` · `review-photos` · `complaint-photos` · `blog-images` ·
**`payment-proofs` (private)**

`09_storage_buckets_and_policies.sql` এগুলো নিজেই বানায়। কোনোটি না থাকলে ওই ফাইলটি
আবার চালান, অথবা Storage → **New bucket** দিয়ে নাম হুবহু মিলিয়ে বানান।

### ধাপ ৭ — Vercel-এ Environment Variables

**বাধ্যতামূলক (অ্যাপ চালু হওয়ার জন্য)**

| নাম | কোথায় পাবেন |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → Data API → Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys → publishable |
| `SUPABASE_SECRET_KEY` | Project Settings → API Keys → secret (**server only**) |
| `NEXT_PUBLIC_SITE_URL` | `https://bishwasagro.vercel.app` |

**ঐচ্ছিক (ফিচার চালু করে)**

`NEXT_PUBLIC_ADMIN_PATH` / `ADMIN_PATH` (ডিফল্ট `foisal`), `SUPABASE_TIMEOUT_MS`,
`STREAM_PROXY_TARGET`, `GO2RTC_WHEP_URL`, `STREAM_PROXY_SECRET`,
`STREAM_TOKEN_SECRET`/`JWT_SECRET`, `ORDER_QR_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`,
`SMS_PROVIDER`/`SMS_API_KEY`/`SMS_SENDER_ID`/`SMS_API_URL`,
`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`, `FCM_SERVER_KEY`,
`BKASH_*`, `NAGAD_*`, `SSLCOMMERZ_*`, `PAYMENTS_SANDBOX`,
`NEXT_PUBLIC_PHONE`, `NEXT_PUBLIC_WHATSAPP`, `NEXT_PUBLIC_GA_ID`,
`NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, `NEXT_PUBLIC_BING_SITE_VERIFICATION`।

Vercel: **Settings → Environment Variables → Add** → প্রতিটি নাম/মান →
**Production + Preview + Development** তিনটেতেই টিক → **Save** → **Deployments →
Redeploy** (এনভায়রনমেন্ট শুধু নতুন ডিপ্লয়ে লোড হয়)।

### ধাপ ৮ — যাচাই: `13_verify_setup.sql` + `/foisal` System Check

1. SQL Editor → `13_verify_setup.sql` → **Run**
   - `section / item / status / detail` কলামে তালিকা আসবে
   - লক্ষ্য: **০টি FAIL** (WARN থাকতে পারে — সাধারণত সিড ডেটা বা প্লেসহোল্ডার নম্বর)
2. সাইটে লগইন করুন → `https://bishwasagro.vercel.app/foisal` → **সিস্টেম চেক**
   - অ্যাপের ভেতর থেকে একই পরীক্ষা: প্রতিটি টেবিল পড়া, ভিউ/ফাংশন, write probe,
     ১১টি বাকেট, `payment-proofs` প্রাইভেট কি না, আপলোড-ডাউনলোড-ডিলিট, অ্যাডমিন।
   - কিছু লাল হলে নিচে আসল Postgres বাক্যটি দেখা যাবে — সেটি হুবহু কপি করে খুঁজুন।

### ধাপ ৯ — রিসেটের আগে ব্যাকআপ (যদি `00` চালাতে হয়)

`00_RESET_ALL_DANGEROUS.sql` **সব ডেটা মুছে দেয়**। আগে:

1. **Database → Backups** → *Scheduled* আছে কি না দেখুন (Free প্ল্যানে নেই → ম্যানুয়াল)
2. **SQL Editor**-এ `pg_dump` শেল নেই, তাই টেবিল ধরে ধরে CSV:
   ```sql
   copy (select * from public.orders) to stdout with (format csv, header true);
   ```
   (Supabase SQL Editor `copy … to stdout` সাপোর্ট করে; ফলাফল কপি করে ফাইলে রাখুন)
3. অথবা টার্মিনাল থেকে (আপনার পিসিতে `psql` থাকলে):
   ```bash
   pg_dump "postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres" \
     --no-owner --no-privileges -f backup-$(date +%F).sql
   ```
4. Storage-এর ফাইল আলাদা করে নামিয়ে রাখুন (Storage → bucket → Download)

### ধাপ ১০ — লঞ্চ-পূর্ব চেকলিস্ট

- [ ] `13_verify_setup.sql` → ০ FAIL, `/foisal` → System Check সব সবুজ
- [ ] `npm run verify` লোকালি পাস (typecheck + lint + SQL + কলাম + সিকিউরিটি + বাজেট)
- [ ] `/foisal` → পেমেন্ট মাধ্যম: আসল bKash/Nagad/ব্যাংক নম্বর বসানো (প্লেসহোল্ডার `01XXX…` বদলানো)
- [ ] `/foisal` → সেটিংস: ডেলিভারি চার্জ, ফ্রি ডেলিভারি সীমা, কমিশন, অ্যানাউন্সমেন্ট
- [ ] `/foisal` → ক্যামেরা/খামার: অন্তত ১টি খামার, ১টি অনলাইন ক্যামেরা
- [ ] `/foisal` → হোমপেজ সেকশন: যেসব সেকশন দেখাতে চান সেগুলো দৃশ্যমান, ক্রম ঠিক
- [ ] ডেমো পণ্য/কুপন মুছে আসল ক্যাটালগ বসানো (অথবা `00` চালিয়ে ০১–১০, তারপর নিজের ডেটা)
- [ ] Auth → URL Configuration-এ প্রোডাকশন ডোমেইন
- [ ] অর্ডার প্লেস করে দেখুন (ক্যাশ অন ডেলিভারি), ট্র্যাকিং কাজ করছে কি না
- [ ] ম্যানুয়াল পেমেন্ট: TrxID জমা → অ্যাডমিন approve → অর্ডার `paid`
- [ ] রিভিউ লিখে দেখুন (auto-publish বন্ধ থাকলে অ্যাডমিন approve করবে)
- [ ] Google লগইন (চালু করলে) ও পাসওয়ার্ড রিসেট মেইল
- [ ] সেলার আবেদন → অ্যাডমিন অনুমোদন → সেলার প্যানেল
- [ ] প্রিমিয়াম প্ল্যান কেনা → approve → `/live` আনলক
- [ ] মোবাইলে হোম, প্রোডাক্ট, চেকআউট খুলে দেখুন (Lighthouse ≥ 90)
- [ ] `NEXT_PUBLIC_SITE_URL` প্রোডাকশন ডোমেইনে, `robots.txt`/`sitemap.xml` খোলা যাচ্ছে

### ধাপ ১১ — Troubleshooting (হুবহু এরর → সমাধান)

| এরর / লক্ষণ | কারণ | সমাধান |
|---|---|---|
| `relation "public.xxx" already exists` | ফাইল আগে চালানো হয়েছে | উপেক্ষা করুন — সব `create table if not exists` |
| `permission denied for schema public` | প্রজেক্টের owner নন / key ভুল | Supabase-এ owner অ্যাকাউন্টে লগইন; `SUPABASE_SECRET_KEY` ঠিক আছে কি না দেখুন |
| `new row violates row-level security policy` | লগইন ছাড়া write, বা রোল ভুল | অ্যাডমিন হলে `12` চালান; কাস্টমার রুটে `auth.uid()` আছে কি না দেখুন |
| `function public.place_order(...) does not exist` | `07` চালানো হয়নি | `07_functions_and_triggers.sql` চালান, তারপর `13` দিয়ে যাচাই |
| `bucket not found` | `09` চালানো হয়নি / নাম বদলেছে | `09_storage_buckets_and_policies.sql` চালান |
| `redirect_uri_mismatch` (Google) | Google Console-এ URI নেই | `https://<ref>.supabase.co/auth/v1/callback` যোগ করুন |
| `Invalid login credentials` | পাসওয়ার্ড ভুল, বা ইউজার কনফার্ম হয়নি | Users → user → **Confirm email**; পাসওয়ার্ড রিসেট |
| `Email not confirmed` | Confirm email চালু | Auth → Providers → Email → Confirm email বন্ধ, বা মেইল কনফার্ম |
| এনভায়রনমেন্ট বদলেও পুরোনো মান | Vercel পুরোনো বিল্ড চালাচ্ছে | **Deployments → Redeploy** (নতুন বিল্ডেই env ইনলাইন হয়) |
| সাইটে সব সেকশন খালি | টেবিল খালি / DB সংযোগ নেই | `/foisal` → System Check; `13` চালান; `11` (সিড) চালান |
| `column ... does not exist` | কোড ও স্কিমা আলাদা | `npm run db:columns` চালান → যে কলামটি অভিযোগ করছে সেটি ঠিক করুন |
| টাইপ এরর (`Property does not exist`) | `lib/database.types.ts` পুরোনো | `npm run db:types` |
| পেমেন্ট approve করলে কিছুই হয় না | `approve_payment` নেই / RLS | `07` চালান; `/foisal` → পেমেন্ট কিউ দেখুন; কনসোল লগ |

---

## ৩. ডেটাবেস ডিজাইন

### টেবিল (৬০টি, গ্রুপে)

| গ্রুপ | টেবিল |
|---|---|
| **কোর** | `profiles`, `addresses`, `site_settings`, `social_links`, `team_members`, `static_pages`, `audit_log`, `media_assets`, `seo_meta`, `contact_messages`, `newsletter_subscribers`, `login_attempts` |
| **ক্যাটালগ** | `categories`, `farms`, `cameras`, `sellers`, `seller_payouts`, `seller_warnings`, `camera_requests`, `camera_view_logs`, `products`, `product_images`, `coupons`, `delivery_charges`, `combos`, `combo_items`, `subscription_plans`, `subscriptions` |
| **অর্ডার ও পেমেন্ট** | `cart_items`, `orders`, `order_items`, `sub_orders`, `payment_methods`, `payments`, `payment_logs`, `parcels`, `custom_combos` |
| **প্রিমিয়াম** | `plans`, `user_subscriptions`, `access_codes`, `trials`, `stream_tokens`, `premium_devices` |
| **ট্রাস্ট** | `reviews`, `review_photos`, `review_tags`, `complaints`, `complaint_messages`, `notifications`, `push_subscriptions`, `fcm_tokens` |
| **কনটেন্ট** | `wishlist`, `recently_viewed`, `hero_slides`, `homepage_sections`, `banners`, `menus`, `menu_items`, `blog_posts`, `faq_items` |

### ভিউ (১১টি)

`public_sellers` (প্রাইভেট কলাম ছাড়া), `public_cameras`, `v_team_members`,
`v_product_rating_breakdown`, `v_product_supplier`, `v_supplier_quality`,
`v_farm_stats`, `v_payment_queue`, `v_payment_reconciliation`,
`v_premium_revenue`, `v_seller_leaderboard`

অ্যানোনিমাস শুধু `public_sellers` আর `public_cameras` পড়তে পারে — সেলারের NID,
ব্যাংক অ্যাকাউন্ট, কমিশন কখনো পাবলিক হয় না।

### RPC (অ্যাপ যেগুলো ডাকে)

| ফাংশন | কাজ |
|---|---|
| `place_order(p_user, p_customer, p_items, p_payment_method, p_coupon)` | **এক ট্রানজ্যাকশনে** দাম হিসাব, স্টক কাটা, কুপন, ডেলিভারি, অর্ডার+আইটেম+সাব-অর্ডার+পেমেন্ট রো+পার্সেল+নোটিফিকেশন |
| `approve_payment(p_payment, p_actor, p_note)` | পেমেন্ট verified, অর্ডার paid / প্রিমিয়াম সক্রিয় + অ্যাক্সেস কোড, লগ, নোটিফিকেশন (শুধু অ্যাডমিন) |
| `login_help(p_email)` | “কেন লগইন হচ্ছে না” — অ্যাকাউন্ট আছে? Google দিয়ে বানানো? কনফার্ম হয়নি? |
| `is_admin()` / `is_staff()` / `is_seller()` / `has_role(text[])` | RLS-এর ভিত্তি |
| `recalc_product_rating(uuid)` | ট্রিগার থেকে রেটিং অ্যাগ্রিগেট |
| `login_audit`, `log_audit`, `gen_order_no`, `gen_payment_no` | হেল্পার |

বাংলা এরর কোড: `CART_EMPTY`, `CUSTOMER_INCOMPLETE`, `PRODUCT_UNAVAILABLE:name`,
`OUT_OF_STOCK:name`, `COUPON_INVALID`, `COUPON_MIN_ORDER:amount`,
`PAYMENT_METHOD_UNAVAILABLE`, `ADMIN_ONLY`, `PAYMENT_NOT_FOUND`।
অ্যাপ এগুলো বাংলা বাক্যে অনুবাদ করে (`lib/orders.ts`), আসল টেক্সট শুধু সার্ভার লগে যায়।

### সেটিংস

`site_settings` গ্রুপ কী: `store`, `delivery`, `seller`, `reviews`, `payments`,
`premium`, `announcement` — প্রতিটির মান JSONB, `/foisal/settings` থেকে সম্পাদনাযোগ্য।

---

## ৪. রোল, RLS ও স্টোরেজ

- **রোল**: `customer`, `seller`, `premium`, `staff`, `admin` (`profiles.role`, enum)
- **RLS**: প্রতিটি টেবিলে চালু (৬০/৬০)। নিয়ম:
  - পাবলিক পড়ে শুধু প্রকাশিত/সক্রিয় রো (`is_active`, `status = 'published'`)
  - কাস্টমার নিজের অর্ডার/পেমেন্ট/ঠিকানা/রিভিউ/অভিযোগ/উইশলিস্ট
  - সেলার নিজের পণ্য, নিজের সাব-অর্ডার, নিজের পেআউট
  - অ্যাডমিন সব (`is_admin()`), স্টাফ সীমিত (`is_staff()`)
  - `payments.status` ক্লায়েন্ট কখনো লিখতে পারে না (কলাম-লেভেল GRANT)
- **স্টোরেজ**: ১০টি পাবলিক বাকেট (jpeg/png/webp/avif, ২–৮ MB, ম্যাজিক-বাইট যাচাই,
  র‍্যান্ডম ফাইলনাম, `media_assets` রো + অডিট), `payment-proofs` প্রাইভেট
  (শুধু মালিক ও অ্যাডমিন)।

অ্যাডমিন লেখালেখি লগইন করা সেশন + RLS দিয়েই হয়। সার্ভিস কী শুধু সেই রুটে
যেখানে সত্যিই দরকার (চেকআউট, পেমেন্ট verdict, সিস্টেম চেক), কখনো ব্রাউজারে নয়।

---

## ৫. অ্যাডমিন প্যানেল (`/foisal`)

লগইন: `/foisal/login` (একই Supabase Auth; অ্যাডমিন ছাড়া কেউ ঢুকতে পারে না)।

পেজগুলো: ড্যাশবোর্ড · অর্ডার (স্টেটাস বদল, লেবেল) · পেমেন্ট কিউ (approve/reject,
CSV) · পেমেন্ট মাধ্যম · পণ্য · ক্যাটাগরি · কম্বো · খামার · ক্যামেরা · সেলার ·
পেআউট · ক্যামেরা অনুরোধ · প্রিমিয়াম প্ল্যান · অ্যাক্সেস কোড · সাবস্ক্রিপশন ·
রিভিউ মডারেশন · অভিযোগ · গ্রাহক · টিম ও রোল · হোমপেজ সেকশন · হিরো স্লাইড ·
ব্যানার · মেনু · ব্লগ · FAQ · স্ট্যাটিক পেজ · SEO · সোশ্যাল · মিডিয়া · অডিট লগ ·
সেটিংস · **সিস্টেম চেক**।

সব জায়গায়: বাংলা ভ্যালিডেশন মেসেজ, টোস্ট, লোডিং স্কেলিটন, ডাবল-সাবমিট
প্রোটেকশন (বাটন ডিজেবল + `useTransition`), খালি অবস্থার বার্তা, আর প্রতিটি
লেখার পরে `revalidateContent()` — পাবলিক পেজ সাথে সাথে আপডেট হয়। প্রতিটি
পরিবর্তন `audit_log`-এ যায় (কে, কখন, কী বদলাল, পুরোনো→নতুন)।

---

## ৬. মূল ফ্লো (কোডে কোথায়)

| ফ্লো | এন্ট্রি | ডেটাবেস |
|---|---|---|
| সাইনআপ/লগইন | `app/(storefront)/login`, `app/api/auth/*` | Supabase Auth + `handle_new_user()` → `profiles` |
| কার্ট | `lib/cart.tsx` (localStorage) → লগইনে `cart_items` | `cart_items` |
| চেকআউট | `app/api/orders` → `lib/orders.ts` | **`place_order()`** |
| ম্যানুয়াল পেমেন্ট | `app/api/payments/submit` | `payments` (TrxID ইউনিক) |
| পেমেন্ট অনুমোদন | `/foisal/payments` → `lib/manual-payments.ts` | **`approve_payment()`** |
| ট্র্যাকিং | `/track` → `app/api/orders/track` | `orders` + `order_items` (অর্ডার নম্বর + ফোন) |
| রিভিউ | `components/review-form.tsx` → `app/api/reviews` | `reviews` + `review_photos` → রেটিং ট্রিগার |
| প্রিমিয়াম | `/live/plans` → `app/api/premium/*` | `user_subscriptions`, `access_codes`, `trials` |
| লাইভ ক্যামেরা | `/live` → `app/api/stream/token` | `cameras`, `stream_tokens`, `premium_devices` |
| সেলার | `/seller/apply` → `app/api/sellers/apply` | `sellers` (pending → approved) |

---

## ৭. লোকাল সেটআপ

```bash
npm install
cp .env.example .env.local      # NEXT_PUBLIC_SUPABASE_URL, PUBLISHABLE_KEY, SECRET_KEY বসান
npm run dev                     # http://localhost:3000
```

`.env.local` ছাড়াও অ্যাপ চালু হয় — তখন প্রতিটি সেকশন “এখনো কিছু নেই” অবস্থায়
থাকে, কোনো ক্র্যাশ নেই। প্যানেল `/foisal` তখন “ডেটাবেস কনফিগার করা নেই” দেখায়।

### স্ক্রিপ্ট

| কমান্ড | কাজ |
|---|---|
| `npm run dev` | ডেভ সার্ভার (0.0.0.0:3000) |
| `npm run build` / `start` | প্রোডাকশন বিল্ড/রান |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (`next/core-web-vitals`) |
| `npm run db:types` | `supabase/sql` পড়ে `lib/database.types.ts` বানায় (PGlite, Supabase লাগে না) |
| `npm run db:check` | সব SQL ফাইল দুবার চালিয়ে যাচাই (ইডেমপোটেন্সি + `13`-এর FAIL) |
| `npm run db:columns` | কোডের `.from().select()/eq()/order()` কলাম ও স্কিমা মেলায় |
| `npm run security` | সিকিউরিটি স্ক্যান (গার্ডহীন রুট, লিক হওয়া সিক্রেট, CSP) |
| `npm run budget` | রুট-ভিত্তিক JS বাজেট |
| `npm run verify` | উপরের সব (ডিপ্লয়ের আগে এটাই চালান) |

---

## ৮. Vercel ডিপ্লয়

1. GitHub-এ পুশ → Vercel → **Add New → Project** → রিপো সিলেক্ট
2. Framework: **Next.js** (অটো ডিটেক্ট), Build: `npm run build`
3. **Environment Variables** যোগ করুন (ধাপ ৭)
4. **Deploy** → ডোমেইন: `https://bishwasagro.vercel.app`
5. Auth → URL Configuration-এ ডোমেইনটি আছে কি না মিলিয়ে নিন (ধাপ ৪)
6. কাস্টম ডোমেইন যোগ করলে `NEXT_PUBLIC_SITE_URL` বদলে **Redeploy**

> মাইগ্রেশন ডিপ্লয়ের অংশ নয় — SQL সবসময় হাতে, SQL Editor-এ।

---

## ৯. স্কিমা বদলাতে চাইলে (ভবিষ্যতের জন্য)

1. `supabase/sql/`-এ নতুন ফাইল বা বিদ্যমান ফাইলে কলাম যোগ করুন (ইডেমপোটেন্ট রাখুন)
2. `npm run db:check` — সব ফাইল এখনো পরিষ্কার?
3. `npm run db:types` — টাইপ রিজেনারেট
4. `npm run db:columns` — কোডে পুরোনো নাম রয়ে গেলে ধরা পড়বে
5. SQL Editor-এ শুধু বদলানো অংশটি (বা পুরো ফাইল) চালান
6. `13_verify_setup.sql` → ০ FAIL, `/foisal` → System Check

---

## ১০. আরও

- **লাইভ ক্যামেরা (ভিপিএস ছাড়া — প্রস্তাবিত)**: Imou Life / EZVIZ অ্যাপে ক্যামেরা যোগ করে
  `IMOU_APP_ID`/`IMOU_APP_SECRET` (বা `EZVIZ_APP_KEY`/`EZVIZ_APP_SECRET`) ও
  `STREAM_TOKEN_SECRET` দিন, তারপর অ্যাডমিনে ক্যামেরার **স্ট্রিম সোর্স** বেছে নিন।
  দেখুন `docs/live-camera-no-vps.md`।
- **লাইভ ক্যামেরা (ভিপিএস পথ)**: MediaMTX/go2rtc নিজের VPS-এ চালান, `STREAM_PROXY_TARGET`
  দিন। Vercel ক্যামেরা রেকর্ড রাখে, স্ট্রিম প্রক্সি করে (`app/api/stream/*`)।
  AWS Free Tier-এ ৫–৭ দিনের টেস্ট: `docs/live-camera-aws-test.md`।
  টোকেন স্বল্পমেয়াদি (`STREAM_TOKEN_SECRET`), প্রতি ইউজার ডিভাইস-লিমিট
  `premium_devices`-এ থাকে।
- **PWA/Android**: `manifest.ts`, service worker, Capacitor (`npm run cap:sync`)।
  পুশ নোটিফিকেশন VAPID কী ছাড়া চুপচাপ বন্ধ থাকে।
- **ব্লগ/SEO**: `app/sitemap.ts`, `lib/seo.ts`, JSON-LD, `seo_meta` টেবিল (প্রতি পেজে
  টাইটেল/ডেসক্রিপশন ওভাররাইড)।
- **অডিট**: প্রতিটি অ্যাডমিন কাজ `audit_log`-এ; `/foisal/audit`-এ ফিল্টার সহ দেখা যায়।

লাইসেন্স: প্রাইভেট প্রজেক্ট — বিশ্বাস এগ্রো কর্তৃক ব্যবহৃত।

---

## নতুন আপডেট: স্টোরেজ ফিক্স, সেলার অ্যাক্সেস, পেমেন্ট মেথড ও রিয়েলটাইম নোটিফিকেশন

### নতুন SQL ফাইল চালানোর নিয়ম (Supabase SQL Editor)
আগের `01` থেকে `13` চালানো থাকলে শুধু নিচের নতুন ৩টি ফাইল একের পর এক চালান:
1. `supabase/sql/14_storage_fix.sql` — সব ১১টি Storage বাকেট ও RLS পলিসি ঠিক করে ("Bucket not found" সমাধান)।
2. `supabase/sql/15_seller_applications_and_panel_path.sql` — `seller_applications` টেবিল, `panel_path` কলাম, `notifications` Realtime এবং অর্ডার নোটিফিকেশন ট্রিগার যোগ করে।
3. `supabase/sql/16_verify_seller_rls_and_storage.sql` — সব ঠিক আছে কিনা যাচাই করে (সবগুলো `PASS` দেখাবে)।

### সেলার আবেদন ও অ্যাডমিন অনুমোদন
- **সেলার হতে আবেদন:** সাধারণ কাস্টমার লগইন করে অ্যাকাউন্ট পেজ থেকে **"বিক্রেতা হতে আবেদন করুন"** ফর্ম পূরণ করবেন (খামারের নাম, ফোন, ঠিকানা, ছবি, NID ও পেমেন্ট তথ্য)।
- **অ্যাডমিন অনুমোদন / সরাসরি সেলার:** অ্যাডমিন প্যানেলের **সেলার** সেকশন থেকে আবেদন Approve/Reject করতে পারবেন, অথবা **"ইউজার থেকে সেলার যোগ করুন"** দিয়ে যেকোনো সাধারণ ইউজারকে সরাসরি সেলার বানাতে পারবেন।
- **কাস্টম সেলার প্যানেল URL:** অ্যাডমিন প্যানেল থেকে গ্লোবাল ডিফল্ট (`/seller`) অথবা নির্দিষ্ট সেলারের জন্য কাস্টম পাথ (যেমন `/fijir`) সেট করা যায়। সেলার সেই URL-এ গিয়ে লগইন করলেই নিজের প্যানেল দেখতে পাবেন।

### পেমেন্ট মেথড ও লোগো আপলোড ("Bucket not found" সমাধান)
- অ্যাডমিন → **পেমেন্ট মাধ্যম** পেজে গিয়ে **প্রোভাইডার** ড্রপডাউন (bKash, Nagad, Rocket, Upay, Bank Transfer, Cash on Delivery) থেকে বাছাই করলে বাংলা নির্দেশনা অটো-পূরণ হবে।
- লোগো আপলোড করলে `logos/payment-methods/` বাকেটে সেভ হবে। যদি কখনো `"Bucket not found"` দেখায়, তাহলে `14_storage_fix.sql` চালিয়ে অ্যাডমিন → **System Check** পেজে সব বাকেট সবুজ (green) আছে কিনা দেখে নিন।

### রিয়েলটাইম অর্ডার নোটিফিকেশন
- কোনো কাস্টমার অর্ডার করলে সাথে সাথে অ্যাডমিন ও সংশ্লিষ্ট সব সেলারের কাছে বেল আইকনে রিয়েলটাইম নোটিফিকেশন চলে যাবে।

---

## নতুন পেমেন্ট সিস্টেম (SQL ফাইল ১৭ থেকে ২১)
Supabase Dashboard → **SQL Editor**-এ নিচের ৫টি ফাইল একের পর এক চালান:
1. `supabase/sql/17_payments_reset.sql` — শুধু পুরোনো পেমেন্ট টেবিল/পলিসি মুছে ফেলে (অর্ডার, প্রোডাক্ট বা ইউজার মুছে না)।
2. `supabase/sql/18_payments_schema.sql` — নতুন `payment_methods`, `payments`, `payment_logs`, `payment_settings` টেবিল তৈরি করে।
3. `supabase/sql/19_payments_functions.sql` — `submit_payment()`, `review_payment()`, `cancel_unpaid_orders()` RPC ও ট্রিগার তৈরি করে।
4. `supabase/sql/20_payments_rls_storage.sql` — RLS পলিসি, `payment-logos` ও `payment-proofs` বাকেট এবং `payments` Realtime চালু করে।
5. `supabase/sql/21_payments_seed.sql` — bKash, Nagad, Rocket, Upay, Bank, COD ডিফল্ট মেথড যোগ করে (অ্যাডমিন চালু না করা পর্যন্ত নিষ্ক্রিয় থাকবে)।

---

## কুপন, রেফারেল ও ওয়ালেট (SQL ফাইল ২৫)
একটি ফাইলই — Supabase → **SQL Editor**-এ `supabase/sql/25_coupons_referrals_wallet.sql`
পুরোটা পেস্ট করে **Run**। রি-রানেবল (দুবার চালালেও ক্ষতি নেই)।

যা তৈরি/বদলায়:

| কী | বিস্তারিত |
| --- | --- |
| `coupons` কলাম | `audience` (`all`/`assigned`/`influencer`), `funder_user_id`, `funder_note`, `is_referral` |
| নতুন টেবিল | `coupon_redemptions` (কে কখন কোন কুপন ব্যবহার করল), `coupon_audiences` (কারা পারবে), `wallet_transactions` (লেনদেন) |
| `profiles` | `referral_code`, `referred_by`, `referred_at`, `wallet_balance`, `wallet_earned`, `wallet_spent` — প্রতিটি প্রোফাইলে কোড স্বয়ংক্রিয়ভাবে বসে |
| `orders` | `wallet_used` (ওয়ালেট থেকে কত টাকা গেল) |
| ফাংশন | `wallet_apply`, `credit_referral`, `coupon_allows_user`, `coupon_refusal`, `apply_referral`, `gen_referral_code` |
| `place_order` | নতুন আর্গুমেন্ট `p_wallet`; **পুরোনো ৫-আর্গুমেন্ট ভার্সন drop করা হয়** যাতে PostgREST "could not choose best candidate" না দেয় |
| `site_settings.referral` | `{enabled, commission_percent:5, wallet_max_percent:30, credit_on:'delivered', min_order:300, commission_base:'subtotal'}` — অ্যাডমিন → সাইট সেটিংস → "রেফারেল ও ওয়ালেট" |
| `coupons.share_token` | ইনফ্লুয়েন্সার কুপনের পাবলিক শেয়ার টোকেন (`?ref=TOKEN`), স্বয়ংক্রিয়ভাবে তৈরি |

**রেফারেল কীভাবে কাজ করে (রিভিশন ২):** ইনভাইট করা গ্রাহকের **প্রতিটি** ডেলিভারি হওয়া অর্ডার থেকে ইনভাইটার কমিশন পান (অর্ডারপ্রতি একবার)। যে কোনো শেয়ার লিংক — প্রোফাইল লিংক বা **প্রোডাক্ট লিংক** — `?ref=` বহন করে, তাই ওই লিংক দিয়ে কেউ অ্যাকাউন্ট খুললেই সে ইনভাইটার হিসেবে যুক্ত হয়। ইনফ্লুয়েন্সারের কোড খোলা: তিনি যাকেই খুশি দিতে পারেন।

চালানোর পরে অ্যাডমিন → **System Check** দেখুন, তারপর
`/foisal/coupons`, `/foisal/wallet`, `/foisal/settings` ঘুরে নিন।

### সমস্যা সমাধান (Troubleshooting)
- **Bucket not found:** `14_storage_fix.sql` এবং `20_payments_rls_storage.sql` চালান, তারপর অ্যাডমিন → **System Check** পেজ দেখুন।
- **Duplicate TrxID:** একই TrxID দিয়ে দ্বিতীয়বার সাবমিট করলে বাতিল হবে (শুধুমাত্র অ্যাডমিন Reject করলে পুনরায় সাবমিট করা যাবে)।
- **Permission denied / RLS violation:** সাধারণ ইউজার অন্যের পেমেন্ট দেখতে বা অ্যাপ্রুভ করতে পারবে না — এটি নিরাপত্তার জন্য।
