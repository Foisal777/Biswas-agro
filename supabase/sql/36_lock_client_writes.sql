-- ============================================================================
-- 36_lock_client_writes.sql
-- ============================================================================
-- WHAT IT FIXES (সব কটিই লোকাল Postgres-এ আক্রমণ চালিয়ে প্রমাণিত)
--   RLS বলে "কোন সারি", কিন্তু "কোন কলাম" বলে না। 08 সব টেবিলে
--   `authenticated`-কে insert/update/delete দিয়েছিল, তাই পাবলিক key + নিজের
--   লগইন টোকেন দিয়ে সরাসরি REST কল করে:
--     • নিজের wallet_balance যত খুশি করা যেত (এবং সেই টাকায় অর্ডার);
--     • না কিনে "verified purchase" রিভিউ, বা লুকানো রিভিউ আবার প্রকাশ করা যেত;
--     • pending/বাতিল সেলার সরাসরি "approved" পণ্য বসাতে পারত;
--     • premium_devices মুছে ডিভাইস-লিমিট পার হওয়া যেত।
--   এছাড়া লগইন ছাড়াই audit log জাল করা ও পেমেন্ট মাধ্যমের ক্রম বদলানো যেত,
--   আর যেকোনো গ্রাহক logos/slides/team বাকেটে ফাইল আপলোড করতে পারত।
--
-- WHY IT DOES NOT BREAK THE APP
--   এই টেবিলগুলোতে অ্যাপ লেখে শুধু সার্ভার থেকে (service role)। ব্রাউজার
--   সরাসরি লেখে কেবল cart_items আর নিজের ফোল্ডারে avatar — দুটোই অপরিবর্তিত।
--   অনুমোদিত সেলারের পণ্য-অনুমোদন (API দিয়ে) আগের মতোই থাকছে।
--
-- WHEN TO RUN
--   35-এর পরে। Idempotent. ভবিষ্যতে 08 বা 14 আবার চালালে এটিও আবার চালান।
--
-- WHAT YOU SHOULD SEE
--   "Success. No rows returned"
-- ============================================================================

-- 1. টেবিল: ক্লায়েন্ট কেবল পড়তে পারবে (RLS আগের মতোই ঠিক করে কী পড়বে)
revoke insert, update, delete, truncate on
  public.profiles,
  public.products,
  public.product_images,
  public.reviews,
  public.review_photos,
  public.complaints,
  public.complaint_messages,
  public.camera_requests,
  public.seller_applications,
  public.notifications,
  public.premium_devices
from anon, authenticated;

-- 2. ফাংশন: শুধু সার্ভার ডাকবে
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.log_audit(uuid,text,text,text,jsonb,jsonb)',
    'public.move_payment_method(uuid,integer)',
    'public.login_help(text)',
    'public.referrer_for_token(text,uuid)',
    'public.resolve_ref(text,uuid)',
    'public.coupon_refusal(uuid,uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;

-- 3. Storage: শেয়ার করা বাকেটে লিখবে শুধু স্টাফ। গ্রাহকের নিজের ফোল্ডার
--    ("users upload own public images") ও সেলারের ফোল্ডার ("sellers manage own
--    media") আলাদা পলিসিতে আছে, সেগুলো অপরিবর্তিত।
drop policy if exists "owners and admins upload images" on storage.objects;
create policy "owners and admins upload images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('avatars','product-images','category-images','farm-images','logos',
                  'slides','team','review-photos','complaint-photos','blog-images')
    and private.is_staff()
  );

drop policy if exists "owners and admins update images" on storage.objects;
create policy "owners and admins update images" on storage.objects
  for update to authenticated
  using (
    bucket_id in ('avatars','product-images','category-images','farm-images','logos',
                  'slides','team','review-photos','complaint-photos','blog-images')
    and private.is_staff()
  );

-- ----------------------------------------------------------------------------
-- চালানোর পর একবার দেখে নিন: কারও ওয়ালেট আগেই বদলানো হয়েছে কি না। নিচের
-- query আলাদা করে চালান; কোনো সারি এলে সেই অ্যাকাউন্টগুলো যাচাই করুন।
--
--   select p.id, p.email, p.wallet_balance,
--          coalesce(sum(t.amount), 0) as ledger_total
--     from public.profiles p
--     left join public.wallet_transactions t on t.user_id = p.id
--    group by p.id
--   having p.wallet_balance <> coalesce(sum(t.amount), 0);
-- ----------------------------------------------------------------------------
