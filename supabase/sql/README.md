# Supabase SQL — কোন ফাইল কখন চালাবেন

এই ফোল্ডারে **সব SQL এক জায়গায়** আছে। বেশিরভাগ মানুষের লাগবে মাত্র **২টি ফাইল**:

| # | ফাইল | কাজ | ডেটা মোছে? |
|---|---|---|---|
| ১ | **`RESET_AND_FULL_SETUP.sql`** | সব মুছে **নতুন করে** পুরো ডেটাবেস বানায় (reset + 35টি ফাইল একসাথে) | ✅ **হ্যাঁ — সব ডেটা মুছে যাবে** |
| ১ (বিকল্প) | **`FULL_SETUP_ONE_FILE.sql`** | পুরো ডেটাবেস বানায়/আপডেট করে, ডেটা **রাখে** | ❌ না |
| ২ | **`MAKE_ADMINS.sql`** | নিজেকে (ও ২–৩ জনকে) **admin** বানায় — শুধু এটাই আলাদা | ❌ না |
| ৩ (চেক) | `13_verify_setup.sql` | ১৭৮টি চেক — সব `PASS` কি না দেখায় | ❌ না |
| ১ (শুধু ডেটা) | **`WIPE_DATA_ONLY.sql`** | **শুধু ডেটা** মোছে — টেবিল, ফাংশন, RLS, bucket অক্ষত; `auth.users`-এ হাত দেয় না | ✅ **হ্যাঁ — সব ডেটা (লগইন অ্যাকাউন্ট থাকবে)** |

> `ALL_IN_ONE.sql` = `FULL_SETUP_ONE_FILE.sql`-এর হুবহু কপি (পুরোনো নাম, পুরোনো লিংকের জন্য)।
> আগে এতে ভুল করে শুধু `01–10` ছিল — এখন সম্পূর্ণ `01–37`।

## নতুন প্রজেক্ট / সব নতুন করে শুরু

```
1. (ডেটা থাকলে) Supabase → Database → Backups → Download   ← ব্যাকআপ
2. RESET_AND_FULL_SETUP.sql      → পুরোটা paste → Run
3. MAKE_ADMINS.sql               → ভেতরে আপনার e-mail বসিয়ে Run
4. 13_verify_setup.sql           → সব PASS কি না দেখুন
5. সাইটে /foisal/login
```

## চলতি প্রজেক্ট, ডেটা রাখতে চান

```
1. FULL_SETUP_ONE_FILE.sql   → Run  (idempotent, duplicate হয় না)
2. MAKE_ADMINS.sql           → নতুন অ্যাডমিন লাগলে
3. 13_verify_setup.sql       → যাচাই
```

## স্কিমা ঠিক আছে, শুধু ডেটা ফ্রেশ চাই

`RESET_AND_FULL_SETUP.sql` টেবিলসহ সব নতুন করে বানায়। টেবিল/ফাংশন/RLS ঠিক থাকলে
আর শুধু ভেতরের ডেটা মুছতে চাইলে `WIPE_DATA_ONLY.sql` চালান:

```
1. WIPE_DATA_ONLY.sql        → সব টেবিল খালি (auth.users অক্ষত)
2. FULL_SETUP_ONE_FILE.sql   → ডেমো ডেটা + সেটিংস আবার বসে
3. MAKE_ADMINS.sql           → profile-এ admin ফিরে আসে (নইলে প্যানেল খুলবে না)
4. 13_verify_setup.sql       → ১৭৮ চেক
```

> `MAKE_ADMINS.sql`-এ এখন আপনার ৩টি আসল e-mail বসানো আছে
> (`foysaliqbal09@gmail.com`, `bishwasagrobd@gmail.com`, `farukhossain01764@gmail.com`) —
> reset/wipe-এর পর এডিট না করেই চালাতে পারবেন।

## admin আলাদা রাখা হলো কেন

`MAKE_ADMINS.sql` কখনোই বান্ডলে ঢোকানো হয় না — কারণ এতে **আপনার e-mail** বসাতে হয়, আর
এটা যেকোনো সময়, যতবার খুশি, আলাদাভাবে চালানো যায় (পুরো সেটআপ আবার লাগে না)।

## নাম্বার করা ফাইলগুলো (০১–৩৭)

এগুলোই **source of truth**; উপরের বান্ডলগুলো এখান থেকেই তৈরি হয়
(`npm run sql:bundles`)। হাতে এডিট করলে পরে `npm run sql:bundles` চালিয়ে বান্ডল আবার
বানাতে হবে — `npm run db:bundles` (এবং `npm run verify`) নিজেই ধরে ফেলবে বান্ডল পুরোনো
কি না, আর একটা ফাঁকা ডেটাবেসে বান্ডল চালিয়ে ১৭৮টি চেক পাস করায়।
