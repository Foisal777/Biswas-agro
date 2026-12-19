import { db } from "@/lib/db";
import { clientKey, currentUser, fail, handleError, ok, rateLimit, tooMany } from "@/lib/api";
import { getPaymentSettings } from "@/lib/site-settings";

export const dynamic = "force-dynamic";

function normalisePhone(value: string) {
  return value.replace(/[^\d]/g, "").slice(-10);
}

/**
 * GET /api/payments/status?order=BA-...&phone=...  (or ?sub=PC-...)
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
    const phone = (url.searchParams.get("phone") ?? "").trim();

    if (!orderNo && !subNo) return fail("রেফারেন্স দিন", 400);

    const user = await currentUser().catch(() => null);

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

    const { data, error } = await db()
      .from("user_subscriptions")
      .select("user_id, status, payment_ref")
      .eq("sub_no", subNo)
      .maybeSingle();
    if (error) throw error;
    if (!data) return fail("সাবস্ক্রিপশন পাওয়া যায়নি", 404);
    if (!user || user.id !== data.user_id) return fail("অনুমতি নেই", 403);

    return ok({
      payment_status: data.status === "active" ? "paid" : data.status === "cancelled" ? "failed" : "pending",
      order_status: data.status,
      submitted: Boolean(data.payment_ref),
    });
  } catch (error) {
    return handleError(error);
  }
}
