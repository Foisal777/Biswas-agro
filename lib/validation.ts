import { z } from "zod";

/* --------------------------------------------------------------- primitives */
export const bdPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^(\+?88)?01[3-9]\d{8}$/.test(v), "সঠিক মোবাইল নম্বর দিন (যেমন: 01712345678)")
  .transform((v) => {
    const digits = v.replace(/^\+?88/, "");
    return `0${digits.replace(/^0/, "")}`;
  });

export const email = z.string().trim().toLowerCase().email("সঠিক ইমেইল দিন");
export const password = z
  .string()
  .min(8, "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে")
  .max(72, "পাসওয়ার্ড অনেক বড়");

/* ------------------------------------------------------------------- auth */
export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "নাম কমপক্ষে ২ অক্ষর").max(80),
    email: email.optional().or(z.literal("")),
    phone: bdPhone,
    password,
  })
  .refine((d) => Boolean(d.email) || Boolean(d.phone), {
    message: "ইমেইল অথবা মোবাইল নম্বর দিন",
    path: ["email"],
  });

export const loginSchema = z.object({
  identifier: z.string().trim().min(3, "ইমেইল বা মোবাইল নম্বর দিন"),
  password: z.string().min(1, "পাসওয়ার্ড দিন"),
});

export const otpRequestSchema = z.object({ phone: bdPhone });

export const otpVerifySchema = z.object({
  phone: bdPhone,
  code: z.string().trim().regex(/^\d{6}$/, "৬ ডিজিটের কোড দিন"),
  name: z.string().trim().max(80).optional(),
});

/* ----------------------------------------------------------------- orders */
export const cartItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["product", "combo"]).default("product"),
  quantity: z.number().int().min(1).max(99),
  /* The cart keeps the slug next to the id so the server can still resolve a
     line whose row id changed (re-seeded catalogue, merged products). */
  slug: z.string().trim().max(120).optional(),
  name: z.string().trim().max(120).optional(),
});

export const checkoutSchema = z.object({
  customer_name: z.string().trim().min(2, "পুরো নাম দিন").max(80),
  phone: bdPhone,
  email: z.string().trim().email("সঠিক ইমেইল দিন").optional().or(z.literal("")),
  division: z.string().trim().min(1, "বিভাগ নির্বাচন করুন"),
  district: z.string().trim().min(1, "জেলা নির্বাচন করুন"),
  upazila: z.string().trim().min(1, "উপজেলা নির্বাচন করুন"),
  address: z.string().trim().min(8, "সম্পূর্ণ ঠিকানা লিখুন").max(400),
  delivery_note: z.string().trim().max(300).optional().or(z.literal("")),
  /** any active payment_methods.code — the owner manages these from the
   *  admin panel, so the list is open-ended, not a fixed enum. */
  payment_method: z.string().trim().min(2).max(40),
  coupon_code: z.string().trim().max(24).optional().or(z.literal("")),
  /** Wallet credit to apply. The server clamps it to the balance and to the
   *  admin's `wallet_max_percent` — never trusted as-is. */
  wallet_amount: z.coerce.number().min(0).max(1_000_000).optional(),
  items: z.array(cartItemSchema).min(1, "কার্ট খালি"),
  /* Combo-builder receipts. These are opaque server-issued strings — the
     client cannot widen one, and place_order() ignores anything it does not
     find live, unused and owned, so this is only a sanity check on shape. */
  bundles: z.array(z.string().trim().min(8).max(64)).max(12).optional(),
});

/* ------------------------------------------------------- payment submit --- */
/** A customer reports a sent payment on the payment page. The TrxID and
 *  sender number are stored on the order's (or subscription's) `payment_ref`
 *  column — the owner verifies them from the admin panel. Exactly one of
 *  `order_no` / `sub_no` is required. */
export const paymentSubmitSchema = z
  .object({
    order_no: z.string().trim().min(1).max(30).optional(),
    sub_no: z.string().trim().min(1).max(30).optional(),
    preorder_no: z.string().trim().min(1).max(30).optional(),
    trx_id: z.string().trim().min(2, "TrxID দিন").max(60),
    sender_number: z.string().trim().max(30).optional().or(z.literal("")),
    amount: z.number().finite().positive().max(10_000_000).optional(),
  })
  .refine(
    (v) =>
      [Boolean(v.order_no), Boolean(v.sub_no), Boolean(v.preorder_no)].filter(Boolean).length === 1,
    {
      message: "অর্ডার, প্রি-অর্ডার বা সাব নম্বর দিন",
    }
  );

/* ---------------------------------------------------------- subscriptions */
export const subscriptionSchema = z.object({
  package_id: z.string().uuid(),
  customer_name: z.string().trim().min(2, "পুরো নাম দিন").max(80),
  phone: bdPhone,
  division: z.string().trim().min(1, "বিভাগ নির্বাচন করুন"),
  district: z.string().trim().min(1, "জেলা নির্বাচন করুন"),
  upazila: z.string().trim().min(1, "উপজেলা নির্বাচন করুন"),
  address: z.string().trim().min(8, "সম্পূর্ণ ঠিকানা লিখুন").max(400),
  members: z.coerce.number().int().min(1).max(20),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "শুরুর তারিখ দিন"),
  frequency: z.enum(["weekly", "biweekly", "monthly"]),
  /* Chosen at application so the customer pays through that method before an
     admin activates the subscription. Optional only when no payment method
     is configured in the admin panel. */
  payment_method: z.string().trim().min(1).max(40).optional(),
});

/* --------------------------------------------------------------- reviews */
export const reviewSchema = z.object({
  product_id: z.string().uuid(),
  name_bn: z.string().trim().min(2, "নাম দিন").max(60),
  location_bn: z.string().trim().max(60).optional().or(z.literal("")),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(5, "আপনার মতামত লিখুন").max(600),
});

/* ------------------------------------------------------------- marketing */
export const newsletterSchema = z.object({ email });
export const contactSchema = z.object({
  name: z.string().trim().min(2, "নাম দিন").max(80),
  email: email.optional().or(z.literal("")),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  message: z.string().trim().min(5, "বার্তা লিখুন").max(1200),
});

/* ----------------------------------------------------------------- admin */
export const adminLoginSchema = z.object({
  email: z.string().trim().min(3, "ইমেইল দিন"),
  password: z.string().min(1, "পাসওয়ার্ড দিন"),
});

export const productSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, "slug: শুধু ছোট হাতের ইংরেজি অক্ষর, সংখ্যা ও হাইফেন"),
  category_id: z.string().uuid("ক্যাটাগরি নির্বাচন করুন"),
  name_bn: z.string().trim().min(2, "বাংলা নাম দিন"),
  name_en: z.string().trim().min(2, "English name required"),
  description_bn: z.string().trim().max(2000).optional().or(z.literal("")),
  unit: z.string().trim().min(1).default("কেজি"),
  unit_en: z.string().trim().default("kg"),
  price: z.coerce.number().min(0, "দাম ০ এর কম নয়"),
  compare_price: z.coerce.number().min(0).optional().nullable(),
  stock: z.coerce.number().int().min(0),
  image: z.string().trim().optional().or(z.literal("")),
  seller_id: z.string().uuid("সঠিক সেলার নির্বাচন করুন").optional().nullable().or(z.literal("")),
  farm_id: z.string().uuid("সঠিক খামার নির্বাচন করুন").optional().nullable().or(z.literal("")),
  farm_source_bn: z.string().trim().max(160).optional().or(z.literal("")),
  harvest_date: z.string().optional().or(z.literal("")),
  badge_bn: z.string().trim().max(28).optional().or(z.literal("")),
  is_featured: z.coerce.boolean().default(false),
  is_active: z.coerce.boolean().default(true),
  is_preorder: z.coerce.boolean().default(false),
  preorder_note_bn: z.string().trim().max(160).optional().or(z.literal("")),
  preorder_available_from: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "সঠিক তারিখ দিন (YYYY-MM-DD)")
    .optional()
    .or(z.literal("")),
});

export const farmTypeEnum = z.enum(["vegetables", "fruits", "dairy", "poultry", "fish"]);

export const sellerApplySchema = z.object({
  name_bn: z.string().trim().min(3, "খামার বা ব্যবসার নাম দিন").max(120),
  farm_name_en: z.string().trim().max(120).optional().or(z.literal("")),
  owner_name_bn: z.string().trim().max(120).optional().or(z.literal("")),
  farm_type: farmTypeEnum.optional(),
  phone: bdPhone,
  email: email.optional().or(z.literal("")),
  nid: z.string().trim().regex(/^\d{10,17}$/, "NID নম্বর ১০–১৭ ডিজিট").optional().or(z.literal("")),
  farm_address_bn: z.string().trim().min(8, "ঠিকানা বিস্তারিত লিখুন").max(240),
  division: z.string().trim().min(2),
  district: z.string().trim().min(2),
  upazila: z.string().trim().max(80).optional().or(z.literal("")),
  farm_description_bn: z.string().trim().max(1000).optional().or(z.literal("")),
  established_year: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? null : v),
    z.coerce.number().int().min(1900).max(2100).nullable().optional()
  ),
  product_types: z.array(z.string().trim()).min(1, "কমপক্ষে একটি পণ্যের ধরন বেছে নিন").max(12),
  payout_method: z.enum(["bkash", "nagad", "bank"]).default("bkash"),
  payout_number: z.string().trim().min(6, "পেমেন্ট নম্বর দিন").max(40),
  bank_name: z.string().trim().max(80).optional().or(z.literal("")),
  bank_account: z.string().trim().max(40).optional().or(z.literal("")),
});

export const sellerFarmSchema = z.object({
  id: z.string().uuid().optional(),
  name_bn: z.string().trim().min(2, "খামারের নাম দিন").max(120),
  name_en: z.string().trim().max(120).optional().or(z.literal("")),
  type: farmTypeEnum.default("vegetables"),
  owner_name_bn: z.string().trim().min(2, "খামারির নাম দিন").max(120),
  owner_phone: bdPhone,
  division: z.string().trim().min(2, "বিভাগ নির্বাচন করুন").max(60),
  district: z.string().trim().min(2, "জেলা নির্বাচন করুন").max(60),
  upazila: z.string().trim().max(80).optional().or(z.literal("")),
  address_bn: z.string().trim().min(4, "ঠিকানা লিখুন").max(240),
  description_bn: z.string().trim().max(1000).optional().or(z.literal("")),
  established_year: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? null : v),
    z.coerce.number().int().min(1900).max(2100).nullable().optional()
  ),
  cover: z.string().trim().max(600).optional().or(z.literal("")),
});

/* ==========================================================================
   Create vs. PATCH — why the defaults live in their own object
   --------------------------------------------------------------------------
   Zod 4 keeps a `ZodDefault` when a schema is `.partial()`-ed:

     const s = z.object({ unit: z.string().default("কেজি"), price: z.number() });
     s.partial().parse({ price: 90 })   // → { unit: "কেজি", price: 90 }   ← BAD

   So every PATCH built as `createSchema.partial()` quietly re-sent every
   defaulted field. A seller changing a price also reset the unit to কেজি; an
   admin renaming a payment method reset its code, limits, flags and sort
   order; correcting an address label un-defaulted the customer's address.

   The fix used by all three PATCH-able resources below is the same: the fields
   are declared ONCE without `.default()`, the create schema adds the defaults
   on top, and the patch schema is `.partial()` of the bare fields. A key the
   caller did not send is then simply not in the output.
   ========================================================================== */

const sellerProductFields = {
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .max(80)
    .regex(/^([a-z0-9-]+)?$/, "slug: শুধু ছোট হাতের ইংরেজি অক্ষর, সংখ্যা ও হাইফেন")
    .optional()
    .or(z.literal("")),
  category_id: z.string().uuid("ক্যাটাগরি নির্বাচন করুন"),
  farm_id: z.string().uuid().nullable().optional().or(z.literal("")),
  farm_source_bn: z.string().trim().max(160).optional().or(z.literal("")),
  harvest_date: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "সঠিক তারিখ দিন (YYYY-MM-DD)")
    .optional()
    .or(z.literal("")),
  badge_bn: z.string().trim().max(28).optional().or(z.literal("")),
  name_bn: z.string().trim().min(2, "বাংলা নাম দিন").max(120),
  name_en: z.string().trim().min(2).max(120),
  description_bn: z.string().trim().max(2000).optional().or(z.literal("")),
  unit: z.string().trim().min(1),
  unit_en: z.string().trim(),
  price: z.coerce.number().min(1, "দাম দিন"),
  compare_price: z.coerce.number().min(0).optional().nullable(),
  stock: z.coerce.number().int().min(0),
  image: z.string().trim().optional().or(z.literal("")),
  /** full gallery; [0] is the cover. Sellers upload these from their device. */
  images: z.array(z.string().trim().min(1).max(600)).max(6).optional(),
  weight_grams: z.coerce.number().int().min(0).optional().nullable(),
  is_active: z.coerce.boolean().optional(),
  is_preorder: z.coerce.boolean().optional(),
  preorder_note_bn: z.string().trim().max(160).optional().or(z.literal("")),
  preorder_available_from: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "সঠিক তারিখ দিন (YYYY-MM-DD)")
    .optional()
    .or(z.literal("")),
};

export const sellerProductSchema = z.object({
  ...sellerProductFields,
  /** A new product needs a unit; only the CREATE path may assume one. */
  unit: sellerProductFields.unit.default("কেজি"),
  unit_en: sellerProductFields.unit_en.default("kg"),
});

/** PATCH /api/sellers/products — only the keys the seller actually sent. */
export const sellerProductPatchSchema = z.object(sellerProductFields).partial();

export const preOrderCreateSchema = z.object({
  product_id: z.string().uuid("সঠিক পণ্য নির্বাচন করুন"),
  quantity: z.coerce.number().int().min(1, "পরিমাণ কমপক্ষে ১").max(999, "সর্বোচ্চ ৯৯৯"),
  preferred_date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "পছন্দের তারিখ নির্বাচন করুন"),
  preferred_slot: z.enum(["morning", "afternoon", "evening", "any"]).default("any"),
  customer_name: z.string().trim().min(2, "আপনার নাম দিন").max(100),
  phone: bdPhone,
  email: email.optional().or(z.literal("")),
  address: z.string().trim().min(6, "ডেলিভারি ঠিকানা বিস্তারিত লিখুন").max(300),
  note: z.string().trim().max(400).optional().or(z.literal("")),
  payment_method: z.string().trim().min(2, "পেমেন্ট মাধ্যম নির্বাচন করুন").max(40).default("cod"),
});

export const preOrderUpdateSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "confirmed", "preparing", "ready", "delivered", "cancelled"]).optional(),
  payment_status: z.enum(["pending", "paid", "failed", "refunded"]).optional(),
  admin_note: z.string().trim().max(500).optional().or(z.literal("")),
  preferred_date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "সঠিক তারিখ দিন")
    .optional(),
  action: z.enum(["reject_payment", "reset_payment_attempts"]).optional(),
  reject_reason: z.string().trim().max(300).optional(),
});

export const categorySchema = z.object({
  id: z.string().uuid().optional(),
  slug: z.string().trim().min(2).regex(/^[a-z0-9-]+$/, "slug: ইংরেজি অক্ষর/হাইফেন"),
  name_bn: z.string().trim().min(2, "বাংলা নাম দিন"),
  name_en: z.string().trim().min(2),
  description_bn: z.string().trim().max(400).optional().or(z.literal("")),
  icon: z.string().trim().max(600).optional().nullable().or(z.literal("")).default("leaf"),
  image: z.string().trim().max(600).optional().nullable().or(z.literal("")),
  banner: z.string().trim().max(600).optional().nullable().or(z.literal("")),
  sort_order: z.coerce.number().int().default(0),
  is_active: z.coerce.boolean().default(true),
});

/**
 * Coupons — every knob is admin-editable:
 *   usage_limit     how many USERS may redeem the code in total (null = ∞)
 *   per_user_limit  how many times ONE account may use it (default 1)
 *   audience        all = anybody · assigned = only listed accounts
 *                   influencer = the influencer + the accounts they hand it to
 */
export const couponSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(3)
    .max(24)
    .regex(/^[A-Z0-9]+$/, "কুপন কোড: শুধু A-Z ও 0-9"),
  description_bn: z.string().trim().max(160).optional().or(z.literal("")),
  type: z.enum(["percent", "fixed"]),
  value: z.coerce.number().min(0),
  min_order: z.coerce.number().min(0).default(0),
  max_discount: z.coerce.number().min(0).optional().nullable(),
  usage_limit: z.coerce.number().int().min(0).optional().nullable(),
  per_user_limit: z.coerce.number().int().min(0).max(100).default(1),
  starts_at: z.string().optional().or(z.literal("")),
  expires_at: z.string().optional().or(z.literal("")),
  is_active: z.coerce.boolean().default(true),
  audience: z.enum(["all", "assigned", "influencer"]).default("all"),
  /* A UUID from an older client, or a phone/email the API resolves. */
  funder_user_id: z.string().trim().max(120).optional().nullable().or(z.literal("")),
  funder_note: z.string().trim().max(120).optional().or(z.literal("")),
  /* The accounts this code is handed to (audience = assigned/influencer).
     Each entry is a phone or an email — the API resolves it to a profile id,
     so the admin never has to hunt for a UUID. */
  audience_contacts: z.array(z.string().trim().min(5)).max(500).optional(),
});

/** Wallet adjustment made by an admin from the panel. */
export const walletAdjustSchema = z.object({
  user_id: z.string().uuid(),
  amount: z.coerce.number().refine((n) => n !== 0, "শূন্য নয় এমন অঙ্ক দিন"),
  note_bn: z.string().trim().max(160).optional().or(z.literal("")),
});

/** Referral + wallet settings (site_settings key = 'referral'). */
export const referralSettingsSchema = z.object({
  enabled: z.coerce.boolean().default(true),
  commission_percent: z.coerce.number().min(0).max(50).default(5),
  wallet_max_percent: z.coerce.number().min(0).max(100).default(30),
  credit_on: z.enum(["delivered", "paid"]).default("delivered"),
  min_order: z.coerce.number().min(0).default(300),
  /** subtotal = product value · paid = what the customer actually paid */
  commission_base: z.enum(["subtotal", "paid"]).default("subtotal"),
});

export const blogSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z.string().trim().min(2).regex(/^[a-z0-9-]+$/, "slug: ইংরেজি অক্ষর/হাইফেন"),
  title_bn: z.string().trim().min(4, "শিরোনাম দিন"),
  excerpt_bn: z.string().trim().max(300).optional().or(z.literal("")),
  content_bn: z.string().trim().min(20, "লেখার বিষয়বস্তু দিন"),
  cover: z.string().trim().optional().or(z.literal("")),
  author_bn: z.string().trim().default("বিশ্বাস এগ্রো টিম"),
  tag_bn: z.string().trim().default("স্বাস্থ্য টিপস"),
  read_minutes: z.coerce.number().int().min(1).max(60).default(4),
  is_active: z.coerce.boolean().default(true),
});

export const deliveryZoneSchema = z.object({
  id: z.string().uuid().optional(),
  district: z.string().trim().min(2),
  division: z.string().trim().min(2),
  scope: z.enum(["inside_dhaka", "outside_dhaka"]),
  charge: z.coerce.number().min(0),
  free_over: z.coerce.number().min(0).optional().nullable(),
  eta_days: z.string().trim().default("২-৩ দিন"),
  is_active: z.coerce.boolean().default(true),
});

export const orderStatusSchema = z.object({
  status: z.enum(["received", "packing", "shipped", "delivered", "cancelled"]),
  payment_status: z.enum(["pending", "paid", "failed", "refunded"]).optional(),
});

export const bannerSchema = z.object({
  id: z.string().uuid().optional(),
  title_bn: z.string().trim().min(2, "শিরোনাম দিন"),
  subtitle_bn: z.string().trim().max(300).optional().or(z.literal("")),
  image: z.string().trim().optional().or(z.literal("")),
  link: z.string().trim().default("/products"),
  placement: z.string().trim().default("home_hero"),
  is_active: z.coerce.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
});

/* ==========================================================================
   Payment methods (admin-managed receiving methods) + editable content
   ========================================================================== */

/** Fields of a payment method, WITHOUT the create-only defaults — see the
 *  create-vs-PATCH note above `sellerProductFields`. */
const paymentMethodFields = {
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "কোড দিন (যেমন bkash)")
    .max(30)
    .regex(/^[a-z0-9-]+$/, "কোডে শুধু ছোট হাতের ইংরেজি অক্ষর, সংখ্যা ও হাইফেন"),
  name_bn: z.string().trim().min(2, "বাংলা নাম দিন").max(80),
  name_en: z.string().trim().max(80).optional().or(z.literal("")),
  kind: z.enum(["mfs", "bank", "cod", "gateway", "other"]),
  logo_url: z.string().trim().max(400).optional().or(z.literal("")),
  account_type: z.enum(["personal", "agent", "merchant", "account"]).optional().nullable(),
  account_number: z.string().trim().max(60).optional().or(z.literal("")),
  account_name: z.string().trim().max(120).optional().or(z.literal("")),
  bank_name: z.string().trim().max(120).optional().or(z.literal("")),
  branch_name: z.string().trim().max(120).optional().or(z.literal("")),
  routing_number: z.string().trim().max(60).optional().or(z.literal("")),
  instruction_bn: z.string().trim().max(600).optional().or(z.literal("")),
  min_amount: z.coerce.number().min(0),
  max_amount: z.coerce.number().min(0).optional().nullable(),
  trx_pattern: z
    .string()
    .trim()
    .max(120)
    .optional()
    .or(z.literal(""))
    .refine((v) => {
      if (!v) return true;
      try {
        new RegExp(v);
        return true;
      } catch {
        return false;
      }
    }, "রেগুলার এক্সপ্রেশনটি সঠিক নয়"),
  requires_trx: z.coerce.boolean(),
  requires_sender: z.coerce.boolean(),
  is_active: z.coerce.boolean(),
  /** Footer/checkout tile visibility — false keeps the logo off the payment
   *  row while the method still accepts orders. */
  show_on_checkout: z.coerce.boolean(),
  sort_order: z.coerce.number().int(),
};

export const paymentMethodSchema = z.object({
  ...paymentMethodFields,
  kind: paymentMethodFields.kind.default("mfs"),
  min_amount: paymentMethodFields.min_amount.default(1),
  requires_trx: paymentMethodFields.requires_trx.default(true),
  requires_sender: paymentMethodFields.requires_sender.default(true),
  is_active: paymentMethodFields.is_active.default(true),
  show_on_checkout: paymentMethodFields.show_on_checkout.default(true),
  sort_order: paymentMethodFields.sort_order.default(0),
});

/** PATCH /api/foisal/payment-methods — renaming a method must not also reset
 *  its code, limits, flags or footer position. */
export const paymentMethodPatchSchema = z.object(paymentMethodFields).partial();

/* ---------------------------------------------------------------- addresses
   The customer's address book (checkout "save this address", and the account
   page that edits it). `label` and `is_default` are conveniences on CREATE
   only: a PATCH that fixes the house number must not rename the address back
   to "বাসা" or drop its default flag. */
const addressFields = {
  label: z.string().trim().max(30),
  full_name: z.string().trim().min(2).max(80),
  phone: bdPhone,
  division: z.string().trim().min(1),
  district: z.string().trim().min(1),
  upazila: z.string().trim().min(1),
  address: z.string().trim().min(8).max(400),
  is_default: z.coerce.boolean(),
};

export const addressSchema = z.object({
  ...addressFields,
  label: addressFields.label.default("বাসা"),
  is_default: addressFields.is_default.default(false),
});

/** PATCH /api/addresses — only the fields the customer actually corrected. */
export const addressPatchSchema = z.object(addressFields).partial();

export const socialLinkSchema = z.object({
  id: z.string().uuid().optional(),
  platform: z.string().trim().min(2).max(30),
  label_bn: z.string().trim().max(60).optional().or(z.literal("")),
  url: z
    .string()
    .trim()
    .min(8, "লিংক দিন")
    .max(400)
    .refine((v) => /^(https?:\/\/|mailto:|tel:|\/)/i.test(v), "লিংক https:// দিয়ে শুরু হতে হবে"),
  icon: z.string().trim().max(40).optional().or(z.literal("")),
  color: z.string().trim().max(30).optional().or(z.literal("")),
  sort_order: z.coerce.number().int().default(0),
  is_active: z.coerce.boolean().default(true),
  show_header: z.coerce.boolean().default(false),
  show_footer: z.coerce.boolean().default(true),
  show_contact: z.coerce.boolean().default(true),
});

export const heroSlideSchema = z.object({
  id: z.string().uuid().optional(),
  title_bn: z.string().trim().min(2, "শিরোনাম দিন").max(120),
  subtitle_bn: z.string().trim().max(300).optional().or(z.literal("")),
  image_url: z.string().trim().max(400).optional().or(z.literal("")),
  image_mobile_url: z.string().trim().max(400).optional().or(z.literal("")),
  video_url: z.string().trim().max(400).optional().or(z.literal("")),
  alt_bn: z.string().trim().max(160).optional().or(z.literal("")),
  cta_label_bn: z.string().trim().max(40).optional().or(z.literal("")),
  cta_href: z.string().trim().max(300).optional().or(z.literal("")),
  secondary_label_bn: z.string().trim().max(40).optional().or(z.literal("")),
  secondary_href: z.string().trim().max(300).optional().or(z.literal("")),
  text_position: z.enum(["left", "center", "right"]).default("left"),
  text_tone: z.enum(["light", "dark"]).default("light"),
  overlay_opacity: z.coerce.number().int().min(0).max(90).default(45),
  starts_at: z.string().trim().optional().or(z.literal("")),
  ends_at: z.string().trim().optional().or(z.literal("")),
  sort_order: z.coerce.number().int().default(0),
  is_active: z.coerce.boolean().default(true),
});

export const homepageSectionSchema = z.object({
  id: z.string().uuid(),
  is_visible: z.coerce.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
  config: z.record(z.string(), z.unknown()).default({}),
});

/** Body of PUT /api/foisal/homepage-sections — one save for the whole order. */
export const homepageLayoutSchema = z.object({
  sections: z
    .array(
      z.object({
        id: z.string().min(1),
        is_visible: z.coerce.boolean(),
        sort_order: z.coerce.number().int(),
        config: z.record(z.string(), z.unknown()).optional(),
      })
    )
    .min(1)
    .max(40),
});

/** Flatten a ZodError into { field: message }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
