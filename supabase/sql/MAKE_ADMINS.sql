-- ============================================================================
-- MAKE_ADMINS.sql — আলাদা অ্যাডমিন SQL / Standalone multi-admin maker
-- ============================================================================
-- এই ফাইলটা আলাদাভাবে, যেকোনো সময় চালানো যায়। FULL_SETUP_ONE_FILE.sql
-- আবার চালানোর দরকার নেই। একসাথে ২-৩ জন (বা তার বেশি) কে admin বানানো যায়।
--
-- This file runs on its own, anytime, in the Supabase SQL Editor. It makes
-- 2-3 people (or more) admin at the same time. You do NOT need to re-run
-- FULL_SETUP_ONE_FILE.sql.
--
-- ============================================================================
-- ধাপে ধাপে / STEP BY STEP
-- ============================================================================
-- ধাপ ১ / STEP 1 — আগে প্রত্যেক admin-এর account বানান
--   Supabase Dashboard → Authentication → Users → "Add user"
--   → Create new user
--     • e-mail: যাকে admin বানাবেন তার আসল e-mail
--     • password: শক্ত password (16+ characters)
--     • ☑ Auto Confirm User  ← এটা tick দিতেই হবে, নাহলে login হবে না
--   প্রত্যেক admin-এর জন্য এভাবে আলাদা account বানান।
--
-- ধাপ ২ / STEP 2 — নিচে "EDIT HERE" অংশে e-mail গুলো মিলিয়ে নিন
--   এখন সেখানে আপনার ৩টি আসল e-mail বসানো আছে (foysaliqbal09,
--   bishwasagrobd, farukhossain01764)। কারো account না থাকলে ওই লাইনটা
--   মুছে দিন, অথবা রেখে দিলেও ক্ষতি নেই — সেটা NOT FOUND দেখাবে, বাকিরা
--   ঠিকই admin হবে। আরও admin চাইলে একইভাবে নতুন লাইন যোগ করুন
--   (কমা দিতে ভুলবেন না)।
--
-- ধাপ ৩ / STEP 3 — পুরো ফাইলটা copy করে Supabase → SQL Editor-এ paste
--   করে Run চাপুন। একবারই।
--
-- ধাপ ৪ / STEP 4 — ফলাফল দেখুন, তারপর /foisal/login দিয়ে login করুন
--   নিচে একটা table আসবে: email | status | role
--     • ADMIN DONE                      → হয়ে গেছে ✅
--     • NOT FOUND - create user first   → ধাপ ১-এ ওই e-mail-এর account
--                                         বানানো হয়নি; বানিয়ে আবার চালান
--     • SKIPPED placeholder             → example.com-এর নমুনা e-mail,
--                                         বদলে আসল e-mail বসান
--
-- নিরাপদ / SAFE TO RUN AGAIN: হ্যাঁ। যতবার খুশি চালানো যায়, duplicate হবে না।
-- একজন NOT FOUND হলেও বাকিরা admin হয়ে যাবে — পুরো run থামবে না।
--
-- Admin সরাতে চাইলে / TO REMOVE AN ADMIN LATER:
--   /foisal → টিম (Team) থেকে role বদলে দিন। এই ফাইলে কাউকে সরানোর
--   কোনো ব্যবস্থা নেই — এটা শুধু admin বানায়।
-- ============================================================================

-- ফলাফল রাখার জন্য অস্থায়ী table (session শেষে নিজে নিজে মুছে যায়)
create temp table if not exists _make_admins_result (
  email  text,
  status text,
  role   text
);
truncate table _make_admins_result;

-- নিজের profile পড়ার অনুমতি নিশ্চিত করা (login-এর সময় role check এটাই পড়ে)।
-- Policy/grant মুছে গিয়ে থাকলে admin হয়েও প্যানেল খুলত না।
do $$
begin
  execute 'grant select on public.profiles to authenticated';
  execute 'alter table public.profiles enable row level security';
  execute 'drop policy if exists "read own profile" on public.profiles';
  execute 'create policy "read own profile" on public.profiles for select to authenticated using (id = auth.uid())';
exception when others then
  raise notice 'profile read policy check skipped: %', sqlerrm;
end $$;

do $$
declare
  -- ==========================================================================
  -- ✏️ EDIT HERE — এখানে admin-দের e-mail বসান / PUT ADMIN E-MAILS HERE
  -- ==========================================================================
  v_emails text[] := array[
    'foysaliqbal09@gmail.com',        -- admin ১ (আপনি নিজে)
    'bishwasagrobd@gmail.com',        -- admin ২
    'farukhossain01764@gmail.com'     -- admin ৩
    -- আরও admin চাইলে উপরে কমা দিয়ে নতুন লাইন যোগ করুন, যেমন:
    -- , 'admin4@gmail.com'
    -- কাউকে বাদ দিতে চাইলে ওই লাইনটাই মুছে দিন।
  ];
  -- ==========================================================================
  -- এখান থেকে নিচে আর কিছু বদলাতে হবে না / Nothing below needs editing
  -- ==========================================================================
  v_email text;
  v_id uuid;
begin
  foreach v_email in array v_emails loop
    v_email := lower(trim(v_email));

    -- ফাঁকা লাইন বাদ
    if v_email = '' then
      continue;
    end if;

    begin
      -- নমুনা placeholder e-mail হলে skip (ভুল করে রেখে দিলেও ক্ষতি নেই)
      if v_email like '%@example.com' then
        insert into _make_admins_result (email, status, role)
        values (v_email, 'SKIPPED placeholder — আসল e-mail বসান', null);
        continue;
      end if;

      select id into v_id
        from auth.users
       where lower(email) = v_email
       order by created_at
       limit 1;

      if v_id is null then
        insert into _make_admins_result (email, status, role)
        values (v_email, 'NOT FOUND - create user first', null);
        raise notice 'NOT FOUND: % — Authentication → Users → Add user দিয়ে আগে account বানান, তারপর আবার চালান।', v_email;
        continue;
      end if;

      -- 12_make_admin.sql-এর হুবহু একই পদ্ধতি
      insert into public.profiles (id, email, role, is_active)
      values (v_id, v_email, 'admin', true)
      on conflict (id) do update
        set role       = 'admin',
            is_active  = true,
            email      = coalesce(public.profiles.email, excluded.email),
            updated_at = now();

      update auth.users
         set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                                 || jsonb_build_object('role', 'admin'),
             updated_at = now()
       where id = v_id;

      insert into _make_admins_result (email, status, role)
      values (v_email, 'ADMIN DONE', 'admin');
      raise notice 'DONE: % এখন admin। /foisal/login দিয়ে login করুন।', v_email;

    exception when others then
      -- একজনের সমস্যা হলেও বাকিরা থামবে না
      insert into _make_admins_result (email, status, role)
      values (v_email, 'ERROR: ' || sqlerrm, null);
      raise notice 'ERROR: % — %', v_email, sqlerrm;
    end;
  end loop;
end $$;

-- ফলাফল / Result
select email, status, role
from _make_admins_result;
