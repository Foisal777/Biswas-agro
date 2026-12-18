import { NextResponse } from "next/server";

import { clientKey, currentUser, fail, handleError, ok, rateLimit, tooMany } from "@/lib/api";
import { notifyAdmins } from "@/lib/notify";
import { ADMIN_BASE } from "@/lib/paths";
import { supabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   POST /api/orders/[orderNo]/cancel — the customer cancels their own order
   --------------------------------------------------------------------------
   The owner's rule: a customer may cancel **until the order is packed**
   (received / packing). Once it is `shipped` the box is with the courier, so
   the answer is a clear "no" with the reason — not a silent success.

   WHY A ROUTE AND NOT A CLIENT UPDATE
     The table's RLS lets an owner read their own orders but not rewrite the
     status column (that is what stops a customer from marking their own box
     "delivered"). So the write happens here, after this route has proved:

       • a real session exists (currentUser)
       • the order belongs to that user
       • the current status is still received/packing

     The admin and the seller see the change immediately because the row is
     the same one they read.
   ========================================================================== */

const CANCELLABLE = new Set(["received", "packing"]);

const REASON = "গ্রাহক নিজে বাতিল করেছেন";

export async function POST(req: Request, { params }: { params: Promise<{ orderNo: string }> }) {
  try {
    const limited = rateLimit(clientKey(req, "order-cancel"), 10, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const user = await currentUser().catch(() => null);
    if (!user) return fail("অর্ডার বাতিল করতে লগইন করুন।", 401);

    const { orderNo } = await params;
    const clean = decodeURIComponent(orderNo ?? "").trim().toUpperCase();
    if (!clean) return fail("অর্ডার নম্বর ঠিক নেই।", 422);

    const admin = supabaseAdmin();
    const { data: order, error: readError } = await admin
      .from("orders")
      .select("id, order_no, user_id, status, payment_status")
      .eq("order_no", clean)
      .maybeSingle();

    if (readError) throw readError;
    if (!order) return fail("অর্ডারটি পাওয়া যায়নি।", 404);
    if (order.user_id !== user.id) return fail("এই অর্ডারটি আপনার নয়।", 403);

    if (order.status === "cancelled") return ok({ order_no: order.order_no, status: "cancelled" });
    if (!CANCELLABLE.has(order.status)) {
      return fail(
        order.status === "shipped"
          ? "অর্ডারটি ইতিমধ্যে ডেলিভারির পথে — এখন আর বাতিল করা যাবে না। সাহায্যের জন্য কল করুন।"
          : "অর্ডারটি ইতিমধ্যে সম্পন্ন হয়েছে — বাতিল করা যাবে না। পণ্য ফেরতের জন্য যোগাযোগ করুন।",
        409
      );
    }

    const { data: updated, error: updateError } = await admin
      .from("orders")
      .update({
        status: "cancelled",
        cancel_reason: REASON,
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      /* guard against a race with the admin packing it in the same second */
      .in("status", ["received", "packing"])
      .select("order_no, status")
      .maybeSingle();

    if (updateError) throw updateError;
    if (!updated) {
      return fail("এইমাত্র অর্ডারটির অবস্থা বদলেছে — আর বাতিল করা যাচ্ছে না।", 409);
    }

    /* Tell the panel: an order that silently disappears from the packing queue
       is how boxes get packed for cancelled orders. */
    await notifyAdmins({
      kind: "order",
      title: `অর্ডার বাতিল (গ্রাহক) — ${order.order_no}`,
      body: "গ্রাহক নিজে অর্ডারটি বাতিল করেছেন। প্যাকিং বন্ধ রাখুন।",
      link: `${ADMIN_BASE}/orders`,
      meta: { order_no: order.order_no, reason: REASON },
      storeInApp: true,
    }).catch(() => undefined);

    return ok({ order_no: updated.order_no, status: updated.status });
  } catch (error) {
    return handleError(error);
  }
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed" }, { status: 405 });
}
