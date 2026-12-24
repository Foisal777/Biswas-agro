import { db } from "@/lib/db";
import { clientKey, currentUser, fail, handleError, ok, rateLimit, tooMany } from "@/lib/api";
import { canViewOrder } from "@/lib/order-access";
import { getPaymentSettings } from "@/lib/site-settings";

export const dynamic = "force-dynamic";

function normalisePhone(value: string) {
  return value.replace(/[^\d]/g, "").slice(-10);
}

/**
 * GET /api/payments/status?order=BA-...&phone=...  (or ?sub=PC-... or ?preorder=PO-...)
 * Returns ONLY payment_status + order status for live polling on the
 * Processing screen. Strictly owner-gated — zero PII leaked.
 */
export async function GET(req: Request) {
  try {
    const limited = rateLimit(clientKey(req, "payment-status"), 30, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const url = new URL(req.url);
    const orderNo = (url.searchParams.get("order") ?? "").trim().toUpperCase();
    const subNo = (url.searchParams.get("sub") ?? "").trim().toUpperCase();
    const preorderNo = (url.searchParams.get("preorder") ?? "").trim().toUpperCase();
    const phone = (url.searchParams.get("phone") ?? "").trim();

    if (!orderNo && !subNo && !preorderNo) return fail("রেফারেন্স দিন", 400);

    const user = await currentUser().catch(() => null);

    if (preorderNo) {
      const [{ data, error }, paySettings] = await Promise.all([
        db()
          .from("pre_orders")
          .select("preorder_no, user_id, customer_phone, payment_status, status, payment_ref, payment_reject_count, payment_reject_reason")
          .eq("preorder_no", preorderNo)
          .maybeSingle(),
        getPaymentSettings(),
      ]);
      if (error) throw error;
      if (!data) return fail("প্রি-অর্ডার পাওয়া যায়নি", 404);

      const cookieOk = await canViewOrder({ order_no: data.preorder_no, user_id: data.user_id }).catch(() => false);
      const isOwner =
        cookieOk ||
        (data.user_id && user?.id === data.user_id) ||
        (!data.user_id && phone && normalisePhone(data.customer_phone ?? "") === normalisePhone(phone));
      if (!isOwner) return fail("অনুমতি নেই", 403);

      const rejectCount = Math.max(0, Number(data.payment_reject_count ?? 0));
      const maxAttempts = paySettings.max_reject_attempts;
      return ok({
        payment_status: data.payment_status,
        order_status: data.status,
        submitted: Boolean(data.payment_ref),
        reject_count: rejectCount,
        max_attempts: maxAttempts,
        reject_reason: data.payment_reject_reason ?? null,
        locked: rejectCount >= maxAttempts,
      });
    }

    if (orderNo) {
      const [{ data, error }, paySettings] = await Promise.all([
        db()
          .from("orders")
          .select("user_id, customer_phone, payment_status, status, payment_ref, payment_reject_count, payment_reject_reason")
          .eq("order_no", orderNo)
          .maybeSingle(),
        getPaymentSettings(),
      ]);
      if (error) throw error;
      if (!data) return fail("অর্ডার পাওয়া যায়নি", 404);

      const isOwner =
        (data.user_id && user?.id === data.user_id) ||
        (!data.user_id && phone && normalisePhone(data.customer_phone ?? "") === normalisePhone(phone));
      if (!isOwner) return fail("অনুমতি নেই", 403);

      const rejectCount = Math.max(0, Number(data.payment_reject_count ?? 0));
      const maxAttempts = paySettings.max_reject_attempts;
      return ok({
        payment_status: data.payment_status,
        order_status: data.status,
        submitted: Boolean(data.payment_ref),
        reject_count: rejectCount,
        max_attempts: maxAttempts,
        reject_reason: data.payment_reject_reason ?? null,
        locked: rejectCount >= maxAttempts,
      });
    }

    const [{ data, error }, paySettings] = await Promise.all([
      db()
        .from("user_subscriptions")
        .select("user_id, status, payment_ref, payment_reject_count, payment_reject_reason, payment_max_attempts")
        .eq("sub_no", subNo)
        .maybeSingle(),
      getPaymentSettings(),
    ]);
    if (error) throw error;
    if (!data) {
      /* Monthly food package — same polling contract, owner-gated by login
         or by the phone the application was placed with. */
      const { data: monthly, error: monthlyError } = await db()
        .from("subscriptions")
        .select("user_id, phone, status, payment_ref")
        .eq("sub_no", subNo)
        .maybeSingle();
      if (monthlyError) throw monthlyError;
      if (!monthly) return fail("সাবস্ক্রিপশন পাওয়া যায়নি", 404);
      const isOwner =
        (monthly.user_id && user?.id === monthly.user_id) ||
        (!monthly.user_id && phone && normalisePhone(monthly.phone) === normalisePhone(phone));
      if (!isOwner) return fail("অনুমতি নেই", 403);
      return ok({
        payment_status:
          monthly.status === "active" ? "paid" : monthly.status === "cancelled" ? "failed" : "pending",
        order_status: monthly.status,
        submitted: Boolean(monthly.payment_ref),
        reject_count: 0,
        max_attempts: paySettings.max_reject_attempts,
        reject_reason: null,
        locked: monthly.status === "cancelled",
      });
    }
    if (!user || user.id !== data.user_id) return fail("অনুমতি নেই", 403);

    const rejectCount = Math.max(0, Number((data as { payment_reject_count?: number }).payment_reject_count ?? 0));
    const subMax = (data as { payment_max_attempts?: number | null }).payment_max_attempts;
    const maxAttempts =
      typeof subMax === "number" && subMax >= 1 ? Math.min(10, Math.round(subMax)) : paySettings.max_reject_attempts;
    const rejectReason = (data as { payment_reject_reason?: string | null }).payment_reject_reason ?? null;
    const isRejectedRetry = data.status === "pending" && rejectCount > 0;

    return ok({
      payment_status:
        data.status === "active"
          ? "paid"
          : data.status === "cancelled" || isRejectedRetry
            ? "failed"
            : "pending",
      order_status: data.status,
      submitted: Boolean(data.payment_ref) && !isRejectedRetry,
      reject_count: rejectCount,
      max_attempts: maxAttempts,
      reject_reason: rejectReason,
      locked: data.status === "cancelled" || rejectCount >= maxAttempts,
    });
  } catch (error) {
    return handleError(error);
  }
}
