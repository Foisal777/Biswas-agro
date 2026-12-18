-- ============================================================================
-- 38_bd_districts_and_cms_fixes.sql
-- ৬৪ জেলার ডেলিভারি, হিরো স্লাইডের ছবি এবং সিডের কয়েকটা ভুলের সংশোধন
-- 64 delivery districts, hero-slide images, and three seed-data fixes
-- ============================================================================
-- কাজ কী / WHAT IT DOES
--   ১. `delivery_charges`-এ **৬৪টি জেলা** বসায় (৮টি বিভাগ, ঢাকার ভিতরে/বাইরে
--      আলাদা চার্জ, ফ্রি-ওভার ও আনুমানিক সময়সহ)। সিডে শুধু ১১টি ছিল, তাই
--      অন্য জেলার গ্রাহক চেকআউটে ডেলিভারি চার্জ পেত না।
--   ২. সিডের ভুল: `সাভার` কোনো জেলা নয় (ঢাকা জেলার ভিতরের থানা) — সরিয়ে দেয়।
--   ৩. `hero_slides.image_url` খালি ছিল, তাই হোমপেজের স্লাইডার ছবিহীন দেখাত —
--      এখন তিনটি স্লাইডেই ছবি + alt বসে।
--   ৪. `site_settings`-এ `referral` ডিফল্ট যোগ করে (রেফারেল বোনাস/ডিসকাউন্ট)।
--
-- কখন চালাবেন / WHEN TO RUN
--   `01`–`37`-এর পরে, যেকোনো সময়। **বারবার চালানো নিরাপদ** (idempotent):
--   জেলা থাকলে আপডেট হয়, না থাকলে যোগ হয়; ছবি শুধু খালি থাকলে বসে।
--
-- ফলাফল / WHAT YOU SHOULD SEE
--   শেষে একটা summary: কত জেলা, কত বিভাগ, কত স্লাইডে ছবি আছে।
-- ============================================================================

-- ---------------------------------------------------------------------------
-- ১) সিডের ভুল জেলা সরানো / drop the non-district row
-- ---------------------------------------------------------------------------
delete from public.delivery_charges where district = 'সাভার';

-- ---------------------------------------------------------------------------
-- ২) ৬৪ জেলা / all 64 districts
--    inside_dhaka  → ঢাকা ও আশপাশের ৬ জেলা (আজ/১ দিনে)
--    outside_dhaka → বাকি সব (২–৪ দিন)
-- ---------------------------------------------------------------------------
insert into public.delivery_charges (district, district_en, division, scope, charge, free_over, eta_days, sort_order) values
  ('ঢাকা','Dhaka','ঢাকা','inside_dhaka',60,1200,'আজকের মধ্যে',1),
  ('গাজীপুর','Gazipur','ঢাকা','inside_dhaka',80,1500,'১ দিন',2),
  ('নারায়ণগঞ্জ','Narayanganj','ঢাকা','inside_dhaka',80,1500,'১ দিন',3),
  ('মানিকগঞ্জ','Manikganj','ঢাকা','inside_dhaka',100,1800,'১ দিন',4),
  ('মুন্সিগঞ্জ','Munshiganj','ঢাকা','inside_dhaka',100,1800,'১ দিন',5),
  ('নরসিংদী','Narsingdi','ঢাকা','inside_dhaka',110,1800,'১–২ দিন',6),
  ('টাঙ্গাইল','Tangail','ঢাকা','outside_dhaka',130,2000,'২ দিন',7),
  ('কিশোরগঞ্জ','Kishoreganj','ঢাকা','outside_dhaka',130,2000,'২ দিন',8),
  ('ফরিদপুর','Faridpur','ঢাকা','outside_dhaka',140,2200,'২–৩ দিন',9),
  ('গোপালগঞ্জ','Gopalganj','ঢাকা','outside_dhaka',140,2200,'২–৩ দিন',10),
  ('মাদারীপুর','Madaripur','ঢাকা','outside_dhaka',140,2200,'২–৩ দিন',11),
  ('রাজবাড়ী','Rajbari','ঢাকা','outside_dhaka',140,2200,'২–৩ দিন',12),
  ('শরীয়তপুর','Shariatpur','ঢাকা','outside_dhaka',140,2200,'২–৩ দিন',13),
  ('চট্টগ্রাম','Chattogram','চট্টগ্রাম','outside_dhaka',150,2500,'২ দিন',14),
  ('কক্সবাজার','Cox''s Bazar','চট্টগ্রাম','outside_dhaka',180,3000,'৩ দিন',15),
  ('কুমিল্লা','Cumilla','চট্টগ্রাম','outside_dhaka',150,2500,'২ দিন',16),
  ('ব্রাহ্মণবাড়িয়া','Brahmanbaria','চট্টগ্রাম','outside_dhaka',150,2500,'২–৩ দিন',17),
  ('চাঁদপুর','Chandpur','চট্টগ্রাম','outside_dhaka',150,2500,'২–৩ দিন',18),
  ('ফেনী','Feni','চট্টগ্রাম','outside_dhaka',160,2500,'২–৩ দিন',19),
  ('লক্ষ্মীপুর','Lakshmipur','চট্টগ্রাম','outside_dhaka',160,2500,'২–৩ দিন',20),
  ('নোয়াখালী','Noakhali','চট্টগ্রাম','outside_dhaka',160,2500,'২–৩ দিন',21),
  ('খাগড়াছড়ি','Khagrachhari','চট্টগ্রাম','outside_dhaka',180,3000,'৩–৪ দিন',22),
  ('রাঙ্গামাটি','Rangamati','চট্টগ্রাম','outside_dhaka',180,3000,'৩–৪ দিন',23),
  ('বান্দরবান','Bandarban','চট্টগ্রাম','outside_dhaka',190,3000,'৩–৪ দিন',24),
  ('রাজশাহী','Rajshahi','রাজশাহী','outside_dhaka',150,2500,'২–৩ দিন',25),
  ('বগুড়া','Bogura','রাজশাহী','outside_dhaka',150,2500,'২–৩ দিন',26),
  ('জয়পুরহাট','Joypurhat','রাজশাহী','outside_dhaka',160,2500,'২–৩ দিন',27),
  ('নওগাঁ','Naogaon','রাজশাহী','outside_dhaka',160,2500,'২–৩ দিন',28),
  ('নাটোর','Natore','রাজশাহী','outside_dhaka',155,2500,'২–৩ দিন',29),
  ('চাঁপাইনবাবগঞ্জ','Chapainawabganj','রাজশাহী','outside_dhaka',165,2500,'৩ দিন',30),
  ('পাবনা','Pabna','রাজশাহী','outside_dhaka',150,2500,'২–৩ দিন',31),
  ('সিরাজগঞ্জ','Sirajganj','রাজশাহী','outside_dhaka',150,2500,'২–৩ দিন',32),
  ('খুলনা','Khulna','খুলনা','outside_dhaka',150,2500,'২–৩ দিন',33),
  ('বাগেরহাট','Bagerhat','খুলনা','outside_dhaka',160,2500,'২–৩ দিন',34),
  ('চুয়াডাঙ্গা','Chuadanga','খুলনা','outside_dhaka',160,2500,'২–৩ দিন',35),
  ('যশোর','Jashore','খুলনা','outside_dhaka',150,2500,'২–৩ দিন',36),
  ('ঝিনাইদহ','Jhenaidah','খুলনা','outside_dhaka',160,2500,'২–৩ দিন',37),
  ('কুষ্টিয়া','Kushtia','খুলনা','outside_dhaka',155,2500,'২–৩ দিন',38),
  ('মাগুরা','Magura','খুলনা','outside_dhaka',160,2500,'২–৩ দিন',39),
  ('মেহেরপুর','Meherpur','খুলনা','outside_dhaka',170,2500,'৩ দিন',40),
  ('নড়াইল','Narail','খুলনা','outside_dhaka',160,2500,'২–৩ দিন',41),
  ('সাতক্ষীরা','Satkhira','খুলনা','outside_dhaka',165,2500,'৩ দিন',42),
  ('বরিশাল','Barishal','বরিশাল','outside_dhaka',160,2500,'৩ দিন',43),
  ('বরগুনা','Barguna','বরিশাল','outside_dhaka',170,2500,'৩ দিন',44),
  ('ভোলা','Bhola','বরিশাল','outside_dhaka',175,2500,'৩ দিন',45),
  ('ঝালকাঠি','Jhalokati','বরিশাল','outside_dhaka',165,2500,'৩ দিন',46),
  ('পটুয়াখালী','Patuakhali','বরিশাল','outside_dhaka',170,2500,'৩ দিন',47),
  ('পিরোজপুর','Pirojpur','বরিশাল','outside_dhaka',165,2500,'৩ দিন',48),
  ('সিলেট','Sylhet','সিলেট','outside_dhaka',160,2500,'২–৩ দিন',49),
  ('হবিগঞ্জ','Habiganj','সিলেট','outside_dhaka',165,2500,'৩ দিন',50),
  ('মৌলভীবাজার','Moulvibazar','সিলেট','outside_dhaka',165,2500,'৩ দিন',51),
  ('সুনামগঞ্জ','Sunamganj','সিলেট','outside_dhaka',175,3000,'৩–৪ দিন',52),
  ('রংপুর','Rangpur','রংপুর','outside_dhaka',170,3000,'৩ দিন',53),
  ('দিনাজপুর','Dinajpur','রংপুর','outside_dhaka',170,3000,'৩ দিন',54),
  ('গাইবান্ধা','Gaibandha','রংপুর','outside_dhaka',170,3000,'৩ দিন',55),
  ('কুড়িগ্রাম','Kurigram','রংপুর','outside_dhaka',180,3000,'৩–৪ দিন',56),
  ('লালমনিরহাট','Lalmonirhat','রংপুর','outside_dhaka',175,3000,'৩ দিন',57),
  ('নীলফামারী','Nilphamari','রংপুর','outside_dhaka',175,3000,'৩ দিন',58),
  ('পঞ্চগড়','Panchagarh','রংপুর','outside_dhaka',190,3000,'৪ দিন',59),
  ('ঠাকুরগাঁও','Thakurgaon','রংপুর','outside_dhaka',180,3000,'৩–৪ দিন',60),
  ('ময়মনসিংহ','Mymensingh','ময়মনসিংহ','outside_dhaka',140,2500,'২ দিন',61),
  ('জামালপুর','Jamalpur','ময়মনসিংহ','outside_dhaka',150,2500,'২–৩ দিন',62),
  ('নেত্রকোণা','Netrokona','ময়মনসিংহ','outside_dhaka',155,2500,'২–৩ দিন',63),
  ('শেরপুর','Sherpur','ময়মনসিংহ','outside_dhaka',155,2500,'২–৩ দিন',64)
on conflict (district) do update set
  district_en = excluded.district_en,
  division    = excluded.division,
  scope       = excluded.scope,
  charge      = excluded.charge,
  free_over   = excluded.free_over,
  eta_days    = excluded.eta_days,
  sort_order  = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- ৩) হিরো স্লাইডের ছবি / hero slide images (শুধু খালি থাকলে বসে)
--    রিপোতে লোকাল ছবি থাকে না — তাই lib/remote-images.ts-এর Unsplash URL.
-- ---------------------------------------------------------------------------
update public.hero_slides
   set image_url = 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=1600&q=80&auto=format&fit=crop',
       image_mobile_url = 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=900&q=80&auto=format&fit=crop',
       alt_bn = coalesce(nullif(alt_bn, ''), 'খামারে তাজা শাকসবজি'),
       updated_at = now()
 where sort_order = 10 and coalesce(image_url, '') = '';

update public.hero_slides
   set image_url = 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=1600&q=80&auto=format&fit=crop',
       image_mobile_url = 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=900&q=80&auto=format&fit=crop',
       alt_bn = coalesce(nullif(alt_bn, ''), 'কৃষকের বাজার — লাইভ ক্যামেরা'),
       updated_at = now()
 where sort_order = 20 and coalesce(image_url, '') = '';

update public.hero_slides
   set image_url = 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=1600&q=80&auto=format&fit=crop',
       image_mobile_url = 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=900&q=80&auto=format&fit=crop',
       alt_bn = coalesce(nullif(alt_bn, ''), 'সবজির বক্স — সাপ্তাহিক প্যাকেজ'),
       updated_at = now()
 where sort_order = 30 and coalesce(image_url, '') = '';

-- ---------------------------------------------------------------------------
-- ৪) রেফারেল সেটিংসের ডিফল্ট / referral defaults (থাকলে ছোঁয় না)
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value) values
  ('referral', '{"enabled":true,"referrer_bonus":50,"referee_discount":50,"min_order":500}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- ৫) summary
-- ---------------------------------------------------------------------------
select json_build_object(
  'districts',        (select count(*) from public.delivery_charges),
  'divisions',        (select count(distinct division) from public.delivery_charges),
  'inside_dhaka',     (select count(*) from public.delivery_charges where scope = 'inside_dhaka'),
  'hero_with_image',  (select count(*) from public.hero_slides where coalesce(image_url, '') <> ''),
  'settings_keys',    (select count(*) from public.site_settings)
) as summary;
