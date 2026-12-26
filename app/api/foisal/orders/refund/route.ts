import { z } from "zod";
import { db } from "@/lib/db";
import { fail, handleError, ok, requirePermission } from "@/lib/api";
import { markOrderRefunded, OrderActionError } from "@/lib/orders";
import { notify, notifyAdmins } from "@/lib/notify";
import { ADMIN_BASE } from "@/lib/paths";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";

/* ==========================================================================
   POST /api/foisal/orders/refund — "টাকা পাঠিয়েছি" (manual refund, once)
   --------------------------------------------------------------------------
   WHY ITS OWN ROUTE
     /api/foisal/orders PATCH refuses to touch a cancelled order ("বাতিল হওয়া
     অর্ডার আর বদলানো যায় না"), and that guard is right: a cancelled order must
     never be moved back into the packing queue. A refund is not a status move
     though — it is a money record — so it gets its own door with its own
     permission (`orders.refund`) and its own audit entry.

   WHAT IT DOES NOT DO
     It never calls a gateway. There is no automatic reversal in this business:
     the admin sends the money by bKash/Nagad/bank and records the TrxID here.
     The SQL (`order_mark_refund`) flips refund_status pending → done and
     payment_status → refunded exactly once, inside one transaction.

   GUARDS
     • orders.refund permission (admin / manager / staff with the permission)
     • order must be cancelled, refund must still be 'pending'
     • TrxID is mandatory — a refund with no reference is not a record
     • a second POST is refused (ORDER_REFUND_DONE), so double-tap cannot
       double-count the money out
   ========================================================================== */

const schema = z.object({
  id: z.string().uuid(),
  refund_method: z.string().trim().min(2).max(40).optional(),
  refund_trx_id: z.string().trim().min(3).max(120),
});

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("orders.refund");
    const { id, refund_method, refund_trx_id } = schema.parse(await req.json());

    const { data: before, error } = await db()
      .from("orders")
      .select("id, order_no, status, payment_status, payment_method, total, wallet_used, refund_status, refund_amount, user_id")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!before) return fail("অর্ডার পাওয়া যায়নি", 404);

    if (before.status !== "cancelled") {
      return fail("শুধু বাতিল হওয়া অর্ডারের রিফান্ড রেকর্ড করা যায়", 409);
    }
    if (before.refund_status === "done") {
      return fail("এই রিফান্ড আগেই রেকর্ড হয়েছে — একবারই করা যায়", 409);
    }
    if (before.refund_status !== "pending") {
      return fail(
        "এই অর্ডারে ওয়ালেটের বাইরে কোনো টাকা নেওয়া হয়নি — ফেরত দেওয়ার কিছু নেই",
        409
      );
    }

    const method = refund_method || before.payment_method || "manual";
    const outcome = await markOrderRefunded(id, actor.id, method, refund_trx_id);

    /* The one place a refund exists for the customer — after the money left. */
    if (before.user_id) {
      await notify({
        userId: before.user_id,
        audience: "user",
        kind: "order",
        title: `রিফান্ড পাঠানো হয়েছে — ${before.order_no}`,
        body: `${money(outcome.refundAmount, true)} ${method.toUpperCase()} দিয়ে পাঠানো হয়েছে · TrxID: ${outcome.refundTrxId}। কোনো সমস্যা হলে হেল্পলাইনে জানান।`,
        link: "/account/orders",
        meta: { order_no: before.order_no, refund_trx_id: outcome.refundTrxId },
        push: true,
      }).catch(() => undefined);
    }

    await notifyAdmins({
      kind: "order",
      title: `রিফান্ড সম্পন্ন — ${before.order_no}`,
      body: `${money(outcome.refundAmount, true)} · ${method} · TrxID: ${outcome.refundTrxId} (${actor.email ?? actor.id})`,
      link: `${ADMIN_BASE}/audit`,
      meta: { order_no: before.order_no, refund_trx_id: outcome.refundTrxId },
    }).catch(() => undefined);

    const { data: after } = await db()
      .from("orders")
      .select("id, refund_status, refund_amount, refund_method, refund_trx_id, refunded_at, payment_status")
      .eq("id", id)
      .maybeSingle();

    return ok({
      id,
      order_no: before.order_no,
      ...(after ?? {}),
      refund_amount: outcome.refundAmount,
      refund_method: outcome.refundMethod,
      refund_trx_id: outcome.refundTrxId,
    });
  } catch (error) {
    if (error instanceof OrderActionError) return fail(error.message, error.status);
    if ((error as { status?: number }).status === 403) {
      return fail("রিফান্ড রেকর্ড করার অনুমতি আপনার নেই — অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }
    return handleError(error);
  }
}
