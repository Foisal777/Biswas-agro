import { z } from "zod";
import { REMOTE_IMAGES } from "./remote-images";
import { site } from "./site";

/* ==========================================================================
   lib/page-content-model.ts — editable storefront pages (/farm & /about)
   --------------------------------------------------------------------------
   Client-safe pure model, defaults, validation schemas, and normalisers.
   Stored as JSONB rows inside `public.site_settings` under keys:
     • "farm_page"   → /farm
     • "about_page"  → /about

   No SQL migration is needed because `site_settings` already exists as a
   key/value JSONB table. When a row is absent or unreachable, the storefront
   renders the exact built-in defaults below — so untouched installs look
   identical to before. Once saved from the admin panel, even an intentionally
   emptied list (`[]`) is respected rather than resurrected.
   ========================================================================== */

export const PAGE_ICON_KEYS = [
  "tractor",
  "sunrise",
  "package",
  "flask",
  "snowflake",
  "truck",
  "home",
  "shield",
  "award",
  "leaf",
  "heart",
  "users",
  "target",
  "sprout",
  "clock",
  "check",
  "sparkles",
  "map-pin",
  "star",
] as const;

export type PageIconKey = (typeof PAGE_ICON_KEYS)[number];

export const PAGE_ICON_OPTIONS: { value: PageIconKey; label: string }[] = [
  { value: "tractor", label: "ট্র্যাক্টর / খামার" },
  { value: "sunrise", label: "ভোর / সংগ্রহ" },
  { value: "package", label: "প্যাকেজ / ক্রেট" },
  { value: "flask", label: "ল্যাব / পরীক্ষা" },
  { value: "snowflake", label: "কোল্ড-চেইন" },
  { value: "truck", label: "ডেলিভারি" },
  { value: "home", label: "বাড়ি / দরজায়" },
  { value: "shield", label: "নিরাপত্তা / শিল্ড" },
  { value: "award", label: "মান / পুরস্কার" },
  { value: "leaf", label: "পাতা / বিশুদ্ধতা" },
  { value: "heart", label: "হৃদয় / সততা" },
  { value: "users", label: "মানুষ / কৃষক" },
  { value: "target", label: "লক্ষ্য / স্বচ্ছতা" },
  { value: "sprout", label: "চারা / জৈব" },
  { value: "clock", label: "সময়" },
  { value: "check", label: "নিশ্চিত" },
  { value: "sparkles", label: "বিশেষত্ব" },
  { value: "map-pin", label: "অবস্থান" },
  { value: "star", label: "রেটিং / তারকা" },
];

export type PageStatItem = {
  id: string;
  value: string;
  label: string;
};

export type FarmJourneyItem = {
  id: string;
  time: string;
  title: string;
  body: string;
  icon: PageIconKey;
};

export type IconCardItem = {
  id: string;
  title: string;
  body: string;
  icon: PageIconKey;
};

export type AboutTimelineItem = {
  id: string;
  year: string;
  title: string;
  body: string;
};

export type PageCtaButton = {
  id: string;
  label: string;
  href: string;
  style: "primary" | "ghost";
};

export type FarmPageContent = {
  seo_title: string;
  seo_description: string;
  hero_enabled: boolean;
  hero_eyebrow: string;
  hero_title: string;
  hero_subtitle: string;
  hero_image: string;
  stats_enabled: boolean;
  stats: PageStatItem[];
  journey_enabled: boolean;
  journey_eyebrow: string;
  journey_title: string;
  journey_subtitle: string;
  journey: FarmJourneyItem[];
  promises_enabled: boolean;
  promises_eyebrow: string;
  promises_title: string;
  promises: IconCardItem[];
  farmers_enabled: boolean;
  farmers_eyebrow: string;
  farmers_title: string;
  farmers_subtitle: string;
  cert_enabled: boolean;
  cert_eyebrow: string;
  cert_title: string;
  cert_points: string[];
  cert_badges: string[];
  cta_enabled: boolean;
  cta_title: string;
  cta_subtitle: string;
  cta_primary_label: string;
  cta_primary_href: string;
  cta_secondary_label: string;
  cta_show_phone: boolean;
};

export type AboutPageContent = {
  seo_title: string;
  seo_description: string;
  hero_enabled: boolean;
  hero_eyebrow: string;
  hero_title: string;
  hero_subtitle: string;
  hero_image: string;
  values_enabled: boolean;
  values_eyebrow: string;
  values_title: string;
  values: IconCardItem[];
  side_image_enabled: boolean;
  side_image: string;
  side_image_alt: string;
  quote_text: string;
  quote_author: string;
  timeline_enabled: boolean;
  timeline_eyebrow: string;
  timeline_title: string;
  timeline: AboutTimelineItem[];
  stats_enabled: boolean;
  stats: PageStatItem[];
  cta_enabled: boolean;
  cta_buttons: PageCtaButton[];
};

export const PAGE_SLUGS = ["farm", "about"] as const;
export type EditablePageSlug = (typeof PAGE_SLUGS)[number];

export const PAGE_SETTINGS_KEY: Record<EditablePageSlug, string> = {
  farm: "farm_page",
  about: "about_page",
};

export const defaultFarmPageContent: FarmPageContent = {
  seo_title: "আমাদের খামার ও কৃষক",
  seo_description:
    "বিশ্বাস এগ্রো ২৩০+ কৃষক পরিবারের সাথে সরাসরি কাজ করে। জানুন আমাদের খামার, সংগ্রহ প্রক্রিয়া, গুণমান পরীক্ষা ও সার্টিফিকেশন সম্পর্কে।",
  hero_enabled: true,
  hero_eyebrow: "খামার থেকে টেবিল",
  hero_title: "যেখানে আপনার খাবারের যাত্রা শুরু হয়",
  hero_subtitle:
    "বাংলাদেশের ২৩০+ কৃষক পরিবারের সাথে আমাদের সম্পর্ক শুধু কেনা-বেচা নয় — এটি একটি দীর্ঘমেয়াদি অংশীদারিত্ব। আমরা ন্যায্য দাম দিই, তাঁরা আমাদের দেন তাঁদের জীবনের সেরা ফসল।",
  hero_image: REMOTE_IMAGES.farm,
  stats_enabled: true,
  stats: [
    { id: "farm-stat-1", value: "২৩০+", label: "কৃষক পরিবার" },
    { id: "farm-stat-2", value: "১২", label: "জেলা" },
    { id: "farm-stat-3", value: "৯৮%", label: "টেস্ট পাস রেট" },
    { id: "farm-stat-4", value: "৮ ঘণ্টা", label: "ঢাকায় ডেলিভারি" },
  ],
  journey_enabled: true,
  journey_eyebrow: "প্রক্রিয়া",
  journey_title: "তোলা থেকে আপনার রান্নাঘর — ৬টি ধাপ",
  journey_subtitle: "প্রতিটি ধাপে ট্রেসেবিলিটি রাখা হয়, তাই কোনো সমস্যা হলে আমরা ব্যাচ পর্যন্ত পৌঁছাতে পারি।",
  journey: [
    {
      id: "journey-1",
      time: "ভোর ৫:০০",
      title: "মাঠে সংগ্রহ",
      body: "কৃষক নিজ হাতে সবজি তোলেন — পাকা ও কচি বেছে নিয়ে, কোনো রাসায়নিক স্প্রে ছাড়া।",
      icon: "sunrise",
    },
    {
      id: "journey-2",
      time: "সকাল ৭:৩০",
      title: "সংগ্রহ কেন্দ্র",
      body: "ওজন ও গ্রেডিং হয়; প্রতিটি ক্রেটে কৃষকের নাম ও খামারের আইডি ট্যাগ লাগানো হয়।",
      icon: "package",
    },
    {
      id: "journey-3",
      time: "সকাল ৯:০০",
      title: "গুণমান পরীক্ষা",
      body: "প্রতি ব্যাচে পেস্টিসাইড রেসিডিউ ও ফ্রেশনেস টেস্ট। ফেল করলে পুরো ব্যাচ ফেরত।",
      icon: "flask",
    },
    {
      id: "journey-4",
      time: "বেলা ১১:০০",
      title: "কোল্ড-চেইন প্যাকিং",
      body: "৪°C ঠান্ডা ঘরে প্যাকিং, ইনসুলেটেড বক্স ও আইস প্যাকে সিল করা হয়।",
      icon: "snowflake",
    },
    {
      id: "journey-5",
      time: "বিকেল ৩:০০",
      title: "ডেলিভারি রুট",
      body: "ঢাকার ৬টি রুটে রাইডার বের হয়; বাইরের জেলায় কুরিয়ার পার্টনারের কাছে হস্তান্তর।",
      icon: "truck",
    },
    {
      id: "journey-6",
      time: "সন্ধ্যা ৭:০০",
      title: "আপনার দরজায়",
      body: "বক্সে লেবেল — খামারের নাম, তোলার তারিখ, প্যাকিং তারিখ ও ব্যাচ নম্বর।",
      icon: "home",
    },
  ],
  promises_enabled: true,
  promises_eyebrow: "প্রতিশ্রুতি",
  promises_title: "আমাদের চারটি অঙ্গীকার",
  promises: [
    {
      id: "promise-1",
      icon: "shield",
      title: "কোনো ক্ষতিকর কেমিক্যাল নেই",
      body: "প্রতিটি ব্যাচে র‍্যাবিট রেসিডিউ টেস্ট। ফলাফল খারাপ হলে ব্যাচ বাজারে যায় না।",
    },
    {
      id: "promise-2",
      icon: "award",
      title: "কৃষকের ন্যায্য দাম",
      body: "বাজার দরের চেয়ে ২০–৩০% বেশি, সরাসরি মোবাইল ব্যাংকিংয়ে পরিশোধ।",
    },
    {
      id: "promise-3",
      icon: "leaf",
      title: "মাটির স্বাস্থ্য",
      body: "জৈব সার ও ফসল আবর্তন — মাটির উর্বরতা দীর্ঘমেয়াদে টেকসই রাখতে।",
    },
    {
      id: "promise-4",
      icon: "truck",
      title: "কোল্ড-চেইন",
      body: "তোলা থেকে ডেলিভারি পর্যন্ত তাপমাত্রা নিয়ন্ত্রিত, ফ্রেশনেস হার কম।",
    },
  ],
  farmers_enabled: true,
  farmers_eyebrow: "কৃষক পরিচিতি",
  farmers_title: "যাঁদের হাতের ছোঁয়ায় আপনার খাবার",
  farmers_subtitle: "প্রতিটি পণ্যের পেছনে একজন মানুষ আছেন — তাঁর নাম, গ্রাম ও গল্প জানুন।",
  cert_enabled: true,
  cert_eyebrow: "গুণমান ও সার্টিফিকেশন",
  cert_title: "স্বচ্ছতা আমাদের সবচেয়ে বড় সার্টিফিকেট",
  cert_points: [
    "প্রতিটি পণ্যে খামারের নাম, তোলার তারিখ ও ব্যাচ নম্বর সংযুক্ত",
    "প্রতি মাসে স্বাধীন ল্যাবে পেস্টিসাইড রেসিডিউ পরীক্ষা",
    "বাংলাদেশ ফুড সেফটি অথরিটি (BFSA) নির্দেশনা অনুসরণ",
    "কোনো পণ্য ফেরত এলে কৃষক-পর্যন্ত কারণ অনুসন্ধান",
  ],
  cert_badges: ["BFSA নির্দেশনা", "জৈব চাষ অনুশীলন", "কোল্ড-চেইন", "ট্রেসেবল ব্যাচ"],
  cta_enabled: true,
  cta_title: "খামার নিজে দেখতে চান?",
  cta_subtitle: "প্রতি মাসে আমরা গ্রাহকদের নিয়ে খামার ভিজিট আয়োজন করি — যোগ দিতে চাইলে যোগাযোগ করুন।",
  cta_primary_label: "যোগাযোগ",
  cta_primary_href: "/contact",
  cta_secondary_label: "কল করুন",
  cta_show_phone: true,
};

export const defaultAboutPageContent: AboutPageContent = {
  seo_title: "আমাদের সম্পর্কে",
  seo_description:
    "বিশ্বাস এগ্রো — ২০২১ সাল থেকে বাংলাদেশের কৃষকদের কাছ থেকে সরাসরি তাজা ও নিরাপদ খাবার পরিবারের কাছে পৌঁছে দিচ্ছে। আমাদের গল্প, মিশন ও মূল্যবোধ।",
  hero_enabled: true,
  hero_eyebrow: "আমাদের গল্প",
  hero_title: `“${site.taglineBn}”`,
  hero_subtitle:
    "বিশ্বাস এগ্রো শুরু হয়েছিল একটি সহজ প্রশ্ন থেকে — ঢাকায় থাকা আমাদের পরিবারগুলোর কেন তাজা, নিরাপদ সবজি পাওয়া এত কঠিন? সুপারমার্কেটের প্লাস্টিক-মোড়া সবজি, বাজারের অজানা কেমিক্যাল আর মধ্যস্বত্বভোগীর দাপট — এর মধ্যে সত্যিই নিরাপদ খাবার কোথায়?",
  hero_image: REMOTE_IMAGES.vegetables,
  values_enabled: true,
  values_eyebrow: "কেন আমরা",
  values_title: "আমরা কী আলাদা করি",
  values: [
    {
      id: "val-1",
      icon: "leaf",
      title: "বিশুদ্ধতা",
      body: "যদি নিজের পরিবারকে খাওয়াতে না পারি, সেটি আমরা বিক্রি করি না।",
    },
    {
      id: "val-2",
      icon: "heart",
      title: "সততা",
      body: "পণ্যের ঘাটতি থাকলে আগেই জানাই — লুকিয়ে বিক্রি করি না।",
    },
    {
      id: "val-3",
      icon: "users",
      title: "কৃষকের পাশে",
      body: "ন্যায্য দাম, সময়মতো পেমেন্ট এবং কৃষি পরামর্শ — সব একসাথে।",
    },
    {
      id: "val-4",
      icon: "target",
      title: "স্বচ্ছতা",
      body: "প্রতিটি পণ্যের উৎস, তারিখ ও ব্যাচ নম্বর প্রকাশ্যে থাকে।",
    },
  ],
  side_image_enabled: true,
  side_image: REMOTE_IMAGES.farm,
  side_image_alt: "বিশ্বাস এগ্রোর খামার",
  quote_text: "“আমরা বিশ্বাস করি — ভালো খাবার কোনো বিলাসিতা নয়, এটি প্রতিটি পরিবারের অধিকার।”",
  quote_author: "— বিশ্বাস এগ্রো প্রতিষ্ঠাতা",
  timeline_enabled: true,
  timeline_eyebrow: "যাত্রা",
  timeline_title: "আমাদের পথচলা",
  timeline: [
    {
      id: "tl-1",
      year: "২০২১",
      title: "শুরু",
      body: "ঢাকার ধানমন্ডিতে একটি ছোট গুদাম ও ৬ জন কৃষক নিয়ে যাত্রা শুরু।",
    },
    {
      id: "tl-2",
      year: "২০২২",
      title: "১,০০০ পরিবার",
      body: "প্রথম বছরের শেষে ১,০০০ পরিবার নিয়মিত গ্রাহক হয়ে ওঠে। মাসিক প্যাকেজ চালু।",
    },
    {
      id: "tl-3",
      year: "২০২৩",
      title: "ঢাকার বাইরে",
      body: "চট্টগ্রাম, সিলেট ও খুলনায় ডেলিভারি শুরু। কোল্ড-চেইন গুদাম স্থাপন।",
    },
    {
      id: "tl-4",
      year: "২০২৪",
      title: "কৃষক নেটওয়ার্ক",
      body: "২৩০+ কৃষক পরিবার, ১২ জেলা, প্রতি মাসে ৪,০০০+ অর্ডার।",
    },
    {
      id: "tl-5",
      year: "২০২৬",
      title: "আজ",
      body: "সারাদেশে ডেলিভারি, নিজস্ব অ্যাপ ও ট্রেসেবিলিটি সিস্টেম চালু।",
    },
  ],
  stats_enabled: true,
  stats: [
    { id: "about-stat-1", value: "৪,০০০+", label: "মাসিক অর্ডার" },
    { id: "about-stat-2", value: "২,৪০০+", label: "সন্তুষ্ট পরিবার" },
    { id: "about-stat-3", value: "২৩০+", label: "কৃষক পরিবার" },
    { id: "about-stat-4", value: "৪.৯/৫", label: "গড় রেটিং" },
  ],
  cta_enabled: true,
  cta_buttons: [
    { id: "about-cta-1", label: "খামার দেখুন", href: "/farm", style: "primary" },
    { id: "about-cta-2", label: "পণ্য দেখুন", href: "/products", style: "ghost" },
    { id: "about-cta-3", label: "যোগাযোগ", href: "/contact", style: "ghost" },
  ],
};

/* ------------------------------------------------------------- validation */

export function isSafePageHref(raw: string): boolean {
  const v = raw.trim();
  if (!v) return false;
  if (v.startsWith("/") && !v.startsWith("//")) return true;
  if (/^(https?:\/\/|tel:|mailto:)/i.test(v)) return true;
  return false;
}

export function isSafeImageUrl(raw: string): boolean {
  const v = raw.trim();
  if (!v) return true;
  if (v.startsWith("/") && !v.startsWith("//")) return true;
  return /^https?:\/\//i.test(v);
}

const safeHrefSchema = z
  .string()
  .trim()
  .min(1, "লিংক দিন")
  .max(300)
  .refine(isSafePageHref, "নিরাপদ লিংক দিন (/path বা https://)");

const safeImageSchema = z
  .string()
  .trim()
  .max(500)
  .refine(isSafeImageUrl, "নিরাপদ ছবির লিংক দিন");

const iconSchema = z.enum(PAGE_ICON_KEYS).catch("leaf");

const statItemSchema = z.object({
  id: z.string().min(1).max(60),
  value: z.string().trim().min(1, "মান দিন").max(40),
  label: z.string().trim().min(1, "লেবেল দিন").max(80),
});

const journeyItemSchema = z.object({
  id: z.string().min(1).max(60),
  time: z.string().trim().min(1, "সময়/লেবেল দিন").max(40),
  title: z.string().trim().min(1, "শিরোনাম দিন").max(120),
  body: z.string().trim().max(500),
  icon: iconSchema,
});

const iconCardSchema = z.object({
  id: z.string().min(1).max(60),
  title: z.string().trim().min(1, "শিরোনাম দিন").max(120),
  body: z.string().trim().max(500),
  icon: iconSchema,
});

const timelineItemSchema = z.object({
  id: z.string().min(1).max(60),
  year: z.string().trim().min(1, "সাল দিন").max(40),
  title: z.string().trim().min(1, "শিরোনাম দিন").max(120),
  body: z.string().trim().max(500),
});

const ctaButtonSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().trim().min(1, "বাটনের লেখা দিন").max(60),
  href: safeHrefSchema,
  style: z.enum(["primary", "ghost"]),
});

export const farmPageSchema = z.object({
  seo_title: z.string().trim().max(160),
  seo_description: z.string().trim().max(320),
  hero_enabled: z.boolean(),
  hero_eyebrow: z.string().trim().max(80),
  hero_title: z.string().trim().max(200),
  hero_subtitle: z.string().trim().max(800),
  hero_image: safeImageSchema,
  stats_enabled: z.boolean(),
  stats: z.array(statItemSchema).max(12),
  journey_enabled: z.boolean(),
  journey_eyebrow: z.string().trim().max(80),
  journey_title: z.string().trim().max(200),
  journey_subtitle: z.string().trim().max(500),
  journey: z.array(journeyItemSchema).max(20),
  promises_enabled: z.boolean(),
  promises_eyebrow: z.string().trim().max(80),
  promises_title: z.string().trim().max(200),
  promises: z.array(iconCardSchema).max(20),
  farmers_enabled: z.boolean(),
  farmers_eyebrow: z.string().trim().max(80),
  farmers_title: z.string().trim().max(200),
  farmers_subtitle: z.string().trim().max(500),
  cert_enabled: z.boolean(),
  cert_eyebrow: z.string().trim().max(80),
  cert_title: z.string().trim().max(200),
  cert_points: z.array(z.string().trim().min(1).max(300)).max(20),
  cert_badges: z.array(z.string().trim().min(1).max(80)).max(20),
  cta_enabled: z.boolean(),
  cta_title: z.string().trim().max(200),
  cta_subtitle: z.string().trim().max(500),
  cta_primary_label: z.string().trim().max(60),
  cta_primary_href: z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === "" || isSafePageHref(v), "নিরাপদ লিংক দিন"),
  cta_secondary_label: z.string().trim().max(60),
  cta_show_phone: z.boolean(),
});

export const aboutPageSchema = z.object({
  seo_title: z.string().trim().max(160),
  seo_description: z.string().trim().max(320),
  hero_enabled: z.boolean(),
  hero_eyebrow: z.string().trim().max(80),
  hero_title: z.string().trim().max(200),
  hero_subtitle: z.string().trim().max(800),
  hero_image: safeImageSchema,
  values_enabled: z.boolean(),
  values_eyebrow: z.string().trim().max(80),
  values_title: z.string().trim().max(200),
  values: z.array(iconCardSchema).max(20),
  side_image_enabled: z.boolean(),
  side_image: safeImageSchema,
  side_image_alt: z.string().trim().max(160),
  quote_text: z.string().trim().max(500),
  quote_author: z.string().trim().max(120),
  timeline_enabled: z.boolean(),
  timeline_eyebrow: z.string().trim().max(80),
  timeline_title: z.string().trim().max(200),
  timeline: z.array(timelineItemSchema).max(30),
  stats_enabled: z.boolean(),
  stats: z.array(statItemSchema).max(12),
  cta_enabled: z.boolean(),
  cta_buttons: z.array(ctaButtonSchema).max(8),
});

/* ----------------------------------------------------------- normalisers */

function strVal(raw: unknown, fallback: string): string {
  return typeof raw === "string" ? raw : fallback;
}

function boolVal(raw: unknown, fallback: boolean): boolean {
  return typeof raw === "boolean" ? raw : fallback;
}

function iconVal(raw: unknown, fallback: PageIconKey): PageIconKey {
  return typeof raw === "string" && (PAGE_ICON_KEYS as readonly string[]).includes(raw)
    ? (raw as PageIconKey)
    : fallback;
}

function itemId(raw: unknown, prefix: string, index: number): string {
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 60) : `${prefix}-${index + 1}`;
}

export function normalizeFarmPage(raw: Record<string, unknown> | null | undefined): FarmPageContent {
  const r = raw && typeof raw === "object" ? raw : {};
  const d = defaultFarmPageContent;

  const stats = Array.isArray(r.stats)
    ? r.stats
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((x, i) => ({
          id: itemId(x.id, "farm-stat", i),
          value: strVal(x.value, "").trim(),
          label: strVal(x.label, "").trim(),
        }))
        .filter((x) => x.value || x.label)
    : d.stats;

  const journey = Array.isArray(r.journey)
    ? r.journey
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((x, i) => ({
          id: itemId(x.id, "journey", i),
          time: strVal(x.time, "").trim(),
          title: strVal(x.title, "").trim(),
          body: strVal(x.body, "").trim(),
          icon: iconVal(x.icon, "leaf"),
        }))
        .filter((x) => x.time || x.title)
    : d.journey;

  const promises = Array.isArray(r.promises)
    ? r.promises
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((x, i) => ({
          id: itemId(x.id, "promise", i),
          title: strVal(x.title, "").trim(),
          body: strVal(x.body, "").trim(),
          icon: iconVal(x.icon, "shield"),
        }))
        .filter((x) => x.title)
    : d.promises;

  const cert_points = Array.isArray(r.cert_points)
    ? r.cert_points.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean)
    : d.cert_points;

  const cert_badges = Array.isArray(r.cert_badges)
    ? r.cert_badges.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean)
    : d.cert_badges;

  const rawImg = strVal(r.hero_image, d.hero_image);
  const rawCtaHref = strVal(r.cta_primary_href, d.cta_primary_href);

  return {
    seo_title: strVal(r.seo_title, d.seo_title),
    seo_description: strVal(r.seo_description, d.seo_description),
    hero_enabled: boolVal(r.hero_enabled, d.hero_enabled),
    hero_eyebrow: strVal(r.hero_eyebrow, d.hero_eyebrow),
    hero_title: strVal(r.hero_title, d.hero_title),
    hero_subtitle: strVal(r.hero_subtitle, d.hero_subtitle),
    hero_image: isSafeImageUrl(rawImg) ? rawImg : d.hero_image,
    stats_enabled: boolVal(r.stats_enabled, d.stats_enabled),
    stats,
    journey_enabled: boolVal(r.journey_enabled, d.journey_enabled),
    journey_eyebrow: strVal(r.journey_eyebrow, d.journey_eyebrow),
    journey_title: strVal(r.journey_title, d.journey_title),
    journey_subtitle: strVal(r.journey_subtitle, d.journey_subtitle),
    journey,
    promises_enabled: boolVal(r.promises_enabled, d.promises_enabled),
    promises_eyebrow: strVal(r.promises_eyebrow, d.promises_eyebrow),
    promises_title: strVal(r.promises_title, d.promises_title),
    promises,
    farmers_enabled: boolVal(r.farmers_enabled, d.farmers_enabled),
    farmers_eyebrow: strVal(r.farmers_eyebrow, d.farmers_eyebrow),
    farmers_title: strVal(r.farmers_title, d.farmers_title),
    farmers_subtitle: strVal(r.farmers_subtitle, d.farmers_subtitle),
    cert_enabled: boolVal(r.cert_enabled, d.cert_enabled),
    cert_eyebrow: strVal(r.cert_eyebrow, d.cert_eyebrow),
    cert_title: strVal(r.cert_title, d.cert_title),
    cert_points,
    cert_badges,
    cta_enabled: boolVal(r.cta_enabled, d.cta_enabled),
    cta_title: strVal(r.cta_title, d.cta_title),
    cta_subtitle: strVal(r.cta_subtitle, d.cta_subtitle),
    cta_primary_label: strVal(r.cta_primary_label, d.cta_primary_label),
    cta_primary_href: rawCtaHref === "" || isSafePageHref(rawCtaHref) ? rawCtaHref : d.cta_primary_href,
    cta_secondary_label: strVal(r.cta_secondary_label, d.cta_secondary_label),
    cta_show_phone: boolVal(r.cta_show_phone, d.cta_show_phone),
  };
}

export function normalizeAboutPage(raw: Record<string, unknown> | null | undefined): AboutPageContent {
  const r = raw && typeof raw === "object" ? raw : {};
  const d = defaultAboutPageContent;

  const values = Array.isArray(r.values)
    ? r.values
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((x, i) => ({
          id: itemId(x.id, "val", i),
          title: strVal(x.title, "").trim(),
          body: strVal(x.body, "").trim(),
          icon: iconVal(x.icon, "leaf"),
        }))
        .filter((x) => x.title)
    : d.values;

  const timeline = Array.isArray(r.timeline)
    ? r.timeline
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((x, i) => ({
          id: itemId(x.id, "tl", i),
          year: strVal(x.year, "").trim(),
          title: strVal(x.title, "").trim(),
          body: strVal(x.body, "").trim(),
        }))
        .filter((x) => x.year || x.title)
    : d.timeline;

  const stats = Array.isArray(r.stats)
    ? r.stats
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((x, i) => ({
          id: itemId(x.id, "about-stat", i),
          value: strVal(x.value, "").trim(),
          label: strVal(x.label, "").trim(),
        }))
        .filter((x) => x.value || x.label)
    : d.stats;

  const cta_buttons = Array.isArray(r.cta_buttons)
    ? r.cta_buttons
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((x, i): PageCtaButton => {
          const href = strVal(x.href, "").trim();
          return {
            id: itemId(x.id, "about-cta", i),
            label: strVal(x.label, "").trim(),
            href: isSafePageHref(href) ? href : "/",
            style: x.style === "primary" ? "primary" : "ghost",
          };
        })
        .filter((x) => x.label)
    : d.cta_buttons;

  const rawHeroImg = strVal(r.hero_image, d.hero_image);
  const rawSideImg = strVal(r.side_image, d.side_image);

  return {
    seo_title: strVal(r.seo_title, d.seo_title),
    seo_description: strVal(r.seo_description, d.seo_description),
    hero_enabled: boolVal(r.hero_enabled, d.hero_enabled),
    hero_eyebrow: strVal(r.hero_eyebrow, d.hero_eyebrow),
    hero_title: strVal(r.hero_title, d.hero_title),
    hero_subtitle: strVal(r.hero_subtitle, d.hero_subtitle),
    hero_image: isSafeImageUrl(rawHeroImg) ? rawHeroImg : d.hero_image,
    values_enabled: boolVal(r.values_enabled, d.values_enabled),
    values_eyebrow: strVal(r.values_eyebrow, d.values_eyebrow),
    values_title: strVal(r.values_title, d.values_title),
    values,
    side_image_enabled: boolVal(r.side_image_enabled, d.side_image_enabled),
    side_image: isSafeImageUrl(rawSideImg) ? rawSideImg : d.side_image,
    side_image_alt: strVal(r.side_image_alt, d.side_image_alt),
    quote_text: strVal(r.quote_text, d.quote_text),
    quote_author: strVal(r.quote_author, d.quote_author),
    timeline_enabled: boolVal(r.timeline_enabled, d.timeline_enabled),
    timeline_eyebrow: strVal(r.timeline_eyebrow, d.timeline_eyebrow),
    timeline_title: strVal(r.timeline_title, d.timeline_title),
    timeline,
    stats_enabled: boolVal(r.stats_enabled, d.stats_enabled),
    stats,
    cta_enabled: boolVal(r.cta_enabled, d.cta_enabled),
    cta_buttons,
  };
}
