import { notify } from "./notify";
import { createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import { computeOrderMoney } from "./order-money";
import { deliveryRefusal } from "./delivery-guard";

/* ==========================================================================
   Parcels + QR labels
   --------------------------------------------------------------------------
   Every order gets one parcel row with an unguessable qr_token. The label is
   an A6 receipt — the SAME sheet the seller prints (components/receipt/
   receipt-sheet.tsx), so the box never carries two different documents.
   Scanning the QR opens /p/<token> — an order-details page (marketplace →
   vendor → products → what was paid) readable on any phone; for staff it also
   lets them mark the parcel delivered. `?s=<subNo>` narrows it to the one
   vendor whose slip was scanned.

   The QR itself is rendered from the token, so reprinting never changes it.
   ========================================================================== */

export type ParcelLabel = {
  order_no: string;
  customer_name: string;
  phone: string;
  address: string;
  district: string;
  upazila: string;
  division: string;
  delivery_note?: string | null;
  item_count: number;
  /** what the customer paid — the receipt's money block */
  subtotal: number;
  delivery_charge: number;
  discount: number;
  wallet_used: number;
  total: number;
  coupon_code: string | null;
  status: string;
  payment_method: string;
  payment_status: string;
  /** the lines on the receipt, in order */
  items: { name_bn: string; unit: string | null; quantity: number; price: number }[];
  /** farm/seller names on this order — shown so the rider knows the source */
  sources: string[];
  created_at: string;
};

export function qrToken(orderNo: string): string {
  // Deterministic per order but unguessable without the secret. Prefers
  // ORDER_QR_SECRET; otherwise derived from server-only Supabase credentials.
  const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}|${
    process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""
  }`;
  const secret =
    process.env.ORDER_QR_SECRET ??
    (base.length > 40 ? createHash("sha256").update(`order-qr:${base}`).digest("hex") : "biswas-agro");
  return createHash("sha256").update(`${orderNo}:${secret}:${randomBytes(4).toString("hex")}`).digest("hex").slice(0, 32);
}

export async function ensureParcel(orderId: string, orderNo: string) {
  const client = db();

  const { data: existing } = await client
    .from("parcels")
    .select("id, qr_token, printed_count")
    .eq("order_id", orderId)
    .maybeSingle();

  if (existing) return existing;

  const { data, error } = await client
    .from("parcels")
    .insert({ order_id: orderId, order_no: orderNo, qr_token: qrToken(orderNo) })
    .select("id, qr_token, printed_count")
    .single();

  if (error) {
    // A concurrent request may have won the race — re-read.
    const { data: again } = await client
      .from("parcels")
      .select("id, qr_token, printed_count")
      .eq("order_id", orderId)
      .maybeSingle();
    if (again) return again;
    throw error;
  }

  return data;
}

export async function buildLabel(orderNo: string): Promise<{ parcel: ParcelLabel; token: string } | null> {
  const client = db();

  const { data: order, error } = await client
    .from("orders")
    .select("*")
    .eq("order_no", orderNo.toUpperCase())
    .maybeSingle();

  if (error) throw error;
  if (!order) return null;

  const [{ data: items }, { data: subs }] = await Promise.all([
    client
      .from("order_items")
      .select("name_bn, unit, quantity, price")
      .eq("order_id", order.id)
      .order("created_at", { ascending: true }),
    client.from("sub_orders").select("seller_name").eq("order_id", order.id),
  ]);

  const parcelRow = await ensureParcel(order.id, order.order_no);

  const label: ParcelLabel = {
    order_no: order.order_no,
    customer_name: order.customer_name,
    phone: order.customer_phone,
    address: order.address,
    district: order.district,
    upazila: order.upazila,
    division: order.division,
    delivery_note: order.delivery_note,
    item_count: (items ?? []).reduce((n, i) => n + Number(i.quantity ?? 0), 0),
    subtotal: Number(order.subtotal ?? 0),
    delivery_charge: Number(order.delivery_charge ?? 0),
    discount: Number(order.discount ?? 0),
    wallet_used: Number(order.wallet_used ?? 0),
    total: Number(order.total),
    coupon_code: order.coupon_code ?? null,
    status: order.status,
    payment_method: order.payment_method,
    payment_status: order.payment_status,
    items: ((items ?? []) as { name_bn: string; unit: string | null; quantity: number; price: number | string }[]).map(
      (i) => ({ name_bn: i.name_bn, unit: i.unit, quantity: Number(i.quantity ?? 0), price: Number(i.price ?? 0) })
    ),
    sources: Array.from(new Set((subs ?? []).map((s) => s.seller_name).filter(Boolean) as string[])),
    created_at: order.created_at,
  };

  // cache the snapshot so a reprint is identical even if the order changes
  await client
    .from("parcels")
    .update({ label, printed_count: (parcelRow.printed_count ?? 0) + 1 })
    .eq("id", parcelRow.id);

  return { parcel: label, token: parcelRow.qr_token };
}

export async function parcelByToken(token: string) {
  const { data, error } = await db()
    .from("parcels")
    .select("id, order_id, order_no, label, delivered_at, created_at")
    .eq("qr_token", token)
    .maybeSingle();

  if (error) throw error;
  return data;
}

/**
 * Merge a cached parcel label snapshot with the authoritative `orders` row so
 * legacy cached labels (missing `wallet_used` or stale delivery/total) always
 * reflect the real money breakdown.
 */
export function normalizeParcelLabel(
  raw: Partial<ParcelLabel> | null | undefined,
  order: Record<string, unknown> | null | undefined
): ParcelLabel {
  const o = order ?? {};
  const money = computeOrderMoney({
    subtotal: (o.subtotal ?? raw?.subtotal) as number | null | undefined,
    delivery_charge: (o.delivery_charge ?? raw?.delivery_charge) as number | null | undefined,
    discount: (o.discount ?? raw?.discount) as number | null | undefined,
    wallet_used: (o.wallet_used ?? raw?.wallet_used) as number | null | undefined,
    total: (o.total ?? raw?.total) as number | null | undefined,
    coupon_code: (o.coupon_code ?? raw?.coupon_code) as string | null | undefined,
    payment_status: (o.payment_status ?? raw?.payment_status) as string | null | undefined,
    payment_method: (o.payment_method ?? raw?.payment_method) as string | null | undefined,
  });

  return {
    order_no: String(o.order_no ?? raw?.order_no ?? ""),
    customer_name: String(o.customer_name ?? raw?.customer_name ?? ""),
    phone: String(o.customer_phone ?? raw?.phone ?? ""),
    address: String(o.address ?? raw?.address ?? ""),
    district: String(o.district ?? raw?.district ?? ""),
    upazila: String(o.upazila ?? raw?.upazila ?? ""),
    division: String(o.division ?? raw?.division ?? ""),
    delivery_note: (o.delivery_note ?? raw?.delivery_note ?? null) as string | null,
    item_count: Number(raw?.item_count ?? 0),
    subtotal: money.subtotal,
    delivery_charge: money.delivery,
    discount: money.couponDiscount,
    wallet_used: money.walletUsed,
    total: money.totalAfterCoupon,
    coupon_code: money.couponCode,
    status: String(o.status ?? raw?.status ?? "received"),
    payment_method: String(o.payment_method ?? raw?.payment_method ?? "cod"),
    payment_status: String(o.payment_status ?? raw?.payment_status ?? "pending"),
    items: Array.isArray(raw?.items) ? raw!.items : [],
    sources: Array.isArray(raw?.sources) ? raw!.sources : [],
    created_at: String(o.created_at ?? raw?.created_at ?? new Date().toISOString()),
  };
}

/**
 * Sent once when the parcel is scanned delivered: a single notification with a
 * deep link into the per-supplier review screen.
 */
async function notifyReviewInvite(orderId: string, orderNo: string) {
  const { data: order } = await db()
    .from("orders")
    .select("user_id")
    .eq("id", orderId)
    .maybeSingle();

  if (!order?.user_id) return;

  await notify({
    userId: order.user_id as string,
    audience: "user",
    kind: "order",
        title: "পণ্য পেয়েছেন? রিভিউ দিন",
    body: `অর্ডার ${orderNo} ডেলিভারি সম্পন্ন। প্রতিটি সেলার ও পণ্যকে আলাদাভাবে রেটিং দিন — ৭ দিনের মধ্যে সম্পাদনা করা যাবে।`,
    link: `/account/orders/${orderId}/review`,
    meta: { orderId, orderNo, cta: "review" },
    push: true,
  });
}

export { deliveryRefusal } from "./delivery-guard";

/**
 * Refusals markDelivered() can answer with. The caller turns these into a
 * message on the scanner screen; nothing is written for any of them.
 */
export class DeliverRefusal extends Error {
  readonly code: "CANCELLED" | "NOT_FOUND" | "ALREADY_DELIVERED";
  constructor(code: "CANCELLED" | "NOT_FOUND" | "ALREADY_DELIVERED", message: string) {
    super(message);
    this.name = "DeliverRefusal";
    this.code = code;
  }
}

/**
 * QR scan → delivered.
 *
 * The scan used to be a blind UPDATE: any token that existed turned its order
 * into a delivered sale — including an order the customer (or the admin) had
 * already cancelled. That is worse than a wrong badge: a cancelled order has
 * had its stock put back and its wallet money refunded, so "delivering" it
 * silently invents a sale, credits nobody, and leaves a box that no longer
 * exists as far as inventory is concerned.
 *
 * So the order is read first and a cancelled one is refused BEFORE anything is
 * written — the parcel, the order and the seller sub_orders all keep their
 * state. The ride/rider still gets a clear answer (`DeliverRefusal`) instead of
 * a green tick.
 *
 * The read above is only for the friendly message. The write itself is
 * conditional — `status in (received, packing, shipped)` — so a cancel that
 * commits between the read and the write cannot be overwritten (which would
 * fire trg_order_delivered and pay referral commission on a cancelled sale),
 * and a second scan of a delivered parcel changes nothing (audit F5).
 */
const DELIVERABLE_FROM = ["received", "packing", "shipped"] as const;

function alreadyDeliveredMessage(orderNo?: string | null) {
  const ref = orderNo ? `অর্ডার ${orderNo}` : "এই অর্ডারটি";
  return `${ref} আগেই ডেলিভারি হিসেবে চিহ্নিত হয়েছে।`;
}

export async function markDelivered(token: string, userId?: string | null) {
  const client = db();
  const now = new Date().toISOString();

  const { data: found } = await client
    .from("parcels")
    .select("order_id, order_no")
    .eq("qr_token", token)
    .maybeSingle();

  if (!found) throw new DeliverRefusal("NOT_FOUND", "পার্সেল পাওয়া যায়নি");

  const { data: linked } = found.order_id
    ? await client.from("orders").select("status").eq("id", found.order_id).maybeSingle()
    : { data: null };
  const orderStatus = linked?.status;

  const refusal = deliveryRefusal(orderStatus, found.order_no);
  if (refusal) throw new DeliverRefusal("CANCELLED", refusal);
  if (orderStatus === "delivered") {
    throw new DeliverRefusal("ALREADY_DELIVERED", alreadyDeliveredMessage(found.order_no));
  }

  /* The order flips first and only from a deliverable status. Zero matched
     rows means it changed under us: re-read and refuse without writing. */
  if (found.order_id) {
    const { data: flipped, error: flipError } = await client
      .from("orders")
      .update({ status: "delivered", delivered_at: now })
      .eq("id", found.order_id)
      .in("status", [...DELIVERABLE_FROM])
      .select("id");
    if (flipError) throw flipError;
    if (!flipped || flipped.length === 0) {
      const { data: latestRow } = await client
        .from("orders")
        .select("status")
        .eq("id", found.order_id)
        .maybeSingle();
      const latest = latestRow?.status;
      const cancelled = deliveryRefusal(latest, found.order_no);
      if (cancelled) throw new DeliverRefusal("CANCELLED", cancelled);
      if (latest === "delivered") {
        throw new DeliverRefusal("ALREADY_DELIVERED", alreadyDeliveredMessage(found.order_no));
      }
      throw new DeliverRefusal("NOT_FOUND", "অর্ডারটি পাওয়া যায়নি");
    }
  }

  const { data: parcel } = await client
    .from("parcels")
    .update({ delivered_at: now, delivered_by: userId ?? null })
    .eq("qr_token", token)
    .select("order_id, order_no")
    .maybeSingle();

  if (parcel?.order_id) {
    await client
      .from("sub_orders")
      .update({ status: "delivered" })
      .eq("order_id", parcel.order_id)
      .neq("status", "cancelled");

    // invite the customer to review each supplier/product (section A)
    await notifyReviewInvite(parcel.order_id as string, parcel.order_no as string).catch(() => undefined);
  }

  return parcel;
}

// Moved to lib/format.ts (client-safe). Re-exported so existing imports keep working.
export { paymentLabelBn } from "./format";
