/**
 * Comprehensive Bangla → English translation dictionary & dynamic rules.
 *
 * Lazy-loaded exclusively inside `<EnglishBridge />` when the user switches
 * the site to English (`locale === "en"`). Bangla visitors never download this
 * module, keeping First Load JS and TBT untouched.
 */

const BN_DIGIT_MAP: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

export function toEnDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BN_DIGIT_MAP[ch] ?? ch);
}

/** Exact whole-string translations (O(1) lookup, highest precision). */
export const EXACT_BN_EN: Record<string, string> = {
  // ── Security audit fixes (2026-12-31) ─────────────────────────────────
  "নিরাপত্তার কারণে অন্য সাইট থেকে পাঠানো লগইন গ্রহণ করা হয়নি। এখানে আবার লগইন করুন।": "For security, a login sent from another site was not accepted. Please sign in here again.",
  "পাসওয়ার্ড বদলানো যায়নি। আবার চেষ্টা করুন।": "Could not change the password. Please try again.",
  "নিরাপত্তার জন্য পাসওয়ার্ড রিসেট করা হয়েছে": "Your password was reset for security",
  "পেমেন্ট যাচাই না হওয়া পর্যন্ত সাবস্ক্রিপশন চালু করা যাবে না": "The subscription cannot be activated until the payment is verified",
  "এই অবস্থায় সাবস্ক্রিপশনটিতে এই পরিবর্তন করা যাবে না": "This change is not allowed for the subscription in its current state",
  "সাবস্ক্রিপশনের অবস্থা এইমাত্র বদলেছে — পেজ রিফ্রেশ করে আবার চেষ্টা করুন": "The subscription status just changed. Refresh the page and try again",
  "এই মোবাইল নম্বর দিয়ে কুপনটি ইতিমধ্যে ব্যবহার করা হয়েছে — প্রতিটি গ্রাহক একবারই ব্যবহার করতে পারেন।": "This coupon was already used with this mobile number. Each customer can use it once.",
  "রেফারেল কোড শুধু নতুন অ্যাকাউন্টে, প্রথম ডেলিভারি হওয়া অর্ডারের আগে ব্যবহার করা যায়।": "A referral code can only be used on a new account, before its first delivered order.",
  "যিনি আপনার কোড ব্যবহার করেছেন, তাঁর কোড আপনি ব্যবহার করতে পারবেন না।": "You cannot use the code of someone who used your code.",
  "আপনি ইতিমধ্যে একটি মতামত দিয়েছেন — প্রতিটি অ্যাকাউন্ট থেকে একবারই মতামত দেওয়া যায়।": "You have already left a review. Each account can leave one.",
  "শুধু এই সাইটে আপলোড করা ছবি যোগ করা যাবে — ছবিটি আবার আপলোড করুন": "Only photos uploaded to this site can be added. Please upload the photo again",
  "পেমেন্টের তথ্য দেখতে ফোন নম্বর দিন": "Enter your phone number to see the payment details",
  "যাচাই করুন": "Verify",
  "অনেকবার চেষ্টা হয়েছে — কিছুক্ষণ পর আবার চেষ্টা করুন।": "Too many attempts. Please try again in a while.",
  "ফোন নম্বরটি এই অর্ডারের সাথে মেলেনি।": "The phone number does not match this order.",
  "আপনার প্ল্যানের মেয়াদ শেষ হয়েছে — লাইভ দেখতে রিনিউ করুন।": "Your plan has expired. Renew to watch live.",
  "আপনার ফ্রি ট্রায়াল শেষ হয়েছে। চালিয়ে যেতে প্রিমিয়াম প্ল্যান নিন।": "Your free trial has ended. Get a premium plan to continue.",
  "ক্যামেরাটি এখন বন্ধ আছে": "This camera is switched off right now",
  "মেয়াদ শেষ হয়েছে, তাই লাইভ ক্যামেরা এখন বন্ধ। রিনিউ করলে সাথে সাথে আবার চালু হবে।": "Your plan has expired, so live cameras are off. Renew to turn them back on instantly.",
  "এখনই রিনিউ করুন": "Renew now",
  "ট্রায়ালেও সব চ্যানেল আর সব খামারের ক্যামেরা দেখা যায়": "The trial includes every channel and every farm camera",
  "প্রতিটি অ্যাকাউন্টে একবার ফ্রি ট্রায়াল": "One free trial per account",
  "কোনো কার্ড লাগবে না। লগইন করে বাটনে চাপ দিলেই সব চ্যানেল আর সব খামারের লাইভ ক্যামেরা ১০ মিনিটের জন্য খুলে যাবে।": "No card needed. Sign in and tap the button to unlock every channel and every farm's live camera for 10 minutes.",
  "ছবির লিংক সঠিক নয় — ছবিটি আবার আপলোড করুন": "The image link is not valid. Please upload the image again",
  "কভার ছবির লিংক সঠিক নয় — ছবিটি আবার আপলোড করুন": "The cover image link is not valid. Please upload the image again",
  "আপনার সেলার অ্যাকাউন্ট এখনো অনুমোদিত নয় — স্টোরের ছবি বদলানো যাবে না": "Your seller account is not approved yet, so the store images cannot be changed",
  "ছবির ঠিকানা সঠিক নয় — ছবিটি আবার আপলোড করুন": "The image address is not valid. Please upload the image again",
  // ── Brand & Store Info ──────────────────────────────────────────────────
  "বিশ্বাস এগ্রো": "Bishwas Agro",
  "বিশ্বাস এগ্রো | খামার থেকে সরাসরি তাজা পণ্য": "Bishwas Agro | Fresh Produce Straight from the Farm",
  "বিশ্বাস এগ্রোর খামার": "Bishwas Agro Farm",
  "বিশ্বাস এগ্রোর খামার — ভোরে সবজি তোলা হচ্ছে": "Bishwas Agro farm — morning harvest",
  "— বিশ্বাস এগ্রো প্রতিষ্ঠাতা": "— Founder, Bishwas Agro",
  "বিশুদ্ধতার আস্থায়, খামার থেকে আপনার ঘরে": "Trust in purity — from our farms to your home",
  "খামার থেকে আপনার ঘরে": "Farm to family",
  "খামার থেকে সরাসরি আপনার পরিবারের খাবার টেবিলে": "Straight from the farm to your family table",
  "সারা বাংলাদেশে ডেলিভারি · ঢাকায় ২৪ ঘণ্টায় পৌঁছে যাবে": "Nationwide delivery · 24-hour delivery inside Dhaka",
  "৳২০০০+ অর্ডারে ডেলিভারি ফ্রি": "Free delivery on orders over ৳2000",
  "সকাল ১০টার আগে অর্ডার করলে আজই ডেলিভারি — ঢাকার ভেতরে ফ্রি ডেলিভারি ১২০০৳+ অর্ডারে":
    "Order before 10 AM for same-day delivery — free delivery on orders over ৳2000",
  "সকাল ১০টার আগে অর্ডার করলে আজই ডেলিভারি — ঢাকার ভেতরে ফ্রি ডেলিভারি ২০০০৳+ অর্ডারে":
    "Order before 10 AM for same-day delivery — free delivery on orders over ৳2000",
  "মিরপুর(পল্লবী),ঢাকা ,বাংলাদেশ": "Mirpur (Pallabi), Dhaka, Bangladesh",
  "২৪ ঘন্টা": "24 Hours",
  "২৪ ঘণ্টা": "24 Hours",

  // ── Categories (live DB) ────────────────────────────────────────────────
  "তাজা শাকসবজি": "Fresh Vegetables",
  "ফলমূল": "Fruits",
  "দেশি ডিম": "Eggs",
  "মাংস ও পোল্ট্রি": "Meat & Poultry",
  "মাছ": "Fish",
  "দুধ ও দুগ্ধজাত পণ্য": "Milk & Dairy",
  "চাল, ডাল, তেল ও মসলা": "Rice, Lentils, Oil & Spices",
  "মধু ও অর্গানিক পণ্য": "Honey & Organic",
  "কৃষি উপকরণ": "Agri Inputs",

  // ── Products (live DB) ──────────────────────────────────────────────────
  "অর্গানিক খেজুর গুড়": "Organic Date Jaggery",
  "আনারস": "Pineapple",
  "আলু": "Potato",
  "ইলিশ মাছ": "Hilsa Fish",
  "করলা": "Bitter Gourd",
  "কাঁচা মরিচ": "Green Chilli",
  "কৈ মাছ": "Climbing Perch",
  "কোলি মুরগির ডিম": "Quail Eggs",
  "খাঁটি গরুর দুধ": "Pure Cow Milk",
  "খাসির মাংস": "Mutton (Goat)",
  "গরুর মাংস (বোনলেস)": "Beef Boneless",
  "ঘন ছানা": "Fresh Chhana",
  "চিনিগুঁড়া চাল": "Chinigura Rice",
  "জৈব কম্পোস্ট সার": "Organic Compost",
  "টমেটো": "Tomato",
  "টমেটো বীজ প্যাকেট": "Tomato Seed Packet",
  "ঢেঁড়স": "Okra",
  "তেলাপিয়া": "Tilapia",
  "দেশি ঘি": "Desi Ghee",
  "দেশি মুরগি (কাটা)": "Country Chicken (cut)",
  "দেশি মুরগির ডিম": "Free-range Country Eggs",
  "পটল": "Pointed Gourd",
  "পালং শাক": "Spinach Bundle",
  "পেঁপে": "Papaya",
  "পেয়ারা": "Guava",
  "ফার্মের ডিম": "Farm Eggs",
  "ফুলকপি": "Cauliflower",
  "বাগদা চিংড়ি": "Tiger Prawn",
  "বেগুন": "Brinjal (Eggplant)",
  "ব্রয়লার মুরগি (কাটা)": "Broiler Chicken (cut)",
  "মরিচ গুঁড়া": "Chilli Powder",
  "মসুর ডাল": "Red Lentil",
  "মিনিকেট চাল": "Miniket Rice",
  "মিষ্টি কুমড়া": "Sweet Pumpkin",
  "মিষ্টি দই": "Sweet Yogurt",
  "মুরগির বুকের মাংস": "Chicken Breast",
  "মূলা": "Radish",
  "রুই মাছ": "Rohu Fish",
  "লাল শাক": "Red Amaranth",
  "লিচু": "Litchi",
  "লিচু ফুলের মধু": "Litchi Blossom Honey",
  "সবরি দেশি কলা": "Sabri Banana",
  "সরিষার তেল": "Mustard Oil",
  "সুন্দরবনের মধু": "Sundarban Honey",
  "হলুদ গুঁড়া": "Turmeric Powder",
  "হাঁসের ডিম": "Duck Eggs",
  "হিমসাগর আম": "Himsagar Mango",
  "মিশ্র সবজি": "Mixed Vegetables",
  "শাক (৩ ধরনের)": "Leafy Greens (3 types)",
  "দেশি পেঁয়াজ": "Local Onion",
  "মসলা সবজি": "Spice Vegetables",

  // ── Units ───────────────────────────────────────────────────────────────
  "১ লিটার": "1 L",
  "১০০ গ্রাম": "100 g",
  "১০০ পিস": "100 pcs",
  "২ কেজি": "2 kg",
  "২৫০ গ্রাম": "250 g",
  "৩০০ গ্রাম": "300 g",
  "৪০০ গ্রাম": "400 g",
  "৫০ গ্রাম": "50 g",
  "৫০০ গ্রাম": "500 g",
  "১.৫ কেজি": "1.5 kg",
  "১ কেজি": "1 kg",
  "১ আঁটি": "1 bunch",
  "৩ আঁটি": "3 bunches",
  "১ ডজন": "1 dozen",
  "১টি": "1 pc",
  "৩০ পিস": "30 pcs",
  "৫ কেজি": "5 kg",
  "আঁটি": "bunch",
  "কেজি": "kg",
  "ডজন": "dozen",
  "পিস": "pc",
  "প্যাকেট": "pack",
  "লিটার": "L",
  "গ্রাম": "g",

  // ── Badges ──────────────────────────────────────────────────────────────
  "অর্গানিক": "Organic",
  "কোল্ড প্রেস": "Cold Pressed",
  "খাঁটি": "Pure",
  "ছাদবাগান": "Rooftop Garden",
  "ঝাল": "Spicy",
  "তাজা": "Fresh",
  "নতুন": "New",
  "পদ্মার": "Padma River",
  "পোলাও": "Polao",
  "প্রিমিয়াম": "Premium",
  "বেস্ট সেলার": "Best Seller",
  "মৌসুমি": "Seasonal",
  "রপ্তানি কোয়ালিটি": "Export Quality",
  "শীতে সীমিত": "Winter Limited",
  "শেষ হচ্ছে": "Selling Fast",
  "সকালে তোলা": "Morning Harvest",
  "সকালের দুধ": "Morning Milk",
  "সীমিত": "Limited",
  "হালাল": "Halal",
  "টাটকা": "Fresh",

  // ── Farm Sources & Locations ────────────────────────────────────────────
  "কিশোরগঞ্জ সদর": "Kishoreganj Sadar",
  "খুলনা সদর": "Khulna Sadar",
  "গাজীপুর সদর": "Gazipur Sadar",
  "চাঁদপুর সদর": "Chandpur Sadar",
  "জামালপুর সদর": "Jamalpur Sadar",
  "ঝিনাইদহ সদর": "Jhenaidah Sadar",
  "টাঙ্গাইল সদর": "Tangail Sadar",
  "দিনাজপুর সদর": "Dinajpur Sadar",
  "নওগাঁ সদর": "Naogaon Sadar",
  "নরসিংদী সদর": "Narsingdi Sadar",
  "পাবনা সদর": "Pabna Sadar",
  "বগুড়া সদর": "Bogura Sadar",
  "বরিশাল সদর": "Barishal Sadar",
  "বান্দরবান সদর": "Bandarban Sadar",
  "ভোলা সদর": "Bhola Sadar",
  "মধুপুর, টাঙ্গাইল": "Madhupur, Tangail",
  "ময়মনসিংহ সদর": "Mymensingh Sadar",
  "মুন্সিগঞ্জ সদর": "Munshiganj Sadar",
  "মোংলা, বাগেরহাট": "Mongla, Bagerhat",
  "যশোর সদর": "Jashore Sadar",
  "রাজবাড়ী সদর": "Rajbari Sadar",
  "রাজশাহী সদর": "Rajshahi Sadar",
  "শ্রীপুর, গাজীপুর": "Sreepur, Gazipur",
  "সাতক্ষীরা সদর": "Satkhira Sadar",
  "সাভার, ঢাকা": "Savar, Dhaka",
  "সিরাজগঞ্জ সদর": "Sirajganj Sadar",
  "গাজীপুর পোল্ট্রি": "Gazipur Poultry",
  "টাঙ্গাইল ডেইরি": "Tangail Dairy",
  "যশোর ফ্রেশ": "Jashore Fresh",
  "রাজশাহী আমবাগান": "Rajshahi Mango Orchard",
  "সাভার গ্রিনস": "Savar Greens",

  // ── Hero Slides (live DB) ───────────────────────────────────────────────
  "খামার থেকে সোজা আপনার রান্নাঘরে": "Straight from the farm to your kitchen",
  "পরিবারের জন্য মাসিক প্যাকেজ": "Monthly Packages for Families",
  "লাইভ দেখুন, তারপর কিনুন": "Watch Live, Then Buy",
  "আজ তোলা সবজি, আজই ডেলিভারি। কোনো গুদাম নেই, কোনো কেমিক্যাল নেই।":
    "Harvested today, delivered today. No warehouses, no chemicals.",
  "প্রতিটি খামারের ক্যামেরা লাইভ — পণ্য আসে কোথা থেকে, নিজেই দেখুন।":
    "Every farm camera is live — see for yourself where your food comes from.",
  "মাসে একবার পেমেন্ট, সপ্তাহে তাজা সবজি — যেকোনো সময় পজ করুন।":
    "Pay once a month, get fresh veggies every week — pause anytime.",
  "এখনই অর্ডার করুন": "Order Now",
  "প্যাকেজ দেখুন": "View Packages",
  "লাইভ খামার": "Live Farms",
  "কম্বো বক্স": "Combo Boxes",
  "ক্যাটাগরি দেখুন": "Browse Categories",
  "প্রিমিয়াম প্ল্যান": "Premium Plans",

  // ── Combos & Subscriptions (live DB) ────────────────────────────────────
  "উইকলি ফ্যামিলি কম্বো": "Weekly Family Combo",
  "উইকলি সবজি বক্স": "Weekly Veggie Box",
  "ডেইলি সবজি কম্বো (ছোট পরিবার)": "Daily Veggie Combo — Small",
  "ডেইলি সবজি কম্বো (বড় পরিবার)": "Daily Veggie Combo — Family",
  "২–৩ জনের এক বেলার রান্নার জন্য প্রয়োজনীয় সবজির সেট, প্রতিদিন সকালে প্যাক করা।":
    "Essential vegetables for a meal for 2–3 people, freshly packed every morning.",
  "৪–৬ জনের দুবেলার রান্নার সবজি — মিশ্র সবজি, শাক এবং মসলা সবজি।":
    "Two meals of vegetables for 4–6 people — mixed veggies, greens, and aromatic spices.",
  "সপ্তাহের ৭ দিনের সবজি একবারে — সোমবার সকালে ডেলিভারি।":
    "A full 7 days of vegetables at once — delivered every Monday morning.",
  "সবজি + ডিম + মাছের সাপ্তাহিক প্যাক — সপ্তাহের বাজার এক কলেই।":
    "Weekly pack of vegetables, eggs & fish — your entire weekly shop in one order.",
  "প্রিমিয়াম ৬ মাস": "Premium 6 Months",
  "প্রিমিয়াম বাৎসরিক": "Premium Yearly",
  "প্রিমিয়াম মাসিক": "Premium Monthly",
  "জয়েন্ট ফ্যামিলি": "Joint Family",
  "ফ্যামিলি প্লাস": "Family Plus",
  "স্টার্টার ফ্যামিলি": "Starter Family",
  "সর্বোচ্চ সাশ্রয়": "Best Savings",
  "সবচেয়ে জনপ্রিয়": "Most Popular",
  "মাসে ৮০০৳ সাশ্রয়": "Save ৳800/month",
  "২–৩ জনের পরিবার": "Family of 2–3",
  "৪–৫ জনের পরিবার": "Family of 4–5",
  "৬+ জনের পরিবার": "Family of 6+",
  "সপ্তাহে ২ দিন তাজা সবজি ডেলিভারি": "Fresh vegetable delivery 2 days/week",
  "সপ্তাহে ৩ দিন তাজা সবজি ডেলিভারি": "Fresh vegetable delivery 3 days/week",
  "সপ্তাহে ৩ দিন বড় সবজি বক্স": "Large veggie box 3 days/week",
  "মাসে ২ ডজন দেশি ডিম": "2 dozen country eggs/month",
  "মাসে ৩ ডজন দেশি ডিম": "3 dozen country eggs/month",
  "মাসে ৪ ডজন দেশি ডিম": "4 dozen country eggs/month",
  "মাসে ২ কেজি মাছ": "2 kg fresh fish/month",
  "মাসে ৩ কেজি মাছ বা মুরগি": "3 kg fish or chicken/month",
  "১ লিটার খাঁটি দুধ (সাপ্তাহিক)": "1 L pure milk (weekly)",
  "২ লিটার খাঁটি দুধ (সাপ্তাহিক)": "2 L pure milk (weekly)",
  "১ লিটার দেশি ঘি (মাসিক)": "1 L desi ghee (monthly)",
  "যেকোনো সময় পজ/রিসুম": "Pause or resume anytime",
  "যেকোনো সময় পজ/রিসুম + ফ্রি হোম ডেলিভারি": "Pause/resume anytime + free home delivery",
  "ফ্রি হোম ডেলিভারি": "Free home delivery",
  "ডেডিকেটেড অ্যাকাউন্ট ম্যানেজার": "Dedicated account manager",

  // ── Payment Methods & Review Tags (live DB) ─────────────────────────────
  "উপায়": "Upay",
  "ক্যাশ অন ডেলিভারি": "Cash on Delivery",
  "নগদ": "Nagad",
  "বিকাশ": "bKash",
  "ব্যাংক ট্রান্সফার": "Bank Transfer",
  "রকেট": "Rocket",
  "ওজন ঠিক": "Right weight",
  "ওজন কম": "Short weight",
  "দ্রুত ডেলিভারি": "Fast delivery",
  "নষ্ট ছিল": "Spoiled",
  "দেরি হয়েছে": "Late delivery",
  "দামে সাশ্রয়": "Value for money",
  "ভালো প্যাকিং": "Good packaging",

  // ── FAQs (live DB) ──────────────────────────────────────────────────────
  "ডেলিভারি": "Delivery",
  "পণ্য": "Products",
  "পেমেন্ট": "Payment",
  "কত সময়ে পৌঁছাবে?": "How long does delivery take?",
  "কীভাবে টাকা দেব?": "How can I pay?",
  "ডেলিভারি চার্জ কত?": "What is the delivery charge?",
  "পণ্য পছন্দ না হলে?": "What if I'm not happy with a product?",
  "পেমেন্ট ভেরিফাই হতে কত সময় লাগে?": "How long does payment verification take?",
  "লাইভ ক্যামেরা কি ফ্রি?": "Are the live cameras free?",
  "১০ মিনিটের ফ্রি ট্রায়াল আছে, এরপর প্রিমিয়াম প্ল্যান নিতে হবে।":
    "There is a 10-minute free trial; after that, a Premium plan is required.",
  "ডেলিভারির ২৪ ঘণ্টার মধ্যে অর্ডার থেকে অভিযোগ করুন — রিফান্ড বা রিপ্লেসমেন্ট।":
    "Submit a complaint from your order within 24 hours of delivery for a refund or replacement.",
  "ঢাকার ভেতরে ৬০৳, ঢাকার বাইরে ১২০৳। ১২০০৳+ অর্ডারে ডেলিভারি ফ্রি।":
    "৳60 inside Dhaka, ৳120 outside Dhaka. Free delivery on orders over ৳2000.",
  "ঢাকার ভেতরে ৬০৳, ঢাকার বাইরে ১২০৳। ২০০০৳+ অর্ডারে ডেলিভারি ফ্রি।":
    "৳60 inside Dhaka, ৳120 outside Dhaka. Free delivery on orders over ৳2000.",
  "ঢাকার ভেতরে একই দিনে, ঢাকার বাইরে ২-৩ দিনে।":
    "Same day inside Dhaka, 2–3 days outside Dhaka.",
  "বিকাশ, নগদ, রকেট (ম্যানুয়াল ভেরিফিকেশন) অথবা ক্যাশ অন ডেলিভারি।":
    "bKash, Nagad, Rocket (manual verification), or Cash on Delivery.",
  "সাধারণত ১০-৩০ মিনিট, কাজের সময়ে সর্বোচ্চ ২ ঘণ্টা।":
    "Usually 10–30 minutes, up to 2 hours during business hours.",
  "এক সপ্তাহের জন্য বন্ধ রাখতে চাইলে কী করব?": "How do I pause my subscription for a week?",
  "ঢাকার বাইরে কি সাবস্ক্রিপশন পাওয়া যায়?": "Is the subscription available outside Dhaka?",
  "আপনার অ্যাকাউন্ট ড্যাশবোর্ড থেকে “পজ” বাটনে চাপ দিলে পরবর্তী ডেলিভারি স্থগিত হবে। আমরা সেই সপ্তাহের চার্জ কাটব না।":
    "Tap Pause in your account dashboard to skip the next delivery. You won't be charged for that week.",
  "অবশ্যই। যেকোনো সময় বাতিল করা যাবে। চলতি মাসের ইতিমধ্যে ডেলিভারি হওয়া বক্সের টাকা ফেরত হয় না, কিন্তু পরবর্তী কোনো চার্জ হবে না।":
    "Yes, cancel anytime. Already-delivered boxes aren't refunded, and no future charges will be made.",
  "আপনি প্যাকেজ বেছে নিয়ে শুরুর তারিখ ও ডেলিভারির ফ্রিকোয়েন্সি ঠিক করবেন। এরপর প্রতি সপ্তাহ/পক্ষে আপনার ঠিকানায় নির্দিষ্ট দিনে বক্স পৌঁছে যাবে। পেমেন্ট মাসিক ভিত্তিতে।":
    "Choose a package, start date, and delivery frequency. Your box arrives on schedule every week or fortnight, billed monthly.",

  // ── Blog (live DB) ──────────────────────────────────────────────────────
  "মাছের পুষ্টিগুণ: কোন মাছ কেন খাবেন?": "Fish Nutrition: Which Fish Should You Eat and Why?",
  "সকালের নাস্তায় বাংলার ৫টি স্বাস্থ্যকর খাবার": "5 Healthy Bengali Breakfast Ideas",
  "খামার থেকে টেবিল: রহিম ভাইয়ের একদিন": "Farm to Table: A Day with Rahim Bhai",
  "খাঁটি মধু চেনার ৭টি ঘরোয়া পরীক্ষা": "7 Home Tests to Identify Pure Honey",
  "দেশি চালে ফিরুন: মিনিকেট বনাম চিনিগুঁড়া": "Back to Heritage Rice: Miniket vs Chinigura",
  "শীতে কোন সবজি সবচেয়ে পুষ্টিকর?": "Which Winter Vegetables Are Most Nutritious?",
  "কোন চাল দৈনিক ভাতে আর কোনটি পোলাওতে ভালো? কেমন চাল কেনা উচিত — পুরো গাইড।":
    "Which rice is best for daily meals and which for polao? A complete buying guide.",
  "জলখাবার কেন সবচেয়ে ভালো — রুটি, ডিংড়ি, দই আর দেশি ডিম দিয়ে সহজ কিছু রেসিপি।":
    "Simple, healthy Bengali breakfast recipes with roti, yogurt, and farm eggs.",
  "শীতের বাজারে কোন সবজি কিনবেন এবং কীভাবে বুঝবেন সবজি সত্যিই তাজা? জানুন ৫টি সহজ নিয়ম।":
    "How to pick the freshest winter vegetables — 5 simple checks.",
  "বাজারে ভেজাল মধু ঠেকাতে ঘরে বসেই কিছু সহজ পরীক্ষা করে দেখতে পারেন। কোনগুলো সত্যিই কাজ করে?":
    "Simple tests you can do at home to spot adulterated honey — and which ones actually work.",
  "ইলিশ, রুই, কৈ, তেলাপিয়া — কোন মাছে কী পাবেন এবং কাদের বেশি খাওয়া দরকার।":
    "Hilsa, rohu, koi, tilapia — the nutrition inside each fish and who benefits most.",
  "ভোর ৫টা থেকে আপনার দরজায় সবজি পৌঁছানো পর্যন্ত — খামার থেকে টেবিলের পুরো যাত্রাটা চোখে দেখুন।":
    "From 5 AM harvest to your doorstep — see the complete farm-to-table journey.",
  "স্বাস্থ্য টিপস": "Health Tips",
  "মৌসুমি সবজি": "Seasonal Veggies",
  "খামার": "Farm",

  // ── Homepage Sections & Static Pages ────────────────────────────────────
  "কেন আমরা": "Why Us",
  "ক্যাটাগরি": "Categories",
  "টেক্সট ব্লক": "Text Block",
  "প্রশ্ন-উত্তর": "FAQ",
  "ফিচার্ড পণ্য": "Featured Products",
  "বিশ্বাসের স্ট্রিপ": "Trust Strip",
  "ব্লগ": "Blog",
  "রিভিউ": "Reviews",
  "হিরো স্লাইডার": "Hero Slider",
  "রিটার্ন ও রিফান্ড": "Return & Refund",
  "প্রাইভেসি পলিসি": "Privacy Policy",
  "শর্তাবলী": "Terms of Service",
  "আমাদের সম্পর্কে": "About Us",
  "আমাদের সম্পর্কে | বিশ্বাস এগ্রো": "About Us | Bishwas Agro",
  "খামার থেকে টেবিল": "Farm to Table",
  "খামার থেকে টেবিল | বিশ্বাস এগ্রো": "Farm to Table | Bishwas Agro",

  // ── Product Descriptions (live DB) ──────────────────────────────────────
  "হালকা সবুজ-সাদা ডোরাকাটা পটল, ভাজি ও ঝোলের জন্য আদর্শ।":
    "Light green-striped pointed gourd, ideal for stir-fries and curries.",
  "কচি ঢেঁড়স, ভেতরে নরম বিচি — ভুনা ও ভাজি দুইয়ের জন্যই সেরা।":
    "Tender okra with soft seeds — great for both bhuna and stir-fry.",
  "ঝাঁঝালো কাঁচা মরিচ — বাজারের থেকে তাজা ও পরিষ্কার।":
    "Pungent green chillies — fresher and cleaner than the local market.",
  "পাকা টমেটো, সালাদ ও সসের জন্য। রসালো ও মিষ্টি স্বাদ।":
    "Ripe tomatoes for salads and sauces — juicy and naturally sweet.",
  "মিষ্টি স্বাদের দেশি কুমড়া — ভর্তা, চচ্চড়ি ও পায়েসে দুর্দান্ত।":
    "Sweet local pumpkin — delicious in bhorta, curries, and payesh.",
  "শীতের কচি মূলা, ঝালি-সালাদের জন্য নরম ও রসালো।":
    "Crisp winter radish — tender and juicy for salads and curries.",
  "সাদা ফুলকপি, ঘরে তুলে আনা — তরকারি ও রোস্টের জন্য সেরা।":
    "Fresh white cauliflower — great for curries and roasting.",
  "দেশি জাতের আলু — রান্নায় মিষ্টি স্বাদ ও কম ভাঙে।":
    "Local variety potatoes — subtly sweet and hold their shape when cooked.",
  "চাঁপাইনবাবগঞ্জ-সাতক্ষীরার বিখ্যাত হিমসাগর আম — আঁশহীন, মিষ্টি ও সুগন্ধি। বিছানায় রেখে ২ দিন পাক করুন।":
    "Famous Himsagar mangoes from Chapainawabganj-Satkhira — fibreless, sweet, and aromatic.",
  "দিনাজপুরের রসালো লিচু — ছোট বিচি, পাতলা খোসা, অত্যন্ত মিষ্টি।":
    "Juicy Dinajpur litchis — small seeds, thin skin, and extra sweet.",
  "দেশি সবরি কলা — প্রাকৃতিকভাবে সিরা, কোনো রাসায়নিক ক্যালসিয়াম কার্বাইড নয়।":
    "Local Sabri bananas — naturally ripened, with zero calcium carbide.",
  "ভিটামিন সি সমৃদ্ধ রসালো পেয়ারা, খেতে মিষ্টি ও সুগন্ধি।":
    "Vitamin C-rich juicy guavas — sweet and fragrant.",
  "হলুদ-লাল শাঁসের পাকা পেঁপে — হজমে সহায়ক ও স্কিনের জন্য ভালো।":
    "Ripe golden-red papaya — aids digestion and supports healthy skin.",
  "লাল শাক ভিটামিন এ, সি ও লৌহে সমৃদ্ধ। প্রতিদিনের বাড়ির রান্নার জন্য টাটকা আঁটি।":
    "Fresh red amaranth rich in Vitamins A, C, and iron for everyday cooking.",
  "মধুপুরের জাম্বুরা-মিষ্টি আনারস, সুবাসে ভরপুর।":
    "Sweet, fragrant pineapples harvested fresh from Madhupur.",
  "মুক্ত চারণে বেড়ে ওঠা মুরগির ডিম — গাঢ় কমলা কুসুম, ঘন শাঁস, দুর্গন্ধহীন।":
    "Free-range country chicken eggs — deep orange yolks, rich texture, odour-free.",
  "বড় আকারের হাঁসের ডিম — কেক, পিঠা ও নাস্তায় দুর্দান্ত।":
    "Large duck eggs — ideal for cakes, pithas, and breakfasts.",
  "দৈনন্দিন রান্নার জন্য সাশ্রয়ী ফার্ম ডিম, প্রতিদিন তাজা সংগ্রহ।":
    "Fresh daily farm eggs for everyday family cooking.",
  "ছোট কিন্তু পুষ্টিগুণে ভরপুর কোয়েল (কোলি) ডিম।":
    "Small yet nutrient-dense quail eggs.",
  "দেশি জাতের মুরগি, অর্ডার পাওয়ার পর জবাই করে কাটা হয়। কোনো অ্যান্টিবায়োটিক নেই।":
    "Country chicken freshly slaughtered and cut to order — antibiotic-free.",
  "টাটকা ব্রয়লার মাংস, পরিষ্কার কাটা ও আইস প্যাকে ডেলিভারি।":
    "Fresh broiler chicken, cleaned, cut, and delivered in ice packs.",
  "দেশি গরুর বোনলেস মাংস, মাংসের রঙ লাল ও চর্বি কম। ২ কেজি অর্ডারে ফ্রি হাড়।":
    "Lean boneless local beef — fresh red cut, free bones included with 2 kg orders.",
  "ছোট খাসির মাংস — নরম, কম গন্ধ, কোরবানির মতো স্বাদ সারা বছর।":
    "Tender young goat mutton — mild aroma and festival-grade taste year-round.",
  "চর্বিহীন বুকের মাংস — জিম ও প্রোটিন ডায়েটের জন্য আদর্শ।":
    "Lean boneless chicken breast — ideal for fitness and high-protein diets.",
  "পদ্মার টাটকা রুই মাছ, পরিষ্কার করে কেটে আইস প্যাকে ডেলিভারি।":
    "Fresh Padma River rohu fish, cleaned, cut, and delivered chilled.",
  "পদ্মা-মেঘনার ইলিশ — ৮০০ গ্রাম+ সাইজ, বরফে সংরক্ষিত, সরাসরি জেলে থেকে।":
    "Padma-Meghna Hilsa (800g+), kept on ice directly from fishermen.",
  "ফার্মে চাষ করা তেলাপিয়া, কাঁটাযুক্ত কিন্তু মাংস নরম।":
    "Farm-raised tilapia with tender, delicate flesh.",
  "খুলনার বাগদা চিংড়ি — বড় সাইজ, মাথা পরিষ্কার, রান্নায় দ্রুত নরম হয়।":
    "Khulna tiger prawns — large size, cleaned heads, cooks fast and tender.",
  "ছোট কৈ মাছ — দুর্বল রোগীর পথ্য, ঝোল করে খেতে দুর্দান্ত।":
    "Small climbing perch — classic nutritious fish for light curries.",
  "সকালে দোহন করা খাঁটি গরুর দুধ, কোনো পাউডার বা পানি মেশানো নেই।":
    "Fresh morning-milked pure cow milk — no powder, no added water.",
  "বান্দরবানের পাহাড়ি হলুদ, রোদে শুকিয়ে ভাঙা — রঙে ভরপুর।":
    "Bandarban hill turmeric, sun-dried and stone-ground for vibrant color.",
  "দেশি মিনিকেট চাল, পলিশ কম — রান্নায় ঝরঝরে ভাত।":
    "Local Miniket rice, lightly polished for fluffy separate grains.",
  "খেজুর গাছের রস থেকে প্রাকৃতিকভাবে তৈরি গুড় — পিঠা ও পায়েসের জন্য।":
    "Natural date palm jaggery — perfect for pithas and payesh.",
  "মিষ্টি তৈরির জন্য ঘন ছানা, ঘরে বানানো — ফরমালিন মুক্ত।":
    "Fresh homemade thick chhana for sweets — formalin-free.",
  "তেজা শুকনো লঙ্কা ভাঙা, কোনো কৃত্রিম রং নেই।":
    "Ground fiery dried chillies — zero artificial colors.",
  "ভোর ৫টায় সাভারের মাঠ থেকে তোলা কচি পালং শাক। আঁশ ও লোহার ভালো উৎস, রক্তশূন্যতায় উপকারী।":
    "Tender spinach picked at 5 AM from Savar fields — rich in iron and fiber.",
  "বগুড়ার বিখ্যাত মিষ্টি দই, মাটির ভাঁড়ে প্যাক করা।":
    "Famous Bogura sweet yogurt packed in traditional clay pots.",
  "দেশি মসুর ডাল, ছোট দানা ও দ্রুত সিদ্ধ হয়।":
    "Local small-grain red lentils that cook quickly and evenly.",

  // ── Core Navigation & Common UI ─────────────────────────────────────────
  "হোম": "Home",
  "ব্রেডক্রাম্ব": "Breadcrumb",
  "সব ক্যাটাগরি": "All Categories",
  "সব ক্যাটাগরিতে ফিরে যান": "Back to all categories",
  "সব পণ্য": "All Products",
  "সব পণ্য দেখুন": "Browse all products",
  "সব নতুন": "All new",
  "সব লেখা": "All articles",
  "সব প্রশ্ন": "All FAQs",
  "সবগুলো দেখুন": "View all",
  "পণ্য দেখুন": "View products",
  "দেখুন": "View",
  "পড়ুন": "Read",
  "খুঁজুন": "Search",
  "পণ্য খুঁজুন": "Search products",
  "পণ্য খুঁজুন…": "Search products…",
  "সব": "All",
  "ফিল্টার": "Filter",
  "ফিল্টার রিসেট": "Reset filters",
  "ফলাফল দেখুন": "Show results",
  "সাজান": "Sort",
  "জনপ্রিয়": "Popular",
  "দাম: কম → বেশি": "Price: low → high",
  "দাম: বেশি → কম": "Price: high → low",
  "নতুন আগে": "Newest first",
  "রেটিং": "Rating",
  "সর্বোচ্চ দাম": "Max price",
  "শুধু স্টকে থাকা": "In stock only",
  "কোনো পণ্য পাওয়া যায়নি": "No products found",
  "ফিল্টার বদলে আবার চেষ্টা করুন অথবা অন্য কিছু খুঁজুন।":
    "Try adjusting your filters or searching for something else.",
  "কার্টে যোগ": "Add",
  "কার্টে যোগ করুন": "Add to cart",
  "কার্টে যোগ হয়েছে": "Added to cart",
  "কার্ট খালি": "Cart is empty",
  "আপনার কার্ট খালি": "Your cart is empty",
  "কার্ট খালি করুন": "Clear cart",
  "কার্ট স্বয়ংক্রিয়ভাবে সেভ হয়": "Cart saves automatically",
  "কমান": "Decrease",
  "বাড়ান": "Increase",
  "সরান": "Remove",
  "সরিয়ে ফেলুন": "Remove",
  "যোগ করুন": "Add",
  "মুছুন": "Delete",
  "বাতিল": "Cancel",
  "বন্ধ": "Close",
  "বন্ধ করুন": "Close",
  "সক্রিয়": "Active",
  "ব্যর্থ": "Failed",
  "সম্পন্ন": "Completed",
  "পরিশোধিত": "Paid",
  "অপরিশোধিত": "Unpaid",
  "স্টকে আছে": "In stock",
  "স্টকে নেই": "Out of stock",
  "শেষ": "Sold out",
  "ফ্রি": "Free",
  "ছাড়": "off",
  "মোট": "Total",
  "সাবটোটাল": "Subtotal",
  "ডেলিভারি চার্জ": "Delivery charge",
  "চেকআউট": "Checkout",
  "চেকআউট করুন": "Proceed to checkout",
  "আরও কিনুন": "Continue shopping",
  "কেনাকাটা শুরু করুন": "Start shopping",
  "খামার থেকে তাজা পণ্য বেছে নিয়ে শুরু করুন।": "Start by choosing fresh produce from our farms.",
  "অর্ডার সারাংশ": "Order summary",
  "অর্ডার নম্বর": "Order number",
  "অর্ডার ট্র্যাক করুন": "Track order",
  "অর্ডার ট্র্যাকিং": "Order tracking",
  "অর্ডার গৃহীত": "Order received",
  "গৃহীত": "Received",
  "প্যাকিং": "Packing",
  "ডেলিভারির পথে": "On the way",
  "ডেলিভারি সম্পন্ন": "Delivered",
  "সময়মতো ডেলিভারি": "On-time delivery",
  "পরিশোধ করতে হবে": "Amount due",
  "পেমেন্ট মাধ্যম": "Payment method",
  "ওয়ালেট থেকে": "From wallet",
  "তারিখ": "Date",
  "স্টেটাস": "Status",
  "জেলা": "District",
  "ঢাকা সিটির ভেতরে": "Inside Dhaka City",
  "ঢাকার বাইরে": "Outside Dhaka",
  "ঢাকায় ডেলিভারি": "Dhaka Delivery",
  "৮ ঘণ্টা": "8 Hours",
  "৮ ঘণ্টার মধ্যে ঢাকায় ডেলিভারি": "8-hour delivery inside Dhaka",

  // ── Admin Shell & Navigation ────────────────────────────────────────────
  "অ্যাডমিন প্যানেল": "Admin Panel",
  "অ্যাডমিন নেভিগেশন": "Admin navigation",
  "ওভারভিউ": "Overview",
  "ড্যাশবোর্ড": "Dashboard",
  "বিক্রয়": "Sales",
  "অর্ডার": "Orders",
  "ফুড প্ল্যান": "Food Plans",
  "সাবস্ক্রিপশন": "Subscriptions",
  "কাস্টমার": "Customers",
  "ওয়ালেট ও রেফারেল": "Wallet & Referrals",
  "রিপোর্ট": "Reports",
  "মাধ্যম ও নম্বর": "Methods & Numbers",
  "প্ল্যান": "Plans",
  "অ্যাক্সেস কোড": "Access Codes",
  "ক্যামেরা": "Cameras",
  "মার্কেটপ্লেস": "Marketplace",
  "সেলার": "Sellers",
  "বিক্রয় ও পেমেন্ট": "Sales & Payouts",
  "কোয়ালিটি স্কোর": "Quality Score",
  "ক্যামেরা রিকোয়েস্ট": "Camera Requests",
  "ক্যাটালগ": "Catalog",
  "রিভিউ ট্যাগ": "Review Tags",
  "অভিযোগ": "Complaints",
  "মেসেজ ইনবক্স": "Contact Inbox",
  "লাইভ চ্যাট": "Live Chat",
  "সাইট সাজান": "Site Design",
  "হোমপেজ সেকশন": "Homepage Sections",
  "সোশ্যাল লিংক": "Social Links",
  "মার্কেটিং": "Marketing",
  "কুপন": "Coupons",
  "ওয়ালেটের সীমা ও কমিশন": "Wallet Limits & Commission",
  "ব্যানার": "Banners",
  "সাইড পেজ": "Static Pages",
  "নিউজলেটার": "Newsletter",
  "মিডিয়া": "Media",
  "টিম ও সিস্টেম": "Team & System",
  "টিম ও রোল": "Team & Roles",
  "প্যানেল অ্যাক্সেস": "Panel Access",
  "অডিট লগ": "Audit Log",
  "ডেলিভারি জোন": "Delivery Zones",
  "সাইট সেটিংস": "Site Settings",
  "সিস্টেম চেক": "System Check",
  "ওয়েবসাইট দেখুন": "View Website",
  "লগআউট": "Log Out",
  "লাইভ": "Live",
  "DEV মোড": "DEV Mode",
  "অ্যাডমিন": "Admin",
  "ম্যানেজার": "Manager",
  "স্টাফ": "Staff",
  "ডেলিভারি ম্যান": "Delivery Man",
  "কনটেন্ট": "Content",
  "রিপোর্ট ও নিরাপত্তা": "Reports & Security",
  "অর্ডার ও পেমেন্ট": "Orders & Payments",
  "গ্রাহক ও সেলার": "Customers & Sellers",
  "গ্রাহকসেবা": "Customer Service",
  "ডিফল্টে ফেরাও": "Reset",
  "সেভ": "Save",
  "সেভ করুন": "Save",
  "সাবধান": "Sensitive",
  "সদস্য": "Member",
  "রোল": "Role",
  "যোগদান": "Joined",
  "বিদ্যমান ব্যবহারকারী": "Existing User",
  "ইমেইলে ইনভাইট": "Invite by Email",
  "ইনভাইট পাঠান": "Send Invite",
  "স্থগিত": "Suspended",
  "স্থগিত করুন": "Suspend",
  "সক্রিয় করুন": "Activate",
  "কাস্টমার (প্যানেল বন্ধ)": "Customer (no panel access)",
  "প্যানেল অ্যাক্সেস নেই": "No panel access",
  "কোন রোল প্যানেলের কোন অংশে ঢুকতে পারবে — সেটা এখান থেকেই ঠিক করুন, কোড ছোঁয়া লাগবে না।":
    "Choose which parts of the panel each role can access — no code changes needed.",
  "আপনি দেখতে পারছেন, কিন্তু বদলাতে পারবেন না — শুধু অ্যাডমিন এই সেটিং বদলায়।":
    "Read-only view — only an Admin can change these settings.",
  "সকালে তোলা, সন্ধ্যায় আপনার দরজায়": "Harvested at dawn, delivered by evening",
  "কোল্ড-চেইন": "Cold-chain",
  "কোল্ড-চেইন প্যাকিং": "Cold-chain packing",
  "তাপমাত্রা নিয়ন্ত্রিত বক্সে সংরক্ষণ": "Packed in temperature-controlled boxes",
  "প্রতি ব্যাচে রেসিডিউ টেস্ট": "Residue tested every batch",
  "কোনো ক্ষতিকর পেস্টিসাইড নয়": "No harmful pesticides",
  "কোনো ক্ষতিকর কেমিক্যাল নেই": "No harmful chemicals",
  "কৃষকের ন্যায্য দাম": "Fair price to farmers",
  "কৃষকের পাশে": "Supporting farmers",
  "কৃষক পরিবার": "Farmer families",
  "কৃষক পরিচিতি": "Meet farmers",
  "আমাদের কৃষক": "Our Farmers",
  "আমাদের খামার": "Our Farms",
  "আমাদের খামার ও কৃষক": "Our Farms & Farmers",
  "আমাদের খামার দেখুন": "Explore our farms",
  "খামার দেখুন": "Explore farms",
  "খামার ডিরেক্টরি": "Farm directory",
  "খামারে কী হচ্ছে": "What's happening on the farm",
  "নিজের চোখে দেখুন —": "See with your own eyes —",
  "যাঁদের হাতের ছোঁয়ায় আপনার খাবার": "The hands behind your food",
  "প্রতিটি পণ্যের পেছনে একজন কৃষক আছেন — এবং তাঁর একটা নাম আছে।":
    "Behind every product is a real farmer — and a name worth knowing.",
  "ব্লগ ও স্বাস্থ্য টিপস": "Blog & Health Tips",
  "স্বাস্থ্যকর খাওয়ার ছোট ছোট পাঠ": "Short reads on healthy eating",
  "মৌসুমি সবজি, অর্গানিক খাবার ও রেসিপি নিয়ে আমাদের লেখা।":
    "Stories on seasonal produce, organic food and everyday recipes.",
  "সাহায্য কেন্দ্র": "Help Center",
  "সাধারণ প্রশ্ন": "FAQ",
  "সাধারণ প্রশ্ন ও উত্তর": "Frequently Asked Questions",
  "ডেলিভারি, পেমেন্ট, রিটার্ন ও সাবস্ক্রিপশন নিয়ে যা জানতে চান।":
    "Everything you want to know about delivery, payments, returns and subscriptions.",
  "নতুন এসেছে": "New Arrivals",
  "এই সপ্তাহে নতুন এসেছে": "Fresh arrivals this week",
  "মৌসুমের সেরা সংগ্রহ — সীমিত সময়ের জন্য।": "Best picks of the season — available for a limited time.",
  "আজকের সেরা": "Today's Best",
  "আমাদের গ্রাহকদের সবচেয়ে পছন্দের পণ্যগুলো — সীমিত স্টক, তাই দ্রুত অর্ডার করুন।":
    "The products our customers reach for most — limited stock, so order early.",
  "আমাদের গল্প": "Our story",
  "আমাদের পথচলা": "Our journey",
  "যাত্রা": "Journey",
  "আমাদের চারটি অঙ্গীকার": "Our four promises",
  "আমরা কী আলাদা করি": "What makes us different",
  "আমরা শুনতে চাই": "We'd love to hear from you",
  "আরও সাহায্য দরকার?": "Need more help?",
  "আরও প্রশ্ন আছে? আমরা সরাসরি কথা বলতে পারি।": "More questions? We're happy to talk directly.",
  "যোগাযোগ": "Contact",
  "কল করুন": "Call us",
  "চ্যাট করুন": "Chat with us",
  "হোয়াটসঅ্যাপ": "WhatsApp",
  "অফিস": "Office",
  "গড় রেটিং": "Average rating",
  "টেস্ট পাস রেট": "Test pass rate",
  "ট্রেসেবল ব্যাচ": "Traceable batch",
  "জৈব চাষ অনুশীলন": "Organic practices",
  "গুণমান পরীক্ষা": "Quality testing",
  "ডেলিভারি রুট": "Delivery route",
  "কৃষক নেটওয়ার্ক": "Farmer network",
  "ক্যাটাগরি ধরে বাজার": "Shop by category",
  "প্রতিটি ক্যাটাগরির সেরা পণ্য — পছন্দেরটা পেলে আরও দেখুন।":
    "Top picks from every category — explore more when something catches your eye.",
  "ডেইলি ও উইকলি সবজি কম্বো": "Daily & Weekly Veggie Combos",
  "ডেইলি কম্বো": "Daily Combo",
  "উইকলি কম্বো": "Weekly Combo",
  "ডেইলি": "Daily",
  "উইকলি": "Weekly",
  "কম্বো": "Combo",
  "কম্বো পাওয়া যায়নি": "No combos found",
  "নিজের কম্বো বানান": "Build your own combo",
  "মাসিক ফুড সাবস্ক্রিপশন": "Monthly Food Subscription",
  "সাপ্তাহিক": "Weekly",
  "মাসিক": "Monthly",
  "মাস": "Month",
  "বক্স": "Box",
  "অফার ও কুপন কোড": "Offers & Coupon Codes",
  "কুপন ও অফার": "Coupons & Offers",
  "সাপ্তাহিক তাজা খবর": "Weekly Fresh Updates",
  "আপনি আগেই সাবস্ক্রাইব করেছেন": "You're already subscribed",
  "লাইভ টিভি": "Live TV",
  "লাইভ ফুটেজ": "Live Footage",
  "লাইভ ক্যামেরা": "Live Camera",
  "এখন লাইভ নেই": "Not live right now",
  "ফ্রি ট্রায়াল": "Free trial",
  "১০ মিনিট ফ্রি": "10 minutes free",
  "লাইভ দেখতে লগইন করুন": "Log in to watch live",
  "প্রিমিয়াম কিনে লাইভ দেখুন": "Upgrade to Premium to watch live",
  "স্ট্রিম চালু করা যাচ্ছে না": "Unable to start stream",
  "অফলাইন": "Offline",
  "লোড হচ্ছে": "Loading…",
  "আবার চেষ্টা করুন": "Try again",
  "নির্বাচন করুন": "Select",
  "সংরক্ষণ ব্যর্থ": "Failed to save",
  "সেভ হয়নি": "Not saved",
  "আপডেট ব্যর্থ": "Update failed",
  "মুছে ফেলা যায়নি": "Could not delete",
  "আপলোড ব্যর্থ": "Upload failed",
  "নেটওয়ার্ক সমস্যা": "Network error",
  "অপ্রত্যাশিত সমস্যা হয়েছে।": "An unexpected error occurred.",
  "কিছু একটা ভুল হয়েছে": "Something went wrong",
  "পাতাটি খুঁজে পাওয়া যায়নি": "Page not found",

  // ── Auth, Account & Seller ──────────────────────────────────────────────
  "লগইন": "Login",
  "লগইন করুন": "Log in",
  "সাইন আপ": "Sign up",
  "লগইন / সাইন আপ": "Login / Sign up",
  "অ্যাকাউন্ট খুলুন": "Create account",
  "আবার স্বাগতম": "Welcome back",
  "এক মিনিটে অ্যাকাউন্ট — অর্ডার ট্র্যাক, ঠিকানা সেভ আর ক্যাশব্যাক পয়েন্ট।":
    "Sign up in a minute — track orders, save addresses, and earn cashback points.",
  "ইমেইল": "Email",
  "আপনার ইমেইল": "Your email",
  "ইমেইল ঠিকানা": "Email address",
  "ইমেইল বা মোবাইল নম্বর": "Email or mobile number",
  "মোবাইল নম্বর": "Mobile number",
  "পুরো নাম": "Full name",
  "নতুন পাসওয়ার্ড": "New password",
  "অথবা": "or",
  "গুগল": "Google",
  "ইমেইল ঠিকানাটা সঠিক নয়।": "Please enter a valid email address.",
  "ইমেইল বা পাসওয়ার্ড ঠিক নয়। আবার চেষ্টা করুন।": "Incorrect email or password. Please try again.",
  "ইমেইল এখনো নিশ্চিত হয়নি — ইনবক্সে পাঠানো লিংকে ক্লিক করুন।":
    "Email not verified yet — please click the link sent to your inbox.",
  "অনেকবার চেষ্টা হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।":
    "Too many attempts. Please try again in a few minutes.",
  "অ্যাকাউন্ট বন্ধ আছে": "Account suspended",
  "অ্যাকাউন্টটি বন্ধ করা আছে — অ্যাডমিনের সাথে যোগাযোগ করুন।":
    "This account is suspended — please contact support.",
  "আমার অ্যাকাউন্ট": "My Account",
  "অ্যাকাউন্ট দেখুন": "View account",
  "আমার প্রোফাইল": "My Profile",
  "আমার কম্বো": "My Combos",
  "আমার অভিযোগ": "My Complaints",
  "পছন্দের তালিকা": "Wishlist",
  "সম্প্রতি দেখা পণ্য": "Recently viewed",
  "সাম্প্রতিক অর্ডার": "Recent orders",
  "এখনো কোনো অর্ডার নেই": "No orders yet",
  "মোট খরচ": "Total spent",
  "নোটিফিকেশন": "Notifications",
  "নিরাপত্তা ও সেটিংস": "Security & Settings",
  "প্রিমিয়াম সাবস্ক্রিপশন": "Premium Subscription",
  "গ্রাহক": "Customer",
  "গ্রাহক রিভিউ": "Customer Reviews",
  "রিভিউ দিন": "Write a review",
  "সেলার ড্যাশবোর্ড": "Seller Dashboard",
  "আজ": "Today",
  "শুরু": "Start",
  "ও": "and",
  "টি": "",
  "টি পণ্য": "products",
  "কম ওজন": "Short weight",
  "শাকসবজি": "Vegetables",
  "মুরগি ও ডিম": "Poultry & Eggs",
  "ফল": "Fruits",
  "দুধ ও দুগ্ধ": "Milk & Dairy",
  "চাল ও ডাল": "Rice & Lentils",
  "মধু": "Honey",
  "মসলা": "Spices",
  "খামারি পণ্য": "Farm products",
  "কোনো লক-ইন নেই": "No lock-in",
  "ক্যাশ, বিকাশ বা কার্ডে সুবিধামতো": "Pay easily with cash, bKash, or card",
  "আজ থেকে ৩০ দিনের মধ্যে যেকোনো দিন বেছে নিন": "Pick any date within the next 30 days",
  "আপনার তথ্য শুধু অর্ডার ও ডেলিভারির জন্য ব্যবহার হয়।":
    "Your details are used solely for order fulfillment and delivery.",
  "কম্বো কেনার ক্ষেত্রে প্রযোজ্য": "Applies to combo purchases",
  "খামার নিজে দেখতে চান?": "Want to visit our farms?",
  "কোনো সবজি পছন্দ না হলে জানান": "Let us know if you dislike any vegetable",
  "এখনো কোনো পণ্য যোগ করা হয়নি।": "No products have been added yet.",
  "কার্টে থাকা কোনো পণ্য এখন পাওয়া যাচ্ছে না": "An item in your cart is currently unavailable",
  "কিছু পণ্য এখন পাওয়া যাচ্ছে না": "Some items are currently unavailable",
  "চট্টগ্রাম, সিলেট ও খুলনায় ডেলিভারি শুরু। কোল্ড-চেইন গুদাম স্থাপন।":
    "Launched delivery in Chattogram, Sylhet & Khulna and established cold-chain hubs.",
  "ঢাকার ধানমন্ডিতে একটি ছোট গুদাম ও ৬ জন কৃষক নিয়ে যাত্রা শুরু।":
    "Started in Dhanmondi, Dhaka with a small hub and 6 partner farmers.",
  "BFSA নির্দেশনা": "BFSA Guidelines",
  "Supabase কনফিগার করা নেই।": "Supabase is not configured.",

  // ── Complete Storefront Copy (Footer, Home, Combos, About, Farm, FAQ, Contact, Auth, Subscription, Offers, Track, Offline) ──
  "মূল কন্টেন্টে যান": "Skip to main content",
  "ফোনে কল করুন": "Call by phone",
  "বিশ্বাস": "Bishwas",
  "এগ্রো": "Agro",
  "বিশ্বাস এগ্রো | খামার থেকে আপনার ঘরে — তাজা ও অর্গানিক বাজার": "Bishwas Agro | Farm to Family — Fresh & Organic Market",
  "বিশ্বাস এগ্রো | বিশুদ্ধতার আস্থায়, খামার থেকে আপনার ঘরে": "Bishwas Agro | Trust in purity — from our farms to your home",
  "তাজা শাকসবজি | বিশ্বাস এগ্রো": "Fresh Vegetables | Bishwas Agro",
  "ডেইলি ও উইকলি সবজি কম্বো | বিশ্বাস এগ্রো": "Daily & Weekly Veggie Combos | Bishwas Agro",
  "আমাদের খামার ও কৃষক | বিশ্বাস এগ্রো": "Our Farms & Farmers | Bishwas Agro",
  "সাধারণ প্রশ্ন (FAQ) | বিশ্বাস এগ্রো": "FAQ | Bishwas Agro",
  "যোগাযোগ | বিশ্বাস এগ্রো": "Contact | Bishwas Agro",
  "লগইন | বিশ্বাস এগ্রো": "Login | Bishwas Agro",
  "সাইন আপ | বিশ্বাস এগ্রো": "Sign Up | Bishwas Agro",
  "মাসিক ফুড সাবস্ক্রিপশন | বিশ্বাস এগ্রো": "Monthly Food Subscription | Bishwas Agro",
  "অর্ডার ট্র্যাকিং | বিশ্বাস এগ্রো": "Order Tracking | Bishwas Agro",
  "অফলাইন | বিশ্বাস এগ্রো": "Offline | Bishwas Agro",
  "৳১২০০+ অর্ডারে ডেলিভারি ফ্রি": "Free delivery on orders over ৳2000",
  "৳১,২০০+ অর্ডারে ফ্রি ডেলিভারি": "Free delivery on orders over ৳2,000",
  "৳২,০০০+ অর্ডারে ফ্রি ডেলিভারি": "Free delivery on orders over ৳2,000",
  "২০২১ সাল থেকে বিশ্বাস এগ্রো বাংলাদেশের কৃষকদের কাছ থেকে সরাসরি তাজা ও নিরাপদ খাবার পরিবারের কাছে পৌঁছে দিচ্ছে। কোনো মধ্যস্বত্বভোগী নেই, কোনো ক্ষতিকর কেমিক্যাল নেই।":
    "Since 2021, Bishwas Agro has delivered safe, traceable food from Bangladeshi farmers directly to families — no middlemen, no harmful chemicals.",
  "হাউজ ১২, রোড ৭, ধানমন্ডি, ঢাকা ১২০৯, বাংলাদেশ": "House 12, Road 7, Dhanmondi, Dhaka 1209, Bangladesh",
  "প্রতিদিন সকাল ৭টা — রাত ১০টা": "Daily 7:00 AM – 10:00 PM",
  "সকাল ৭টা–রাত ১০টা সাপোর্ট": "7 AM – 10 PM support",
  "কেনাকাটা": "Shop",
  "ডেইলি ও উইকলি কম্বো": "Daily & Weekly Combos",
  "ফ্যামিলি প্যাকেজ": "Family Packages",
  "ফ্যামিলি প্যাকেজ দেখুন": "View family packages",
  "বিক্রেতা হোন": "Become a seller",
  "সহায়তা": "Support",
  "রিফান্ড নীতি": "Refund policy",
  "লাইভ প্রিমিয়াম প্ল্যান": "Live premium plans",
  "প্রতিষ্ঠান": "Company",
  "প্রাইভেসি": "Privacy",
  "গোপনীয়তা নীতি": "Privacy Policy",
  "সর্বস্বত্ব সংরক্ষিত": "All rights reserved",
  "ডেমো ক্যাটালগ দেখানো হচ্ছে — ডেটাবেসে এখনো পণ্য নেই, তাই নমুনা পণ্যই দেখাচ্ছে। এগুলো এডিট করতে চাইলে অ্যাডমিন প্যানেলের":
    "Showing demo catalogue — no products in the database yet. To edit these items, open the admin panel",
  "পেজে গিয়ে": "page and click",
  "“ডেমো ক্যাটালগ ডেটাবেসে আনুন”": "“Import Demo Catalogue”",
  "বাটনে চাপুন — এক ক্লিকে সব পণ্য, ক্যাটাগরি, কম্বো ও ফুড প্ল্যান ডেটাবেসে চলে যাবে, তারপর সবই এডিট করা যাবে।":
    "— one click imports all products, categories, combos and food plans so you can edit them.",
  "(Demo catalogue — admin panel → পণ্য → “ডেমো ক্যাটালগ ডেটাবেসে আনুন” to make these rows editable.)":
    "(Demo catalogue — admin panel → Products → “Import Demo Catalogue” to make these rows editable.)",
  "ক্যাটাগরি ধরে দেখুন": "Browse by category",
  "সার্টিফায়েড অর্গানিক": "Certified organic",
  "সহজ রিটার্ন": "Easy returns",
  "রেডিমেড কম্বো": "Ready-made combos",
  "রেডিমেড বক্স": "Ready-made boxes",
  "প্রতিদিন কোন সবজি কিনবেন, কতটুকু লাগবে — এই ভাবনা আমাদের উপর ছেড়ে দিন। আমাদের কিউরেটর টিম প্রতিদিন সকালে মৌসুমের সেরা সবজি বেছে বক্স তৈরি করে। বাজার দরের চেয়ে গড়ে ২০% কম দামে।":
    "Leave the daily grocery planning to us. Our team selects the freshest seasonal produce every morning — at an average of 20% below market prices.",
  "প্রতিদিন কোন সবজি কিনবেন, কতটুকু লাগবে — এই ভাবনা আমাদের উপর ছেড়ে দিন। আমাদের":
    "Leave the daily grocery planning to us. Our",
  "কিউরেটর টিম প্রতিদিন সকালে মৌসুমের সেরা সবজি বেছে বক্স তৈরি করে। বাজার দরের চেয়ে":
    "team selects the freshest seasonal produce every morning — at an average of",
  "গড়ে ২০% কম দামে।": "20% below market prices.",
  "কী কিনবেন ভাবতে হবে না — আমরা বেছে নিই, আপনি শুধু রান্না করেন। বাজার দরের চেয়ে ২০% সাশ্রয়।":
    "No guesswork — we curate, you just cook. Save 20% compared to retail market prices.",
  "সাশ্রয়": "Save",
  "% সাশ্রয়": "% off",
  "প্রতিদিন সকাল ১০টার আগে অর্ডার করলে সেদিনই ডেলিভারি (ঢাকা সিটিতে)।":
    "Order before 10 AM for same-day delivery (inside Dhaka city).",
  "সকাল ১০টার আগে অর্ডারে আজই ডেলিভারি": "Same-day delivery on orders before 10 AM",
  "সব বক্সে ফ্রি ডেলিভারি": "Free delivery on all boxes",
  "পরিবর্তন করা যায়": "Customizable",
  "প্রতিদিনের একবেলার রান্নার জন্য": "For everyday single-meal cooking",
  "সপ্তাহের বাজার একবারে": "A full week's groceries in one box",
  "প্রতি সপ্তাহে অটোমেটিক বক্স চান?": "Want automatic weekly deliveries?",
  "মাসিক সাবস্ক্রিপশনে যুক্ত হন — প্রতি সপ্তাহে তাজা বক্স পৌঁছে যাবে, যেকোনো সময় পজ করুন।":
    "Join a monthly subscription — get fresh boxes every week and pause anytime.",
  "পরিবারের আকার অনুযায়ী ফ্যামিলি প্যাকেজ": "Family packages sized for your home",
  "মাসে একবার পেমেন্ট, পুরো মাস তাজা খাবার। যেকোনো সময় পজ বা বাতিল করুন — কোনো লুকানো চার্জ নেই।":
    "Pay once a month for fresh groceries all month long. Pause or cancel anytime — zero hidden fees.",
  "ঘুরিয়ে দেখুন": "Spin & explore",
  "চাকা ঘুরিয়ে আজকের বাজার দেখুন": "Spin the wheel to explore today's harvest",
  "চাকা নিজে ঘোরে — ধরলে থেমে যায়, ছাড়লে আবার ঘোরে। টেনে, স্ক্রল করে বা তীর চেপে ঘোরান; সামনের পণ্যটি সরাসরি কার্টে যোগ করুন।":
    "The wheel spins gently — pause on hover, drag or scroll to turn, and add the front item straight to your cart.",
  "নিজে ঘোরে · ধরলে থামে": "Auto-spins · pauses on hover",
  "কেন বিশ্বাস এগ্রো": "Why Bishwas Agro",
  "পাঁচটি কারণ, যেগুলো আমাদের আলাদা করে": "Five reasons customers choose us",
  "আমরা শুধু পণ্য বিক্রি করি না — প্রতিটি খাবারের পেছনের কৃষক, মাঠ ও প্রক্রিয়ার দায়িত্ব নিই।":
    "We don't just sell groceries — we stand behind the farmer, field, and process behind every item.",
  "প্রতিদিন সকালে তোলা": "Harvested every morning",
  "ভোর ৫টায় কৃষকের মাঠ থেকে সবজি তোলা হয়, দুপুরের মধ্যে প্যাকিং শেষে সন্ধ্যায় আপনার দরজায় পৌঁছে যায়।":
    "Picked at 5 AM, packed by noon, and delivered to your door the same evening.",
  "প্রতিটি ব্যাচ র‍্যাবিট কেমিক্যাল ও পেস্টিসাইড রেসিডিউ টেস্ট করানো হয়। ফেল করলে ফেরত যায় খামারেই।":
    "Every batch is tested for pesticide residue — rejected batches go straight back to the farm.",
  "ঘরে পৌঁছে দেওয়া": "Home delivery",
  "ঢাকায় ৮ ঘণ্টায়, ঢাকার বাইরে ২৪–৪৮ ঘণ্টায় কোল্ড-চেইন ডেলিভারি।":
    "8-hour delivery inside Dhaka, 24–48 hours nationwide with cold-chain packing.",
  "বাজার দরের চেয়ে ২০–৩০% বেশি দাম কৃষককে পরিশোধ করা হয় — মধ্যস্বত্বভোগী ছাড়া সরাসরি।":
    "Farmers earn 20–30% above wholesale — paid directly, with no middlemen.",
  "পণ্য পছন্দ না হলে ২৪ ঘণ্টার মধ্যে ছবি পাঠিয়ে রিটার্ন করুন — সম্পূর্ণ টাকা ফেরত।":
    "Not happy? Send a photo within 24 hours for a no-questions-asked full refund.",
  "ঢাকা সিটির ভেতরে ৳৬০, ঢাকার বাইরে ৳১২০–১৭০ (জেলা অনুযায়ী)। ৳১,২০০+ অর্ডারে ঢাকায় ফ্রি ডেলিভারি।":
    "৳60 inside Dhaka City, ৳120–170 outside Dhaka (by district). Free delivery nationwide on orders over ৳2,000.",
  "ঢাকা সিটিতে ৳৬০, অন্যান্য জেলায় ৳১২০–১৯০ (জেলা অনুযায়ী)। ৳২,০০০+ অর্ডারে সারা দেশে ফ্রি ডেলিভারি।":
    "৳60 in Dhaka, ৳120–190 in other districts. Free delivery nationwide on orders over ৳2,000.",
  "কত দিনে ডেলিভারি পাব?": "How soon will my order arrive?",
  "কী কী পেমেন্ট পদ্ধতি আছে?": "What payment methods are accepted?",
  "বিকাশ, নগদ, কার্ড/SSLCommerz এবং ক্যাশ অন ডেলিভারি।":
    "bKash, Nagad, Card/SSLCommerz, and Cash on Delivery.",
  "মৌসুমি সবজি, রেসিপি ও এক্সক্লুসিভ ছাড় — সবার আগে আপনার ইনবক্সে।":
    "Seasonal produce, recipes, and exclusive offers — delivered first to your inbox.",
  "সাবস্ক্রাইব": "Subscribe",
  "সপ্তাহে একটাই মেইল, কোনো স্প্যাম নেই — যেকোনো সময় আনসাবস্ক্রাইব।":
    "One email a week, zero spam — unsubscribe anytime.",
  "আরও পণ্য": "More products",
  "খামার থেকে সরাসরি সংগ্রহ করা তাজা পণ্য। প্রতিটি পণ্যের সাথে আছে খামারের নাম ও তোলার তারিখ।":
    "Fresh produce sourced directly from farms — every item includes farm origin and harvest date.",
  "মাত্র": "Only",
  "টি বাকি": "left",
  "বিশ্বাস এগ্রো শুরু হয়েছিল একটি সহজ প্রশ্ন থেকে — ঢাকায় থাকা আমাদের পরিবারগুলোর কেন তাজা, নিরাপদ সবজি পাওয়া এত কঠিন? সুপারমার্কেটের প্লাস্টিক-মোড়া সবজি, বাজারের অজানা কেমিক্যাল আর মধ্যস্বত্বভোগীর দাপট — এর মধ্যে সত্যিই নিরাপদ খাবার কোথায়?":
    "Bishwas Agro started with a simple question — why is it so hard for families in Dhaka to get truly fresh, safe vegetables? Between plastic-wrapped supermarket produce, unknown chemicals, and middlemen, where is honest food?",
  "বিশুদ্ধতা": "Purity",
  "যদি নিজের পরিবারকে খাওয়াতে না পারি, সেটি আমরা বিক্রি করি না।":
    "If we wouldn't serve it to our own family, we won't sell it.",
  "সততা": "Honesty",
  "পণ্যের ঘাটতি থাকলে আগেই জানাই — লুকিয়ে বিক্রি করি না।":
    "When supply runs short, we tell you upfront — never cutting corners.",
  "ন্যায্য দাম, সময়মতো পেমেন্ট এবং কৃষি পরামর্শ — সব একসাথে।":
    "Fair pricing, on-time payments, and farming guidance — together.",
  "স্বচ্ছতা": "Transparency",
  "প্রতিটি পণ্যের উৎস, তারিখ ও ব্যাচ নম্বর প্রকাশ্যে থাকে।":
    "Every product's origin, harvest date, and batch number is visible.",
  "“আমরা বিশ্বাস করি — ভালো খাবার কোনো বিলাসিতা নয়, এটি প্রতিটি পরিবারের অধিকার।”":
    "“We believe good food is not a luxury — it is every family's right.”",
  "১,০০০ পরিবার": "1,000 Families",
  "প্রথম বছরের শেষে ১,০০০ পরিবার নিয়মিত গ্রাহক হয়ে ওঠে। মাসিক প্যাকেজ চালু।":
    "By the end of year one, 1,000 families became regular customers and monthly packages launched.",
  "২৩০+ কৃষক পরিবার, ১২ জেলা, প্রতি মাসে ৪,০০০+ অর্ডার।":
    "230+ farming families, 12 districts, and 4,000+ monthly orders.",
  "সারাদেশে ডেলিভারি, নিজস্ব অ্যাপ ও ট্রেসেবিলিটি সিস্টেম চালু।":
    "Launched nationwide delivery, our own app, and full batch traceability.",
  "সন্তুষ্ট পরিবার": "Happy families",
  "যেখানে আপনার খাবারের যাত্রা শুরু হয়": "Where your food's journey begins",
  "বাংলাদেশের ২৩০+ কৃষক পরিবারের সাথে আমাদের সম্পর্ক শুধু কেনা-বেচা নয় — এটি একটি দীর্ঘমেয়াদি অংশীদারিত্ব। আমরা ন্যায্য দাম দিই, তাঁরা আমাদের দেন তাঁদের জীবনের সেরা ফসল।":
    "Our bond with 230+ farming families across Bangladesh goes beyond buying and selling — it's a long-term partnership built on fair pay and exceptional harvests.",
  "প্রক্রিয়া": "Process",
  "তোলা থেকে আপনার রান্নাঘর — ৬টি ধাপ": "From harvest to your kitchen — 6 steps",
  "প্রতিটি ধাপে ট্রেসেবিলিটি রাখা হয়, তাই কোনো সমস্যা হলে আমরা ব্যাচ পর্যন্ত পৌঁছাতে পারি।":
    "Every step is tracked so any issue can be traced directly back to its batch.",
  "ভোর ৫:০০": "5:00 AM",
  "মাঠে সংগ্রহ": "Field harvest",
  "কৃষক নিজ হাতে সবজি তোলেন — পাকা ও কচি বেছে নিয়ে, কোনো রাসায়নিক স্প্রে ছাড়া।":
    "Farmers hand-pick ripe, tender produce with zero chemical sprays.",
  "সকাল ৭:৩০": "7:30 AM",
  "সংগ্রহ কেন্দ্র": "Collection hub",
  "ওজন ও গ্রেডিং হয়; প্রতিটি ক্রেটে কৃষকের নাম ও খামারের আইডি ট্যাগ লাগানো হয়।":
    "Weighed and graded; every crate is tagged with the farmer's name and farm ID.",
  "সকাল ৯:০০": "9:00 AM",
  "প্রতি ব্যাচে পেস্টিসাইড রেসিডিউ ও ফ্রেশনেস টেস্ট। ফেল করলে পুরো ব্যাচ ফেরত।":
    "Every batch undergoes pesticide residue and freshness testing. Failed batches are rejected.",
  "বেলা ১১:০০": "11:00 AM",
  "৪°C ঠান্ডা ঘরে প্যাকিং, ইনসুলেটেড বক্স ও আইস প্যাকে সিল করা হয়।":
    "Packed at 4°C in insulated boxes sealed with chilled ice packs.",
  "বিকেল ৩:০০": "3:00 PM",
  "ঢাকার ৬টি রুটে রাইডার বের হয়; বাইরের জেলায় কুরিয়ার পার্টনারের কাছে হস্তান্তর।":
    "Riders depart across 6 Dhaka routes; nationwide orders hand off to courier partners.",
  "সন্ধ্যা ৭:০০": "7:00 PM",
  "আপনার দরজায়": "At your doorstep",
  "বক্সে লেবেল — খামারের নাম, তোলার তারিখ, প্যাকিং তারিখ ও ব্যাচ নম্বর।":
    "Labeled with farm name, harvest date, pack date, and batch number.",
  "প্রতিশ্রুতি": "Promise",
  "প্রতিটি ব্যাচে র‍্যাবিট রেসিডিউ টেস্ট। ফলাফল খারাপ হলে ব্যাচ বাজারে যায় না।":
    "Rapid residue testing on every batch — nothing failing ever ships.",
  "বাজার দরের চেয়ে ২০–৩০% বেশি, সরাসরি মোবাইল ব্যাংকিংয়ে পরিশোধ।":
    "Paid 20–30% above wholesale directly via mobile banking.",
  "মাটির স্বাস্থ্য": "Soil health",
  "জৈব সার ও ফসল আবর্তন — মাটির উর্বরতা দীর্ঘমেয়াদে টেকসই রাখতে।":
    "Organic compost and crop rotation for long-term soil fertility.",
  "তোলা থেকে ডেলিভারি পর্যন্ত তাপমাত্রা নিয়ন্ত্রিত, ফ্রেশনেস হার কম।":
    "Temperature-controlled from harvest to delivery for maximum freshness.",
  "প্রতিটি পণ্যের পেছনে একজন মানুষ আছেন — তাঁর নাম, গ্রাম ও গল্প জানুন।":
    "Behind every product is a real person — learn their name, village, and story.",
  "গুণমান ও সার্টিফিকেশন": "Quality & Certification",
  "স্বচ্ছতা আমাদের সবচেয়ে বড় সার্টিফিকেট": "Transparency is our strongest certificate",
  "• প্রতিটি পণ্যে খামারের নাম, তোলার তারিখ ও ব্যাচ নম্বর সংযুক্ত":
    "• Every item carries its farm name, harvest date, and batch number",
  "• প্রতি মাসে স্বাধীন ল্যাবে পেস্টিসাইড রেসিডিউ পরীক্ষা":
    "• Monthly pesticide residue testing at independent labs",
  "• বাংলাদেশ ফুড সেফটি অথরিটি (BFSA) নির্দেশনা অনুসরণ":
    "• Follows Bangladesh Food Safety Authority (BFSA) guidelines",
  "• কোনো পণ্য ফেরত এলে কৃষক-পর্যন্ত কারণ অনুসন্ধান":
    "• Every returned item is traced all the way back to the farm",
  "প্রতি মাসে আমরা গ্রাহকদের নিয়ে খামার ভিজিট আয়োজন করি — যোগ দিতে চাইলে যোগাযোগ করুন।":
    "We host monthly customer farm visits — reach out if you'd like to join.",
  "আপনার প্রশ্নের উত্তর এখানে না পেলে আমাদের হোয়াটসঅ্যাপ (":
    "Can't find your answer here? Message us on WhatsApp (",
  ") এ মেসেজ করুন — দ্রুত উত্তর পাবেন।": ") for a quick reply.",
  "অর্ডার, ডেলিভারি, পণ্যের গুণমান বা যেকোনো পরামর্শ — যেকোনো বিষয়ে আমাদের জানান। সাধারণত ৩০ মিনিটের মধ্যে উত্তর দিই।":
    "Orders, delivery, quality, or feedback — reach out anytime. We usually reply within 30 minutes.",
  "ফোন": "Phone",
  "সবচেয়ে দ্রুত উত্তর": "Fastest response",
  "২৪ ঘণ্টার মধ্যে উত্তর": "Reply within 24 hours",
  "ফেসবুক": "Facebook",
  "ইউটিউব": "YouTube",
  "ইনস্টাগ্রাম": "Instagram",
  "বার্তা পাঠান": "Send a message",
  "নিচের ফর্মটি পূরণ করুন, আমরা দ্রুত উত্তর দেব।": "Fill out the form below and we'll get right back to you.",
  "আপনার নাম": "Your name",
  "মোবাইল": "Mobile",
  "বার্তা": "Message",
  "আপনার তথ্য শুধুমাত্র যোগাযোগের জন্য ব্যবহৃত হবে।": "Your details are only used to respond to your inquiry.",
  "খামারের তাজা বাজার,": "Fresh farm groceries,",
  "আপনার রান্নাঘরে": "in your kitchen",
  "সকালে তোলা সবজি, সন্ধ্যায় আপনার হাতে। কোনো গুদাম নেই, কোনো কেমিক্যাল নেই।":
    "Picked in the morning, delivered by evening. No warehouses, no chemicals.",
  "ঘণ্টায় ডেলিভারি": "hour delivery",
  "৬৪ জেলায় ডেলিভারি": "Delivery to 64 districts",
  "নিরাপদ পেমেন্ট": "Secure payment",
  "নিরাপদ": "Secure",
  "লগইন করে আপনার অর্ডার, ঠিকানা ও ক্যাশব্যাক এক জায়গায় দেখুন।":
    "Log in to view your orders, addresses, and cashback in one place.",
  "লগইন করলে আপনার গেস্ট কার্টটা অ্যাকাউন্টে যোগ হয়ে যায়।":
    "Your guest cart merges automatically when you log in.",
  "আমাকে মনে রাখুন": "Remember me",
  "নিরাপদ সংযোগ": "Secure connection",
  "অ্যাকাউন্ট নেই?": "Don't have an account?",
  "নতুন অ্যাকাউন্ট": "Create Account",
  "এই নম্বরেই অর্ডারের খবর যাবে — OTP লাগবে না, শুধু পাসওয়ার্ড।":
    "Order updates go to this number — no OTP required, just a password.",
  "পাসওয়ার্ড আবার": "Confirm password",
  "আমি": "I agree to the",
  "-তে সম্মত।": ".",
  "আগেই অ্যাকাউন্ট আছে?": "Already have an account?",
  "পুরো মাসের তাজা খাবার,": "A full month of fresh food,",
  "একবার সিদ্ধান্তেই": "with one decision",
  "বাজার করার ঝামেলা ভুলে যান। আপনার পরিবারের আকার অনুযায়ী প্যাকেজ বেছে নিন — প্রতি সপ্তাহে তাজা সবজি, ডিম, মাছ ও দুধ পৌঁছে যাবে আপনার রান্নাঘরে। যেকোনো সময় পজ বা বাতিল।":
    "Skip the weekly market hassle. Pick a plan for your family — fresh veggies, eggs, fish, and milk arrive every week. Pause or cancel anytime.",
  "নিজের সুবিধামতো শুরুর তারিখ": "Choose your preferred start date",
  "যেকোনো সময় পজ": "Pause anytime",
  "বাড়ি ছেড়ে গেলে এক ক্লিকে পজ করুন": "One-click pause whenever you're away",
  "মাসে একবার পেমেন্ট": "Pay once a month",
  "সব ডেলিভারিতে কোনো চার্জ নেই": "Zero delivery fees on all boxes",
  "যখন খুশি বাতিল করুন, কোনো জরিমানা নেই": "Cancel anytime with no penalties",
  "১. প্যাকেজ বেছে নিন": "1. Choose a package",
  "আপনার পরিবারের সদস্য সংখ্যা অনুযায়ী": "Matched to your household size",
  "/ মাস": "/ month",
  "২. ডেলিভারি ও ব্যক্তিগত তথ্য": "2. Delivery & personal details",
  "সব তথ্য নিরাপদে সংরক্ষিত থাকে": "All information is stored securely",
  "পুরো নাম *": "Full name *",
  "সদস্য সংখ্যা *": "Household members *",
  "বিভাগ *": "Division *",
  "উপজেলা / থানা *": "Upazila / Thana *",
  "সম্পূর্ণ ঠিকানা *": "Full address *",
  "শুরুর তারিখ *": "Start date *",
  "ডেলিভারি ফ্রিকোয়েন্সি *": "Delivery frequency *",
  "সপ্তাহে ১ বার": "Once a week",
  "পাক্ষিক": "Fortnightly",
  "প্রতি ২ সপ্তাহে": "Every 2 weeks",
  "মাসে ১ বার": "Once a month",
  "সাবস্ক্রিপশন সারাংশ": "Subscription summary",
  "জন": "people",
  "ফ্রিকোয়েন্সি": "Frequency",
  "মাসিক মূল্য": "Monthly price",
  "ডেলিভারি চার্জ ফ্রি · যেকোনো সময় পজ/বাতিল": "Free delivery · Pause or cancel anytime",
  "সাবস্ক্রিপশন শুরু করুন": "Start subscription",
  "সাবস্ক্রাইব করলে আপনি আমাদের": "By subscribing, you agree to our",
  "মেনে নিচ্ছেন।": ".",
  "সাবস্ক্রিপশন নিয়ে প্রশ্ন আছে?": "Questions about subscriptions?",
  "নিচের প্রশ্নগুলোর উত্তর না পেলে আমাদের হোয়াটসঅ্যাপে মেসেজ করুন — ৫ মিনিটে উত্তর পাবেন।":
    "If you don't see your answer below, message us on WhatsApp for a reply within 5 minutes.",
  "সাবস্ক্রিপশন কীভাবে কাজ করে?": "How does the subscription work?",
  "পছন্দ না হলে বাতিল করা যাবে?": "Can I cancel if I change my mind?",
  "প্যাকেজে কোনো সবজি অ্যালার্জি থাকলে?": "What if I'm allergic to a vegetable in the box?",
  "চলমান অফার": "Active Offers",
  "চেকআউটে কুপন কোডটি লিখে ছাড় নিন। একবারে একটি কুপন প্রযোজ্য।":
    "Enter a coupon code at checkout for a discount. One coupon applies per order.",
  "কোনো কুপন লাগবে না — ঢাকা সিটির ভেতরে স্বয়ংক্রিয়ভাবে প্রযোজ্য।":
    "No coupon needed — applies automatically inside Dhaka City.",
  "আপনার অর্ডার নম্বর ও যেই মোবাইল নম্বর দিয়ে অর্ডার করেছিলেন সেটি দিন। অর্ডার নম্বর পেয়েছেন এসএমএসে অথবা অর্ডার কনফার্মেশন পেজে।":
    "Enter your order number and the mobile number used at checkout. Your order number is in your SMS or confirmation page.",
  "অর্ডার খুঁজুন": "Track order",
  "সাহায্য দরকার?": "Need help?",
  "অর্ডার নম্বর হারিয়ে গেলে বা কোনো সমস্যা হলে সরাসরি কল করুন —":
    "Lost your order number or have an issue? Call us directly —",
  "আপনি অফলাইনে আছেন": "You are offline",
  "ইন্টারনেট সংযোগ ফিরে এলে পেজটি নিজে থেকেই লোড হবে। আগে দেখা পেজগুলো ক্যাশ থেকে খোলা যাবে।":
    "This page will reload once your internet connection returns. Previously visited pages remain available offline.",
};

/**
 * Dynamic regex replacements for numeric counts, prices, durations, dates,
 * and common bilingual suffixes. Digits are normalized to ASCII afterwards.
 */
export const PATTERN_RULES: [RegExp, string][] = [
  [/([\d০-৯]+)\s*টি\s*পণ্য\s*পাওয়া\s*যাচ্ছে/g, "$1 products available"],
  [/([\d০-৯]+)\s*টি\s*পণ্য/g, "$1 products"],
  [/মাত্র\s*([\d০-৯]+)\s*টি\s*বাকি/g, "Only $1 left"],
  [/([\d০-৯]+)\s*%\s*ছাড়/g, "$1% off"],
  [/([\d০-৯]+)\s*%\s*সাশ্রয়/g, "Save $1%"],
  [/([\d০-৯]+)\s*মিনিট\s*পড়া/g, "$1 min read"],
  [/([\d০-৯]+)\s*\+\s*বছর/g, "$1+ yrs"],
  [/([\d০-৯]+)\s*বছর/g, "$1 yrs"],
  [/([\d০-৯]+)\s*ঘণ্টায়?\s*ডেলিভারি/g, "$1-hour delivery"],
  [/([\d০-৯]+)\s*ঘণ্টা/g, "$1 hrs"],
  [/([\d০-৯]+)\s*ঘন্টা/g, "$1 hrs"],
  [/([\d০-৯]+)\s*মিনিট/g, "$1 min"],
  [/([\d০-৯]+)\s*দিন/g, "$1 days"],
  [/([\d০-৯]+)\s*সপ্তাহ/g, "$1 wks"],
  [/([\d০-৯]+)\s*মাস/g, "$1 mos"],
  [/([\d০-৯]+)\s*ডজন/g, "$1 dozen"],
  [/([\d০-৯]+)\s*কেজি/g, "$1 kg"],
  [/([\d০-৯]+)\s*গ্রাম/g, "$1 g"],
  [/([\d০-৯]+)\s*লিটার/g, "$1 L"],
  [/([\d০-৯]+)\s*আঁটি/g, "$1 bunch"],
  [/([\d০-৯]+)\s*পিস/g, "$1 pcs"],
  [/([\d০-৯]+)\s*প্যাকেট/g, "$1 pack"],
  [/([\d০-৯]+)\s*টি/g, "$1"],
  [/রেটিং\s*([\d০-৯.]+)\s*\/\s*([\d০-৯]+)/g, "Rating $1 / $2"],
  [/পৃষ্ঠা\s*([\d০-৯]+)\s*\/\s*([\d০-৯]+)/g, "Page $1 / $2"],
  [/([\d০-৯]+)\s*৳\s*\+/g, "৳$1+"],
  [/([\d০-৯]+)\s*৳/g, "৳$1"],
  [/([\d০-৯]+)\s*–\s*([\d০-৯]+)\s*জনের\s*পরিবার/g, "Family of $1–$2"],
  [/([\d০-৯]+)\s*\+\s*জনের\s*পরিবার/g, "Family of $1+"],
  [/মাসে\s*([\d০-৯,৳]+)\s*সাশ্রয়/g, "Save $1/month"],
];

/**
 * Longest-first substring glossary for partial phrases, mixed Bangla/English
 * strings, Bengali months, and fallback word translation on dynamic/admin text.
 */
export const PHRASE_BN_EN: [string, string][] = [
  // Multi-word UI phrases that may appear concatenated with dynamic tokens
  ["খামার থেকে সরাসরি তাজা পণ্য — সারা বাংলাদেশে ডেলিভারি।", "Fresh produce straight from the farm — delivered nationwide across Bangladesh."],
  ["সকালের তোলা", "harvested this morning"],
  ["খামার থেকে সরাসরি", "straight from the farm"],
  ["সারা বাংলাদেশে ডেলিভারি", "nationwide delivery"],
  ["সারা দেশে ডেলিভারি", "nationwide delivery"],
  ["ফ্রি ডেলিভারি", "Free delivery"],
  ["ক্যাশ অন ডেলিভারি", "Cash on Delivery"],
  ["অর্ডার করুন", "Order now"],
  ["অর্ডার দিন", "Place order"],
  ["অর্ডার ট্র্যাক করুন", "Track order"],
  ["অর্ডার ইতিহাস", "Order history"],
  ["অর্ডার নম্বর", "Order number"],
  ["অর্ডার সারাংশ", "Order summary"],
  ["অর্ডার সফল", "Order successful"],
  ["সাবস্ক্রাইব করুন", "Subscribe"],
  ["কার্টে যোগ করুন", "Add to cart"],
  ["কার্টে যোগ", "Add to cart"],
  ["কার্ট দেখুন", "View cart"],
  ["চেকআউট করুন", "Checkout"],
  ["পছন্দের তালিকা", "Wishlist"],
  ["আবার চেষ্টা করুন", "Try again"],
  ["ফিরে যান", "Go back"],
  ["পরবর্তী", "Next"],
  ["পূর্ববর্তী", "Previous"],
  ["ডেলিভারি ঠিকানা", "Delivery address"],
  ["ডেলিভারি সময়", "Delivery time"],
  ["ডেলিভারি চার্জ", "Delivery charge"],
  ["পেমেন্ট পদ্ধতি", "Payment method"],
  ["পেমেন্ট করুন", "Pay now"],
  ["কুপন কোড", "Coupon code"],
  ["প্রয়োগ করুন", "Apply"],
  ["সেভ করুন", "Save"],
  ["পরিবর্তন করুন", "Change"],
  ["আপডেট করুন", "Update"],
  ["নিশ্চিত করুন", "Confirm"],
  ["বাতিল করুন", "Cancel"],
  ["লগআউট", "Log out"],
  ["লগইন করুন", "Log in"],
  ["সাইন আপ করুন", "Sign up"],
  ["পাসওয়ার্ড ভুলে গেছেন", "Forgot password"],
  ["পাসওয়ার্ড রিসেট", "Reset password"],
  ["পাসওয়ার্ড", "Password"],
  ["মোবাইল নম্বর", "Phone number"],
  ["ইমেইল ঠিকানা", "Email address"],
  ["বিশ্বাস এগ্রো", "Bishwas Agro"],
  ["প্রশ্ন ও উত্তর", "FAQ"],
  ["পাওয়া যাচ্ছে", "available"],
  ["পাওয়া যায়নি", "not found"],
  ["লোড হচ্ছে", "Loading"],
  ["খোঁজ করুন", "Search"],
  ["বিস্তারিত দেখুন", "View details"],
  ["বিস্তারিত", "Details"],
  ["যোগাযোগ করুন", "Contact us"],
  ["লিখুন", "Write"],
  ["পাঠান", "Send"],
  ["দেখুন", "View"],
  ["পড়ুন", "Read"],
  ["নিন", "Get"],
  ["দিন", "day"],

  // Bengali Months
  ["জানুয়ারি", "January"],
  ["ফেব্রুয়ারি", "February"],
  ["মার্চ", "March"],
  ["এপ্রিল", "April"],
  ["মে", "May"],
  ["জুন", "June"],
  ["জুলাই", "July"],
  ["আগস্ট", "August"],
  ["সেপ্টেম্বর", "September"],
  ["অক্টোবর", "October"],
  ["নভেম্বর", "November"],
  ["ডিসেম্বর", "December"],

  // Common single words (exact phrases from DB/UI run first)
  ["ক্যাটাগরি", "Category"],
  ["পণ্য", "Product"],
  ["হোম", "Home"],
  ["কার্ট", "Cart"],
  ["অর্ডার", "Order"],
  ["ডেলিভারি", "Delivery"],
  ["পেমেন্ট", "Payment"],
  ["রিফান্ড", "Refund"],
  ["রিটার্ন", "Return"],
  ["সাবস্ক্রিপশন", "Subscription"],
  ["প্যাকেজ", "Package"],
  ["কম্বো", "Combo"],
  ["প্রিমিয়াম", "Premium"],
  ["অফার", "Offer"],
  ["কুপন", "Coupon"],
  ["ছাড়", "off"],
  ["দাম", "Price"],
  ["মোট", "Total"],
  ["সাবটোটাল", "Subtotal"],
  ["খামার", "Farm"],
  ["কৃষক", "Farmer"],
  ["লাইভ", "Live"],
  ["ক্যামেরা", "Camera"],
  ["ব্লগ", "Blog"],
  ["রিভিউ", "Review"],
  ["রেটিং", "Rating"],
  ["অভিযোগ", "Complaint"],
  ["ওয়ালেট", "Wallet"],
  ["ব্যালেন্স", "Balance"],
  ["পয়েন্ট", "Points"],
  ["রেফারেল", "Referral"],
  ["প্রোফাইল", "Profile"],
  ["ঠিকানা", "Address"],
  ["জেলা", "District"],
  ["ঢাকা", "Dhaka"],
  ["সাভার", "Savar"],
  ["গাজীপুর", "Gazipur"],
  ["টাঙ্গাইল", "Tangail"],
  ["রাজশাহী", "Rajshahi"],
  ["খুলনা", "Khulna"],
  ["যশোর", "Jashore"],
  ["বগুড়া", "Bogura"],
  ["দিনাজপুর", "Dinajpur"],
  ["সিলেট", "Sylhet"],
  ["চট্টগ্রাম", "Chattogram"],
  ["বরিশাল", "Barishal"],
  ["পাবনা", "Pabna"],
  ["সাতক্ষীরা", "Satkhira"],
  ["বান্দরবান", "Bandarban"],
  ["রংপুর", "Rangpur"],
  ["ময়মনসিংহ", "Mymensingh"],
  ["মধুপুর", "Madhupur"],
  ["শ্রীপুর", "Sreepur"],
  ["বাংলাদেশ", "Bangladesh"],
  ["বিকাশ", "bKash"],
  ["নগদ", "Nagad"],
  ["রকেট", "Rocket"],
  ["উপায়", "Upay"],
  ["সক্রিয়", "Active"],
  ["নিষ্ক্রিয়", "Inactive"],
  ["অপেক্ষমাণ", "Pending"],
  ["অনুমোদিত", "Approved"],
  ["বাতিল", "Cancelled"],
  ["ব্যর্থ", "Failed"],
  ["সম্পন্ন", "Completed"],
  ["সফল", "Successful"],
  ["ফ্রি", "Free"],
  ["তাজা", "Fresh"],
  ["খাঁটি", "Pure"],
  ["অর্গানিক", "Organic"],
  ["মৌসুমি", "Seasonal"],
  ["নতুন", "New"],
  ["সীমিত", "Limited"],
  ["জনপ্রিয়", "Popular"],
  ["স্টক", "Stock"],
  ["সবজি", "Vegetables"],
  ["ফলমূল", "Fruits"],
  ["ডিম", "Eggs"],
  ["মাছ", "Fish"],
  ["মাংস", "Meat"],
  ["মুরগি", "Chicken"],
  ["দুধ", "Milk"],
  ["ঘি", "Ghee"],
  ["দই", "Yogurt"],
  ["মধু", "Honey"],
  ["চাল", "Rice"],
  ["ডাল", "Lentils"],
  ["তেল", "Oil"],
  ["মসলা", "Spices"],
  ["কেজি", "kg"],
  ["গ্রাম", "g"],
  ["লিটার", "L"],
  ["ডজন", "dozen"],
  ["পিস", "pc"],
  ["আঁটি", "bunch"],
  ["প্যাকেট", "pack"],
  ["বক্স", "box"],
  ["সাপ্তাহিক", "Weekly"],
  ["মাসিক", "Monthly"],
  ["দৈনিক", "Daily"],
  ["আজ", "Today"],
  ["এখন", "Now"],
  ["সব", "All"],
  ["এবং", "and"],
  ["অথবা", "or"],
  ["ও", "&"],
  ["থেকে", "from"],
  ["জন্য", "for"],
  ["সাথে", "with"],
  ["ছাড়া", "without"],
  ["নেই", "none"],
  ["আছে", "available"],
  ["হাঁ", "Yes"],
  ["হ্যাঁ", "Yes"],
  ["না", "No"],
  ["।", "."],
];

const BN_CHAR_RE = /[\u0980-\u09FF]/;

  // Note: avoid stripping words that leave dangling Bengali chars in `PHRASE_BN_EN`
  // above — add missing high-frequency phrases to `EXACT_BN_EN` as needed.
// Translate any Bangla text snippet to English while preserving surrounding spacing.
export function translateBnToEn(raw: string): string {
  if (!raw || !BN_CHAR_RE.test(raw)) return raw;

  const leading = raw.match(/^\s*/)?.[0] ?? "";
  const trailing = raw.match(/\s*$/)?.[0] ?? "";
  const core = raw.replace(/\s+/g, " ").trim();
  if (!core) return raw;

  // 1. Exact full-string match (highest quality)
  const exact = EXACT_BN_EN[core];
  if (exact !== undefined) return leading + exact + trailing;

  // Strip wrapping punctuation (quotes, colons, trailing danda/periods, bullets) and retry exact
  const coreNoPunct = core.replace(/[।.!?…,:;]+$/g, "").trim();
  if (coreNoPunct && coreNoPunct !== core) {
    const exactNoPunct = EXACT_BN_EN[coreNoPunct];
    if (exactNoPunct !== undefined) {
      const endPunct = core.slice(coreNoPunct.length).replace(/।/g, ".");
      return leading + exactNoPunct + endPunct + trailing;
    }
  }

  // 2. Apply dynamic numeric/date regex patterns
  let out = core;
  for (const [re, repl] of PATTERN_RULES) {
    out = out.replace(re, repl);
  }

  // If regex handled all Bangla characters, normalize digits and return
  if (!BN_CHAR_RE.test(out)) {
    return leading + toEnDigits(out) + trailing;
  }

  // Re-check exact after digit/pattern cleanup
  const exactAfter = EXACT_BN_EN[out.trim()];
  if (exactAfter !== undefined) return leading + exactAfter + trailing;

  // 3. Longest-first phrase & word glossary substitution with Bengali word boundaries.
  //    CRITICAL: Only accept the candidate if ZERO Bengali characters remain!
  //    Never emit broken mixed Banglish (e.g. "কোড ছোঁয়া লাগবে No.") on untranslated sentences.
  let cand = out;
  for (const [bn, en] of COMPILED_PHRASES) {
    if (cand.includes(bn.sourceText)) {
      cand = cand.replace(bn.re, en);
    }
    if (!BN_CHAR_RE.test(cand)) break;
  }
  const hasLeftoverBnLetter = /[\u0985-\u09B9\u09DC-\u09DF]/.test(cand);
  if (!hasLeftoverBnLetter) {
    out = cand;
  }

  // 4. Always convert Bengali digits (keeping clean original sentence if untranslated)
  out = toEnDigits(out).replace(/  +/g, " ");
  if (!hasLeftoverBnLetter) out = out.replace(/।/g, ".");

  return leading + out + trailing;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const COMPILED_PHRASES: [{ sourceText: string; re: RegExp }, string][] = [...PHRASE_BN_EN]
  .sort((a, b) => b[0].length - a[0].length)
  .map(([bn, en]) => {
    const isShortOrSingle = !/\s/.test(bn) && bn !== "।";
    const escaped = escapeRegExp(bn);
    const re = isShortOrSingle
      ? new RegExp(`(^|[^\\u0980-\\u09FF])${escaped}(?=$|[^\\u0980-\\u09FF])`, "g")
      : new RegExp(escaped, "g");
    return [
      { sourceText: bn, re },
      isShortOrSingle ? `$1${en}` : en,
    ];
  });
