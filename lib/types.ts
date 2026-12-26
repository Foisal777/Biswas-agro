export type Category = {
  id: string;
  slug: string;
  name_bn: string;
  name_en: string;
  description_bn: string | null;
  icon: string | null;
  image: string | null;
  banner?: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
};

export type Product = {
  id: string;
  slug: string;
  category_id: string | null;
  seller_id?: string | null;
  farm_id?: string | null;
  name_bn: string;
  name_en: string;
  description_bn: string | null;
  unit: string;
  unit_en: string | null;
  price: number;
  compare_price: number | null;
  stock: number;
  image: string | null;
  images: string[] | null;
  farm_source_bn: string | null;
  harvest_date: string | null;
  badge_bn: string | null;
  rating: number;
  review_count: number;
  is_featured: boolean;
  is_active: boolean;
  approval_status?: string | null;
  is_preorder?: boolean;
  preorder_note_bn?: string | null;
  preorder_available_from?: string | null;
  created_at: string;
  updated_at: string | null;
};

export type CardProduct = Pick<
  Product,
  | "id"
  | "slug"
  | "name_bn"
  | "name_en"
  | "unit"
  | "unit_en"
  | "price"
  | "compare_price"
  | "stock"
  | "image"
  | "farm_source_bn"
  | "badge_bn"
  | "rating"
  | "review_count"
  | "is_preorder"
  | "preorder_note_bn"
  | "preorder_available_from"
>;

/** Strip server-only fields before serializing product cards across RSC boundary. */
export function toCardProduct(p: Product): CardProduct {
  return {
    id: p.id,
    slug: p.slug,
    name_bn: p.name_bn,
    name_en: p.name_en,
    unit: p.unit,
    unit_en: p.unit_en,
    price: p.price,
    compare_price: p.compare_price,
    stock: p.stock,
    image: p.image,
    farm_source_bn: p.farm_source_bn,
    badge_bn: p.badge_bn,
    rating: p.rating,
    review_count: p.review_count,
    is_preorder: Boolean(p.is_preorder),
    preorder_note_bn: p.preorder_note_bn ?? null,
    preorder_available_from: p.preorder_available_from ?? null,
  };
}

export type PreOrderSlot = "morning" | "afternoon" | "evening" | "any";
export type PreOrderStatus = "pending" | "confirmed" | "preparing" | "ready" | "delivered" | "cancelled";

export type PreOrder = {
  id: string;
  preorder_no: string;
  user_id: string | null;
  product_id: string | null;
  seller_id: string | null;
  product_slug: string;
  product_name_bn: string;
  product_name_en: string;
  product_image: string | null;
  unit: string;
  unit_price: number;
  quantity: number;
  total: number;
  preferred_date: string;
  preferred_day: string;
  preferred_slot: PreOrderSlot;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  address: string;
  note: string | null;
  status: PreOrderStatus;
  admin_note: string | null;
  payment_method: string;
  payment_status: "pending" | "paid" | "failed" | "refunded";
  payment_ref: string | null;
  payment_reject_count?: number;
  payment_reject_reason?: string | null;
  payment_reject_history?: PaymentRejectEntry[] | null;
  created_at: string;
  updated_at: string;
};

export type ComboContent = { name: string; qty: string };

export type Combo = {
  id: string;
  slug: string;
  name_bn: string;
  name_en: string | null;
  description_bn: string | null;
  kind: "daily" | "weekly" | "monthly";
  price: number;
  original_price: number | null;
  contents: ComboContent[];
  image: string | null;
  is_active: boolean;
  sort_order: number;
};

export type Package = {
  id: string;
  slug: string;
  name_bn: string;
  name_en: string | null;
  members_label: string;
  members_min: number;
  members_max: number;
  price_monthly: number;
  saving_label: string | null;
  features: string[];
  image: string | null;
  is_popular: boolean;
  is_active: boolean;
  sort_order: number;
};

export type DeliveryZone = {
  id: string;
  district: string;
  district_en: string | null;
  division: string;
  scope: "inside_dhaka" | "outside_dhaka";
  charge: number;
  free_over: number | null;
  eta_days: string;
  is_active: boolean;
};

export type Coupon = {
  id: string;
  code: string;
  type: "percent" | "fixed";
  value: number;
  min_order: number;
  max_discount: number | null;
  usage_limit: number | null;
  used_count: number;
  /** Migration 25 — how many times ONE account may use this code. */
  per_user_limit?: number;
  /** `all` = anybody; `assigned`/`influencer` = only the listed accounts. */
  audience?: "all" | "assigned" | "influencer";
  /** The influencer this code belongs to (informational). */
  funder_user_id?: string | null;
  starts_at?: string | null;
  description_bn?: string | null;
  expires_at: string | null;
  is_active: boolean;
};

export type OrderStatus = "received" | "packing" | "shipped" | "delivered" | "cancelled";
/** Any admin-managed method code from the payment_methods table. The owner can
 *  add bKash, Nagad, Rocket, Upay, a bank account or any custom code, so the
 *  type is an open string, not a fixed union. */
export type PaymentMethod = string;
export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

export type OrderItem = {
  id: string;
  order_id: string;
  product_id: string | null;
  name_bn: string;
  unit: string | null;
  price: number;
  quantity: number;
  image: string | null;
};

export type PaymentRejectEntry = {
  ref: string | null;
  reason: string;
  rejected_at: string;
  rejected_by?: string | null;
};

export type Order = {
  id: string;
  order_no: string;
  user_id: string | null;
  customer_name: string;
  phone: string;
  email: string | null;
  division: string;
  district: string;
  upazila: string;
  address: string;
  delivery_note: string | null;
  subtotal: number;
  delivery_charge: number;
  discount: number;
  /** Combo-builder tier discount, computed server-side in place_order() (section 62). */
  bundle_discount?: number;
  /** 0 / 5 / 8 — which tier was applied, for the invoice line. */
  bundle_percent?: number;
  /** Taka paid from the referral wallet (migration 25). */
  wallet_used?: number;
  total: number;
  coupon_code: string | null;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_ref: string | null;
  payment_reject_count?: number;
  payment_reject_reason?: string | null;
  payment_reject_history?: PaymentRejectEntry[] | null;
  status: OrderStatus;
  cancel_reason?: string | null;
  /* ---- manual refund (section 62) -------------------------------------
     'pending' = the customer's money came back out-of-band and nobody has sent
     it yet. 'done' = an admin transferred it by bKash/Nagad/bank and recorded
     the TrxID. There is no automatic reversal anywhere in this app. */
  refund_status?: "pending" | "done" | null;
  refund_amount?: number | null;
  refund_method?: string | null;
  refund_trx_id?: string | null;
  refunded_at?: string | null;
  refunded_by?: string | null;
  admin_note?: string | null;
  /** set when the courier hands the box over — printed on the timeline */
  delivered_at?: string | null;
  /** human copy seeded per district ("আজকের মধ্যে", "২–৩ দিন") */
  eta_days?: string | null;
  created_at: string;
  updated_at: string | null;
  order_items?: OrderItem[];
};

/* ==========================================================================
   Payment methods — admin-managed receiving methods
   --------------------------------------------------------------------------
   `PaymentMethod` above is the open string stored in `orders.payment_method`;
   `PaymentMethodRow` is the admin-managed table behind it. The owner adds,
   edits and deletes methods from the admin panel, and every code they define
   is valid in the orders table.
   ========================================================================== */

export type PaymentMethodKind = "mfs" | "bank" | "cod" | "gateway" | "other";
export type PaymentAccountType = "personal" | "agent" | "merchant" | "account";

export type PaymentMethodRow = {
  id: string;
  code: string;
  name_bn: string;
  name_en: string | null;
  kind: PaymentMethodKind;
  logo_url: string | null;
  account_type: PaymentAccountType | null;
  account_number: string | null;
  account_name: string | null;
  bank_name: string | null;
  branch_name: string | null;
  routing_number: string | null;
  instruction_bn: string | null;
  min_amount: number;
  max_amount: number | null;
  trx_pattern: string | null;
  requires_trx: boolean;
  requires_sender: boolean;
  is_active: boolean;
  /** Footer/checkout tile: false keeps the logo out of the payment row while
   *  the method still accepts orders. */
  show_on_checkout: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

/** Everything the storefront needs to render "send money to this number". */
export type PublicPaymentMethod = Pick<
  PaymentMethodRow,
  | "id"
  | "code"
  | "name_bn"
  | "name_en"
  | "kind"
  | "logo_url"
  | "account_type"
  | "account_number"
  | "account_name"
  | "bank_name"
  | "branch_name"
  | "instruction_bn"
  | "min_amount"
  | "max_amount"
  | "requires_trx"
  | "requires_sender"
  | "show_on_checkout"
>;

/* The manual-payment tables (payments, payment_logs) were removed in the
   payment-system rebuild: orders now record only `payment_method` +
   `payment_status`, and the owner marks orders paid from the admin panel. */

/* ------------------------------------------------------------ site content */

export type SocialLink = {
  id: string;
  platform: string;
  label_bn: string | null;
  url: string;
  icon: string | null;
  color: string | null;
  sort_order: number;
  is_active: boolean;
  show_header: boolean;
  show_footer: boolean;
  show_contact: boolean;
  created_at: string;
};

export type HeroSlide = {
  id: string;
  title_bn: string;
  subtitle_bn: string | null;
  image_url: string | null;
  image_mobile_url: string | null;
  video_url: string | null;
  alt_bn: string | null;
  cta_label_bn: string | null;
  cta_href: string | null;
  secondary_label_bn: string | null;
  secondary_href: string | null;
  text_position: "left" | "center" | "right";
  text_tone: "light" | "dark";
  overlay_opacity: number;
  starts_at: string | null;
  ends_at: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
};

export type HomepageSection = {
  id: string;
  key: string;
  label_bn: string;
  is_visible: boolean;
  sort_order: number;
  config: Record<string, unknown>;
  updated_at: string | null;
};

export type Subscription = {
  id: string;
  sub_no: string;
  user_id: string | null;
  package_id: string | null;
  package_name: string;
  customer_name: string;
  phone: string;
  division: string;
  district: string;
  upazila: string;
  address: string;
  members: number;
  start_date: string;
  frequency: "weekly" | "biweekly" | "monthly";
  price_monthly: number;
  status: "pending" | "active" | "paused" | "cancelled";
  paused_until: string | null;
  /** set when the subscription is cancelled from the panel or by the customer */
  cancelled_at?: string | null;
  /** payment method code chosen at application (bkash, nagad, …) */
  payment_method?: string | null;
  /** TrxID the customer submitted after paying */
  payment_ref?: string | null;
  /** sender (customer's) number from the payment */
  payment_sender?: string | null;
  payment_submitted_at?: string | null;
  created_at: string;
};

export type Review = {
  id: string;
  product_id: string | null;
  user_id: string | null;
  name_bn: string;
  location_bn: string | null;
  rating: number;
  comment: string;
  is_approved: boolean;
  created_at: string;
};

/* ------------------------------------------------------- reviews (0005) */

export type ReviewStatus = "published" | "hidden";

/** A single verified-purchase review of one product inside one order. */
export type OrderReview = {
  id: string;
  order_id: string;
  sub_order_id: string | null;
  product_id: string;
  seller_id: string | null;
  user_id: string;
  rating: number;
  seller_rating: number | null;
  title_bn: string | null;
  comment: string | null;
  photos: string[];
  tags: string[];
  is_verified_purchase: boolean;
  status: ReviewStatus;
  hidden_reason: string | null;
  seller_reply: string | null;
  seller_replied_at: string | null;
  created_at: string;
  updated_at: string;
  edited_at: string | null;
};

/** Review row joined with the display fields the product page needs. */
export type ReviewWithProfile = OrderReview & {
  products: { name_bn: string; slug: string; image: string | null } | null;
  sellers: { name_bn: string; slug: string } | null;
  reviewer: { full_name: string | null; avatar_url: string | null } | null;
};

export type RatingBreakdown = {
  total: number;
  r5: number;
  r4: number;
  r3: number;
  r2: number;
  r1: number;
  avg_rating: number;
};

export type ReviewSort = "newest" | "highest" | "lowest";

export type ProblemType = "spoiled" | "short_weight" | "wrong_item" | "late" | "other";
export type Resolution = "refund" | "replacement" | "inform";
export type ComplaintStatus = "open" | "in_review" | "resolved" | "rejected";

export type Complaint = {
  id: string;
  ticket_no: string;
  order_id: string;
  sub_order_id: string | null;
  order_item_id: string | null;
  product_id: string | null;
  seller_id: string | null;
  user_id: string;
  problem_type: ProblemType;
  description: string;
  photos: string[];
  preferred_resolution: Resolution;
  status: ComplaintStatus;
  /** what was actually granted once resolved */
  resolution: Resolution | "none" | null;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ComplaintMessage = {
  id: string;
  complaint_id: string;
  author_role: "customer" | "seller" | "admin";
  author_id: string | null;
  body: string;
  is_internal: boolean;
  created_at: string;
};

export type SupplierQuality = {
  seller_id: string;
  slug: string;
  name_bn: string;
  status: SellerStatus;
  review_count: number;
  avg_rating: number;
  avg_seller_rating: number;
  low_rating_count: number;
  complaint_count: number;
  resolved_count: number;
  sub_order_count: number;
  delivered_count: number;
  complaint_rate: number;
  on_time_rate: number;
  quality_score: number;
};

export type ReviewTag = {
  slug: string;
  label_bn: string;
  label_en: string;
  sentiment: "positive" | "negative";
  sort_order: number;
};

export type BlogPost = {
  id: string;
  slug: string;
  title_bn: string;
  excerpt_bn: string | null;
  content_bn: string;
  /* Optional English copy, written by the owner in the panel. Anything left
     empty falls back to the Bangla text (see components/blog/localized-blog). */
  title_en?: string | null;
  excerpt_en?: string | null;
  content_en?: string | null;
  tag_en?: string | null;
  cover: string | null;
  author_bn: string;
  tag_bn: string;
  read_minutes: number;
  published_at: string;
  is_active: boolean;
};

export type Farmer = {
  id: string;
  name_bn: string;
  location_bn: string | null;
  specialty_bn: string | null;
  story_bn: string | null;
  years: number;
  image: string | null;
  /** the owner-seller's logo, when they uploaded one from their dashboard */
  logo: string | null;
  is_active: boolean;
  sort_order: number;
};

export type Banner = {
  id: string;
  title_bn: string;
  subtitle_bn: string | null;
  image: string | null;
  link: string;
  placement: string;
  is_active: boolean;
  sort_order: number;
};

export type UserRole = "customer" | "premium" | "seller" | "staff" | "manager" | "admin";

export type User = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: UserRole;
  phone_verified: boolean;
  is_active: boolean;
  premium_until?: string | null;
  is_seller?: boolean;
  created_at: string;
};

export type Address = {
  id: string;
  user_id: string;
  label: string;
  full_name: string;
  phone: string;
  division: string;
  district: string;
  upazila: string;
  address: string;
  is_default: boolean;
  created_at: string;
};

/* ==========================================================================
   Premium multi-vendor platform
   ========================================================================== */

export type FarmType = "vegetables" | "dairy" | "poultry" | "fish" | "fruits";

/** Calendar month + what is harvested — shown on the farm detail page. */
export type HarvestSlot = { month: string; crops: string[] };

/** Dairy production numbers rendered on /dairy-live. */
export type DailyOutput = {
  cows?: number;
  litres_today?: number;
  litres_week?: number;
  sold_today?: number;
  updated_at?: string;
  note_bn?: string;
};

export type Farm = {
  id: string;
  slug: string;
  name_bn: string;
  name_en: string | null;
  type: FarmType;
  owner_user_id: string | null;
  owner_name_bn: string | null;
  owner_phone: string | null;
  owner_photo: string | null;
  owner_bio_bn: string | null;
  division: string;
  district: string;
  upazila: string | null;
  address_bn: string | null;
  lat: number | null;
  lng: number | null;
  /** [[lng, lat], …] closed ring */
  boundary: number[][] | null;
  harvest_calendar: HarvestSlot[] | null;
  description_bn: string | null;
  story_bn: string | null;
  cover: string | null;
  images: string[] | null;
  daily_output: DailyOutput | null;
  established_year: number | null;
  certifications: string[] | null;
  is_active: boolean;
  is_premium: boolean;
  sort_order: number;
  created_at: string;
  /** added by v_farm_stats / joined queries */
  camera_count?: number;
  online_cameras?: number;
  /**
   * Live TV channels hung on this farm (cloud_provider = 'tv').
   *
   * They are NOT cameras and must not be added to the camera counts: a farm
   * carrying a channel is where the video lives, not a farm with an extra
   * camera watching it. Kept as separate fields so every existing "N cameras"
   * label stays true.
   */
  tv_count?: number;
  tv_online?: number;
  product_count?: number;
  cameras?: Camera[];
  /** the seller who owns this farm uploaded a logo from the dashboard */
  logo?: string | null;
};

export type CameraStatus = "online" | "offline" | "maintenance";

/**
 * Public camera shape. stream_key / stream_url are NEVER included — the browser
 * only receives a signed playback URL from /api/stream/token.
 */
export type CameraCloudProvider = "none" | "hls" | "tv" | "imou" | "ezviz";

export type Camera = {
  id: string;
  farm_id: string;
  name_bn: string;
  zone_bn: string;
  protocol: "hls" | "webrtc" | "cloud";
  /** where the picture comes from — 'none' keeps the MediaMTX/RTSP path */
  cloud_provider?: CameraCloudProvider;
  /** device serial the seller sees in their own camera app (never sent to a browser) */
  cloud_serial?: string | null;
  /** 0 for a single camera, 1..16 for a DVR channel */
  cloud_channel?: number;
  poster: string | null;
  location_lat: number | null;
  location_lng: number | null;
  status: CameraStatus;
  last_heartbeat: string | null;
  is_active: boolean;
  is_premium: boolean;
  max_viewers: number;
  sort_order: number;
};

export type PremiumTier = "basic" | "full";
export type PremiumInterval = "monthly" | "half_yearly" | "yearly";

export type PremiumPlan = {
  id: string;
  slug: string;
  name_bn: string;
  name_en: string | null;
  tier: PremiumTier;
  interval: PremiumInterval;
  price: number;
  compare_price: number | null;
  duration_days: number;
  max_devices: number;
  features: string[];
  is_active: boolean;
  is_popular: boolean;
  sort_order: number;
};

export type PremiumStatus = "pending" | "active" | "grace" | "expired" | "cancelled";

export type PremiumSubscription = {
  id: string;
  sub_no: string;
  user_id: string;
  plan_id: string | null;
  plan_name_bn: string;
  tier: PremiumTier;
  amount: number;
  status: PremiumStatus;
  started_at: string | null;
  expires_at: string | null;
  grace_until: string | null;
  platform: "web" | "android";
  payment_method: string | null;
  payment_ref: string | null;
  auto_renew: boolean;
  device_limit: number;
  /** why an admin rejected the payment (or the owner cancelled) — shown to the customer */
  cancel_reason?: string | null;
  /** who approved/rejected and when (migration 23) */
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  created_at: string;
};

export type AccessCodeStatus = "unused" | "used" | "revoked" | "expired";

export type PremiumAccessCode = {
  id: string;
  code: string;
  plan_id: string | null;
  user_id: string | null;
  subscription_id: string | null;
  status: AccessCodeStatus;
  issued_at: string;
  used_at: string | null;
  expires_at: string | null;
  note: string | null;
};

/** What /api/premium/status returns to the browser. */
export type PremiumState = {
  isPremium: boolean;
  role: UserRole;
  subscription: PremiumSubscription | null;
  daysLeft: number | null;
  hoursLeft: number | null;
  trial: { active: boolean; expiresAt: string | null; minutes: number } | null;
  canWatch: boolean;
  reason: "premium" | "trial" | "locked" | "anonymous";
  deviceLimit: number;
};

export type SellerStatus = "pending" | "approved" | "rejected" | "suspended";

export type Seller = {
  id: string;
  /** null for admin-created/demo stores that no login owns yet */
  user_id: string | null;
  slug: string;
  farm_id: string | null;
  name_bn: string;
  phone: string;
  email: string | null;
  nid: string | null;
  farm_address_bn: string | null;
  division: string;
  district: string;
  upazila: string | null;
  farm_photos: string[] | null;
  product_types: string[] | null;
  /** store logo / banner uploaded by the seller from the dashboard (migration 22) */
  logo: string | null;
  banner: string | null;
  payout_method: "bkash" | "nagad" | "bank";
  payout_number: string | null;
  bank_name: string | null;
  bank_account: string | null;
  commission_percent: number;
  status: SellerStatus;
  rejection_reason: string | null;
  approved_at: string | null;
  created_at: string;
  /** joined */
  farm?: Farm | null;
  stats?: { orders: number; gross: number; commission: number; earnings: number };
};

export type ProductApproval = "pending" | "approved" | "rejected";

export type SubOrder = {
  id: string;
  order_id: string;
  sub_no: string;
  seller_id: string | null;
  farm_id: string | null;
  seller_name: string | null;
  subtotal: number;
  commission: number;
  seller_earning: number;
  status: OrderStatus;
  created_at: string;
  items?: OrderItem[];
  parcel?: Parcel | null;
};

export type CustomComboItem = {
  productId: string;
  slug: string;
  name_bn: string;
  unit: string;
  price: number;
  qty: number;
  sellerId: string | null;
  image: string | null;
};

export type CustomCombo = {
  id: string;
  user_id: string;
  name_bn: string;
  items: CustomComboItem[];
  item_count: number;
  price_cached: number;
  repeat_interval: "none" | "weekly" | "monthly";
  is_active: boolean;
  created_at: string;
};

export type NotificationKind =
  | "order"
  | "status"
  | "premium"
  | "seller"
  | "product"
  | "camera"
  | "payment"
  | "system";

export type Notification = {
  id: string;
  user_id: string;
  audience: "user" | "seller" | "admin";
  kind: NotificationKind;
  title_bn: string;
  body_bn: string | null;
  link: string | null;
  meta: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
};

/** Everything printed on the A6 / thermal parcel label. */
export type ParcelLabel = {
  orderId: string;
  orderNo: string;
  subNo: string;
  couponCode?: string | null;
  customerName: string;
  customerPhone: string;
  address: string;
  area: string;
  district: string;
  items: { name_bn: string; qty: number; unit: string; weight_grams?: number | null }[];
  totalWeightGrams: number;
  sellerName: string;
  sellerPhone: string;
  farmName: string;
  farmAddress: string;
  harvestDate: string;
  packingDate: string;
  deliveryDate: string;
  paymentMethod: string;
  codAmount: number;
  qrToken: string;
  qrUrl: string;
};

export type Parcel = {
  id: string;
  order_id: string;
  sub_order_id: string | null;
  order_no: string;
  qr_token: string;
  label: ParcelLabel | Record<string, never>;
  printed_count: number;
  delivered_at: string | null;
  delivered_by: string | null;
  created_at: string;
};

export type AuditLog = {
  id: number;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  meta: Record<string, unknown> | null;
  ip: string | null;
  created_at: string;
};
