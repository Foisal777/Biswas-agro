-- ============================================================================
-- WIPE_DATA_ONLY.sql — সব ডেটা মুছি, টেবিল/স্কিমা রেখে দিই
-- Wipe every row, keep the whole schema (tables, views, functions, RLS, buckets)
-- ============================================================================
-- কাজ কী / WHAT IT DOES
--   `public` স্কিমার **প্রতিটি টেবিলের সব ডেটা** মুছে দেয় (TRUNCATE ... RESTART
--   IDENTITY CASCADE), কিন্তু টেবিল, কলাম, ফাংশন, ভিউ, RLS policy, ট্রিগার,
--   enum, storage bucket — কিছুই মোছে না।
--
--   Truncates every table in the `public` schema and resets its id sequence.
--   Tables, columns, functions, views, RLS policies, triggers, enums and the
--   storage buckets all stay exactly as they are.
--
-- কখন চালাবেন / WHEN TO USE IT
--   • পুরো ডেটাবেস ড্রপ করে নতুন করে বানাতে চান না, শুধু "ফ্রেশ শুরু" চান
--   • live প্রজেক্টে ডেটা এলোমেলো হয়ে গেছে, কিন্তু স্কিমা ঠিক আছে
--   • `RESET_AND_FULL_SETUP.sql` চালানোর দরকার নেই — শুধু ভেতরের জিনিসগুলো
--     নতুন করে বসাতে চান
--
--   Use it when the schema is fine and only the data needs to start over.
--   If you want the tables re-created too, run RESET_AND_FULL_SETUP.sql instead.
--
-- যা যা **মুছবে না** / WHAT SURVIVES
--   • `auth.users` — লগইন অ্যাকাউন্ট, পাসওয়ার্ড, e-mail confirmation অক্ষত
--   • storage bucket-এর ফাইল (ছবি) — শুধু ডেটাবেসের রেফারেন্স মুছবে
--   • স্কিমা, ফাংশন, RLS, ট্রিগার, enum
--
-- ⚠️  আগে ব্যাকআপ / BACKUP FIRST
--   Supabase → Database → Backups → Download। এই ফাইল চালালে ফেরত আনা
--   ছাড়া অর্ডার, রিভিউ, পেমেন্ট — সব হারাবেন।
--
-- চালানোর পর / AFTER RUNNING (এই ক্রমে)
--   1. FULL_SETUP_ONE_FILE.sql   → ডেমো ডেটা + সেটিংস আবার বসবে
--   2. MAKE_ADMINS.sql           → profile-এ admin ফিরবে (এটা না করলে
--                                  অ্যাডমিন প্যানেল খুলবে না!)
--   3. 13_verify_setup.sql       → ১৭৮টি চেক, FAIL শূন্য কি না দেখুন
--
-- ফলাফল / WHAT YOU SEE
--   সব শেষে একটা ছোট table: কয়টা টেবিল খালি হলো, কত ডেটা ছিল তার হিসাব।
--   "Success. No rows returned" নয় — ইচ্ছাকৃতভাবে শেষে একটা summary দেখায়।
-- ============================================================================

-- ---------------------------------------------------------------------------
-- ১) কোন টেবিলগুলো খালি করা হবে সেটার হিসাব আগে নিয়ে রাখি (summary-র জন্য)
-- ---------------------------------------------------------------------------
create temp table if not exists _wipe_before (
  table_name text,
  rows_before bigint
) on commit drop;

truncate table _wipe_before;

do $$
declare
  t record;
  n bigint;
begin
  for t in
    select c.relname
      from pg_class c
      join pg_namespace ns on ns.oid = c.relnamespace
     where ns.nspname = 'public'
       and c.relkind = 'r'
     order by c.relname
  loop
    begin
      execute format('select count(*) from public.%I', t.relname) into n;
    exception when others then
      n := null;  -- RLS/permission এ সংখ্যা না মিললে বাদ
    end;
    insert into _wipe_before (table_name, rows_before) values (t.relname, n);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- ২) সব public টেবিল খালি করি / truncate every public table
--    CASCADE — যেসব টেবিল foreign key দিয়ে এর সাথে জড়িত, সেগুলোও একসাথে।
--    __Never__ auth.users: সেটা auth স্কিমায়, এখানে ছোঁয়া হয় না।
-- ---------------------------------------------------------------------------
do $$
declare
  t record;
  n_wiped int := 0;
begin
  for t in
    select c.relname
      from pg_class c
      join pg_namespace ns on ns.oid = c.relnamespace
     where ns.nspname = 'public'
       and c.relkind = 'r'
  loop
    execute format('truncate table public.%I restart identity cascade', t.relname);
    n_wiped := n_wiped + 1;
  end loop;
  raise notice 'Wiped % table(s) in public. auth.users untouched.', n_wiped;
end $$;

-- ---------------------------------------------------------------------------
-- ৩) হিসাব / summary — কী খালি হলো, আগে কত ছিল, এখন কত
-- ---------------------------------------------------------------------------
with after_counts as (
  select c.relname as table_name,
         (xpath('/row/c/text()',
                query_to_xml(format('select count(*) as c from public.%I', c.relname),
                             false, true, '')))[1]::text::bigint as rows_after
    from pg_class c
    join pg_namespace ns on ns.oid = c.relnamespace
   where ns.nspname = 'public'
     and c.relkind = 'r'
)
select w.table_name                as "টেবিল / table",
       w.rows_before               as "আগে ছিল / before",
       a.rows_after                as "এখন / now"
  from _wipe_before w
  join after_counts a using (table_name)
 order by coalesce(w.rows_before, 0) desc, w.table_name;

-- মনে করিয়ে দিই / reminder:
--   এখন অ্যাডমিন প্যানেল খুলবে না — MAKE_ADMINS.sql চালানোর আগে profile-এ
--   কোনো admin নেই।  (The admin panel will not open until MAKE_ADMINS.sql
--   puts your profile back to role = 'admin'.)
