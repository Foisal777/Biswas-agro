import { NextResponse } from "next/server";

import { clientKey, currentUser, fail, handleError, ok, rateLimitShared, tooMany } from "@/lib/api";
import { notify, notifyAdmins } from "@/lib/notify";
import { ADMIN_BASE } from "@/lib/paths";
import { supabaseAdmin } from "@/lib/supabase/server";
import { announceCancellation, cancelCustomerOrder, OrderActionError } from "@/lib/orders";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   POST /api/orders/[orderNo]/cancel — the customer cancels their own order
   --------------------------------------------------------------------------
   The owner's rule: a customer may cancel **until the order is packed**
   (received / packing). Once it is `shipped` the box is with the courier, so
   the answer is a clear "no" with the reason — not a silent success.

   WHAT CHANGED HERE (and why it matters for money)
     This route used to write `orders.status = 'cancelled'` itself. That left
     the stock, the coupon use, the seller sub_orders and the wallet debit
     behind — a cancellation that silently kept the customer's ৳300 of wallet
     credit, and left the packers with a box to prepare for an order that no
     longer existed.

     Now the whole thing is one locked transaction in SQL
     (`order_cancel_customer()` → `order_release_order()`):
       • stock back, coupon use back, wallet refunded, sub_orders cancelled
       • the "received / packing only" rule is enforced INSIDE that
         transaction, under the row lock — a race with the admin's packing
         click resolves to a refusal, never to a half-cancelled order
       • a paid order is NOT marked refunded: the money is sent back by hand
         and recorded in the admin panel (refund_status = 'pending')

     The customer's id is never passed as `p_actor`: order_cancel() accepts
     only staff actors, and it should keep doing so. Ownership is proved here
     instead, and the SQL writes the customer into the audit row.
   ========================================================================== */

const CANCELLABLE = new Set(["received", "packing"]);

const REASON = "গ্রাহক নিজে বাতিল করেছেন";

export async function POST(req: Request, { params }: { params: Promise<{ orderNo: string }> }) {
  try {
    const limited = await rateLimitShared(clientKey(req, "order-cancel"), 10, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const user = await currentUser().catch(() => null);
    if (!user) return fail("অর্ডার বাতিল করতে লগইন করুন।", 401);

    const { orderNo } = await params;
    const clean = decodeURIComponent(orderNo ?? "").trim().toUpperCase();
    if (!clean) return fail("অর্ডার নম্বর ঠিক নেই।", 422);

    const admin = supabaseAdmin();
    const { data: order, error: readError } = await admin
      .from("orders")
      .select("id, order_no, user_id, status, payment_status, total, wallet_used")
      .eq("order_no", clean)
      .maybeSingle();

    if (readError) throw readError;
    if (!order) return fail("অর্ডারটি পাওয়া যায়নি।", 404);
    if (order.user_id !== user.id) return fail("এই অর্ডারটি আপনার নয়।", 403);

    /* Friendly, early answers. The authoritative check still happens inside
       order_cancel_customer(), under the lock — this is only so the common
       case does not need a round-trip into a refusal. */
    if (order.status === "cancelled") {
      return ok({ order_no: order.order_no, status: "cancelled", already: true });
    }
    if (!CANCELLABLE.has(order.status)) {
      return fail(
        order.status === "shipped"
          ? "অর্ডারটি ইতিমধ্যে ডেলিভারির পথে — এখন আর বাতিল করা যাবে না। সাহায্যের জন্য কল করুন।"
          : "অর্ডারটি ইতিমধ্যে সম্পন্ন হয়েছে — বাতিল করা যাবে না। পণ্য ফেরতের জন্য যোগাযোগ করুন।",
        409
      );
    }

    const outcome = await cancelCustomerOrder(order.id, REASON);
    if (outcome.result === "delivered") {
      return fail("অর্ডারটি ইতিমধ্যে সম্পন্ন হয়েছে — বাতিল করা যাবে না।", 409);
    }

    const refundPending = outcome.result === "cancelled" && outcome.refundStatus === "pending";
    const refundAmount = outcome.result === "cancelled" ? outcome.refundAmount : 0;

    if (outcome.result === "cancelled") {
      /* Customer + sellers hear about it, with the honest money story: the
         wallet part has already gone back, the rest is sent by a human. */
      await announceCancellation(order, REASON).catch(() => undefined);

      /* The money story, told to the customer in the same breath: their wallet
         came back by itself, the rest is sent by a person, not by a gateway. */
      if (order.user_id) {
        await notify({
          userId: order.user_id,
          audience: "user",
          kind: "order",
          title: refundPending
            ? `রিফান্ড প্রক্রিয়াধীন — ${order.order_no}`
            : `অর্ডার বাতিল — ${order.order_no}`,
          body: refundPending
            ? `আপনার ${money(refundAmount, true)} রিফান্ড আমাদের টিম হাতে (bKash/Nagad/ব্যাংক) পাঠিয়ে দেবে — কোনো গেটওয়ে থেকে স্বয়ংক্রিয়ভাবে কাটা হবে না। ওয়ালেটের ${money(
                outcome.walletRefunded,
                true
              )} এখনই ফেরত দেওয়া হয়েছে।`
            : "অর্ডারটি বাতিল হয়েছে। স্টক, কুপন ও ওয়ালেট (থাকলে) ফেরত দেওয়া হয়েছে।",
          link: "/account/orders",
          meta: { order_no: order.order_no, refund_status: outcome.refundStatus, refund_amount: refundAmount },
          push: true,
        }).catch(() => undefined);
      }

      await notifyAdmins({
        kind: "order",
        title: refundPending
          ? `রিফান্ড বাকি — ${order.order_no}`
          : `অর্ডার বাতিল (গ্রাহক) — ${order.order_no}`,
        body: refundPending
          ? `গ্রাহক নিজে বাতিল করেছেন। ওয়ালেট ফেরত হয়েছে; ${money(refundAmount, true)} হাতে পাঠিয়ে "রিফান্ড সম্পন্ন" করুন (TrxID লাগবে)।`
          : "গ্রাহক নিজে অর্ডারটি বাতিল করেছেন। প্যাকিং বন্ধ রাখুন।",
        link: `${ADMIN_BASE}/orders`,
        meta: {
          order_no: order.order_no,
          reason: REASON,
          refund_status: outcome.refundStatus,
          refund_amount: refundAmount,
        },
        storeInApp: true,
      }).catch(() => undefined);
    }

    return ok({
      order_no: order.order_no,
      status: "cancelled",
      already: outcome.result === "already",
      wallet_refunded: outcome.result === "cancelled" ? outcome.walletRefunded : 0,
      stock_restored: outcome.result === "cancelled" ? outcome.stockRestored : 0,
      refund_status: outcome.result === "cancelled" ? outcome.refundStatus : null,
      refund_amount: refundAmount,
      message:
        outcome.result === "cancelled"
          ? refundPending
            ? `অর্ডার বাতিল হয়েছে। ওয়ালেট ফেরত ${money(outcome.walletRefunded, true)}; বাকি ${money(
                refundAmount,
                true
              )} আমাদের টিম হাতে পাঠিয়ে দেবে — ফোন/TrxID জানানো হবে।`
            : "অর্ডার বাতিল হয়েছে — স্টক, কুপন ও ওয়ালেট ফেরত দেওয়া হয়েছে।"
          : "অর্ডারটি আগেই বাতিল ছিল।",
    });
  } catch (error) {
    if (error instanceof OrderActionError) return fail(error.message, error.status);
    return handleError(error);
  }
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed" }, { status: 405 });
}
