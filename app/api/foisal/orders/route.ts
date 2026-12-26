import { z } from "zod";
import { db } from "@/lib/db";
import type { Json, TablesUpdate } from "@/lib/database.types";
import { canDeleteRecords, clientIp, fail, handleError, ok, requirePermission } from "@/lib/api";
import { can } from "@/lib/permissions";
import { getRoleOverrides } from "@/lib/role-access";
import { notify, notifyAdmins } from "@/lib/notify";
import { recordAudit, diffOf } from "@/lib/audit";
import { announceCancellation, cancelOrder, deleteOrder, OrderActionError } from "@/lib/orders";
import { getPaymentSettings } from "@/lib/site-settings";
import { toBn, money } from "@/lib/format";
import { ADMIN_BASE } from "@/lib/paths";
import { computeOrderMoney } from "@/lib/order-money";
import {
  conditionalStatus,
  describeConcurrentChange,
  guardAdminStatusPatch,
} from "@/lib/order-status-guard";
import type { PaymentRejectEntry } from "@/lib/types";

export const dynamic = "force-dynamic";

const schema = z.object({
  id: z.string().uuid(),
  status: z.enum(["received", "packing", "shipped", "delivered", "cancelled"]).optional(),
  payment_status: z.enum(["pending", "paid", "failed", "refunded"]).optional(),
  cancel_reason: z.string().trim().max(300).optional(),
  /**
   * reject_payment: logs a wrong TrxID / sender number attempt. While
   *   `payment_reject_count < payments.max_reject_attempts`, the order stays
   *   OPEN so the customer can resubmit corrected details. Once the limit is
   *   reached, resubmission locks and the admin may cancel (`cancel_order: true`).
   * reset_payment_attempts: unlocks a locked order after a helpline call.
   */
  action: z.enum(["reject_payment", "reset_payment_attempts"]).optional(),
  cancel_order: z.boolean().optional(),
});

type OrderRow = {
  id: string;
  order_no: string;
  status: string;
  payment_method: string;
  payment_status: string;
  payment_ref: string | null;
  payment_reject_count?: number | null;
  payment_reject_reason?: string | null;
  payment_reject_history?: PaymentRejectEntry[] | null;
  user_id: string | null;
  coupon_code: string | null;
  subtotal?: number | string | null;
  delivery_charge?: number | string | null;
  discount?: number | string | null;
  total: number | string;
  /** Taka taken from the referral wallet at checkout (migration 25). */
  wallet_used?: number | string | null;
  bundle_discount?: number | string | null;
  cancel_reason?: string | null;
  refund_status?: string | null;
  refund_amount?: number | string | null;
  refund_method?: string | null;
  refund_trx_id?: string | null;
  refunded_at?: string | null;
};

export async function PATCH(req: Request) {
  try {
    // Updating delivery status (received/packing/shipped/delivered) needs orders.write.
    // Cancelling, verifying/rejecting payments, or issuing refunds needs higher authority.
    const actor = await requirePermission("orders.write");
    const { id, status, payment_status, cancel_reason, action, cancel_order } = schema.parse(await req.json());
    const overrides = actor.role === "admin" ? null : await getRoleOverrides();
    const canRefund = actor.role === "admin" || can(actor, "orders.refund", overrides);
    const canManagePay = canRefund || can(actor, "payments.manage", overrides);

    if (action === "reject_payment" || action === "reset_payment_attempts") {
      if (!canManagePay) {
        return fail("পেমেন্ট যাচাই/প্রত্যাখ্যানের অনুমতি আপনার নেই — অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
      }
    }
    if (payment_status) {
      if (payment_status === "refunded" ? !canRefund : !canManagePay) {
        return fail("পেমেন্ট স্টেটাস বদলানোর অনুমতি আপনার নেই — অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
      }
    }
    if (status === "cancelled" && !canRefund) {
      return fail("অর্ডার বাতিল করার অনুমতি আপনার নেই — অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }

    const { data: before, error: loadError } = await db()
      .from("orders")
      .select("id, order_no, status, payment_method, payment_status, payment_ref, payment_reject_count, payment_reject_reason, payment_reject_history, user_id, coupon_code, subtotal, delivery_charge, discount, bundle_discount, total, wallet_used, cancel_reason, refund_status, refund_amount, refund_method, refund_trx_id, refunded_at")
      .eq("id", id)
      .maybeSingle<OrderRow>();
    if (loadError) throw loadError;
    if (!before) return fail("অর্ডার পাওয়া যায়নি", 404);

    /* The exact status this handler read. Every write below is conditional on
       it, so an order cancelled (or moved) in the meantime matches zero rows
       instead of being overwritten — see lib/order-status-guard.ts. */
    const seenStatus = conditionalStatus(before) as NonNullable<TablesUpdate<"orders">["status"]>;

    if (action === "reset_payment_attempts") {
      if (before.status === "cancelled") {
        return fail("বাতিল হওয়া অর্ডারের পেমেন্ট চেষ্টা রিসেট করা যায় না", 409);
      }
      const nextPaymentStatus = before.payment_status === "failed" ? "pending" : before.payment_status;
      const { data: reset, error: resetErr } = await db()
        .from("orders")
        .update({
          payment_reject_count: 0,
          payment_reject_reason: null,
          payment_status: nextPaymentStatus as TablesUpdate<"orders">["payment_status"],
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("status", seenStatus)
        .select("id")
        .maybeSingle();
      if (resetErr) throw resetErr;
      if (!reset) return fail(describeConcurrentChange(before.status), 409);

      await recordAudit({
        actor,
        action: "update",
        entity: "orders",
        entityId: id,
        diff: { payment_reject_count: { from: before.payment_reject_count ?? 0, to: 0 } },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      if (before.user_id) {
        const payLink =
          before.payment_method && before.payment_method !== "cod"
            ? `/payment/${encodeURIComponent(before.payment_method)}?order=${encodeURIComponent(before.order_no)}`
            : "/account/orders";
        await notify({
          userId: before.user_id,
          audience: "user",
          kind: "order",
          title: `পুনরায় পেমেন্টের সুযোগ — ${before.order_no}`,
          body: "হেল্পলাইন থেকে আপনার পেমেন্ট চেষ্টা রিসেট করা হয়েছে। এখন আবার সঠিক TrxID জমা দিন।",
          link: payLink,
        }).catch(() => undefined);
      }

      return ok({
        id,
        status: before.status,
        payment_status: nextPaymentStatus,
        payment_reject_count: 0,
        payment_reject_reason: null,
        locked: false,
      });
    }

    const rejecting = action === "reject_payment";
    const patch: TablesUpdate<"orders"> = {};

    if (rejecting) {
      if (before.status === "cancelled") {
        return fail("এই অর্ডারটি ইতিমধ্যে বাতিল হয়ে গেছে", 409);
      }
      if (before.payment_status === "paid") {
        return fail("পরিশোধিত পেমেন্ট প্রত্যাখ্যান করা যায় না", 409);
      }
      const paySettings = await getPaymentSettings();
      const maxAttempts = paySettings.max_reject_attempts;
      const prevCount = Math.max(0, Number(before.payment_reject_count ?? 0));
      const nextCount = prevCount + 1;
      const remaining = Math.max(0, maxAttempts - nextCount);
      const reachedLimit = nextCount >= maxAttempts;
      const cleanReason =
        cancel_reason?.trim() || "প্রেরিত TrxID বা Sender Number যাচাই করে পাওয়া যায়নি";

      const prevHistory = Array.isArray(before.payment_reject_history)
        ? before.payment_reject_history
        : [];
      const nextHistory: PaymentRejectEntry[] = [
        ...prevHistory,
        {
          ref: before.payment_ref ?? null,
          reason: cleanReason,
          rejected_at: new Date().toISOString(),
          rejected_by: actor.id,
        },
      ].slice(-20);

      const shouldCancelOrder = reachedLimit && Boolean(cancel_order);

      const { data: rejected, error: rejErr } = await db()
        .from("orders")
        .update({
          payment_status: "failed",
          payment_reject_count: nextCount,
          payment_reject_reason: cleanReason,
          payment_reject_history: nextHistory as unknown as Json,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        /* Same conditional write: a rejection must not land on an order that
           was cancelled a moment ago. */
        .eq("status", seenStatus)
        .select("id")
        .maybeSingle();
      if (rejErr) throw rejErr;
      if (!rejected) return fail(describeConcurrentChange(before.status), 409);

      let finalStatus = before.status;
      let walletRefunded = 0;

      if (shouldCancelOrder) {
        const outcome = await cancelOrder(id, cleanReason, actor.id);
        if (outcome.result === "delivered") {
          return fail("ডেলিভারি হয়ে যাওয়া অর্ডার বাতিল করা যায় না", 409);
        }
        finalStatus = "cancelled";
        if (outcome.result === "cancelled") {
          walletRefunded = outcome.walletRefunded;
          await announceCancellation(before, cleanReason);
        }
      }

      await recordAudit({
        actor,
        action: "reject",
        entity: "orders",
        entityId: id,
        diff: {
          payment_status: { from: before.payment_status, to: "failed" },
          payment_reject_count: { from: prevCount, to: nextCount },
          payment_reject_reason: { from: before.payment_reject_reason ?? null, to: cleanReason },
          ...(shouldCancelOrder
            ? { status: { from: before.status, to: "cancelled" }, wallet_refunded: { from: 0, to: walletRefunded } }
            : {}),
        },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      if (before.user_id) {
        const payLink =
          !reachedLimit && before.payment_method && before.payment_method !== "cod"
            ? `/payment/${encodeURIComponent(before.payment_method)}?order=${encodeURIComponent(before.order_no)}`
            : "/account/orders";
        await notify({
          userId: before.user_id,
          audience: "user",
          kind: "order",
          title: reachedLimit
            ? shouldCancelOrder
              ? `সর্বোচ্চ ভুল চেষ্টায় অর্ডার বাতিল — ${before.order_no}`
              : `সর্বোচ্চ পেমেন্ট চেষ্টা শেষ — ${before.order_no}`
            : `পেমেন্ট তথ্য মেলেনি (${toBn(nextCount)}/${toBn(maxAttempts)}) — ${before.order_no}`,
          body: reachedLimit
            ? `কারণ: ${cleanReason} · ${toBn(nextCount)}/${toBn(maxAttempts)} বার ভুল তথ্য দেওয়া হয়েছে। সাহায্যের জন্য হেল্পলাইনে যোগাযোগ করুন।`
            : `কারণ: ${cleanReason} · আপনার আরও ${toBn(remaining)} বার চেষ্টা করার সুযোগ আছে। ${paySettings.help_note_bn}`,
          link: payLink,
          push: true,
        }).catch(() => undefined);
      }

      return ok({
        id,
        status: finalStatus,
        payment_status: "failed",
        payment_reject_count: nextCount,
        payment_reject_reason: cleanReason,
        payment_reject_history: nextHistory,
        max_attempts: maxAttempts,
        locked: reachedLimit,
        cancelled: shouldCancelOrder,
        cancel_reason: shouldCancelOrder ? cleanReason : before.cancel_reason ?? null,
        wallet_refunded: walletRefunded,
      });
    }

    if (status) patch.status = status;
    if (payment_status) {
      patch.payment_status = payment_status;
      if (payment_status === "paid") {
        patch.payment_reject_reason = null;
      }
    }

    /* Verifying the payment of an ALREADY CANCELLED order is allowed, and it is
       the step the panel prompts for ("verify payment, then refund if
       received"): the customer says they sent money for an order that was
       cancelled, so the money must be checked and, if it really arrived, sent
       back by hand. Verifying it therefore opens the refund request — it never
       marks anything refunded, because no gateway reversal exists here. */
    const verifyingCancelled =
      before.status === "cancelled" && payment_status === "paid" && before.refund_status !== "done";
    if (verifyingCancelled && before.refund_status !== "pending") {
      const paidOutsideWallet = Math.max(
        0,
        Math.round((Number(before.total ?? 0) - Number(before.wallet_used ?? 0)) * 100) / 100
      );
      if (paidOutsideWallet > 0) {
        patch.refund_status = "pending";
        patch.refund_amount = paidOutsideWallet;
      }
    }
    if (status === "cancelled" && cancel_reason?.trim()) patch.cancel_reason = cancel_reason.trim();
    if (!Object.keys(patch).length) return fail("আপডেট করার কিছু নেই", 422);

    /* order_cancel() has already put the stock, coupon and wallet money back.
       Moving that order forward again would ship goods that were never
       re-reserved or paid for (lib/order-status-guard.ts). */
    const statusGuard = guardAdminStatusPatch({ status: before.status }, patch);
    if (!statusGuard.ok) return fail(statusGuard.message, 409);
    /* A cancelled order's payment can still be settled — that is how a claimed
       TrxID becomes "money really arrived, so send it back". Nothing else on
       the row may move. */
    if (before.status === "cancelled") {
      const allowed = new Set(["payment_status", "payment_reject_reason", "refund_status", "refund_amount", "status"]);
      const stray = Object.keys(patch).filter((k) => !allowed.has(k));
      if (stray.length) {
        return fail("বাতিল হওয়া অর্ডারে শুধু পেমেন্ট/রিফান্ডের তথ্য বদলানো যায়", 409);
      }
    }

    /* ---------------------------------------------------------------------
       Cancelling is NOT a status update any more.
       ---------------------------------------------------------------------
       Now the whole thing — status, stock, coupon, wallet, sub_orders — is one
       locked transaction in order_cancel(). It answers "already" for a repeat
       or a race, and "delivered" for an order that is a finished sale.
       --------------------------------------------------------------------- */
    const cancelling = patch.status === "cancelled";

    if (cancelling) {
      const outcome = await cancelOrder(id, patch.cancel_reason ?? "", actor.id);

      if (outcome.result === "delivered") {
        return fail("ডেলিভারি হয়ে যাওয়া অর্ডার বাতিল করা যায় না — টাকা ফেরত দিতে চাইলে পেমেন্ট আলাদা ভাবে সামলান", 409);
      }

      const finalStatus = "cancelled";
      const after = await db()
        .from("orders")
        .select("id, order_no, status, payment_status, user_id, cancel_reason, refund_status, refund_amount")
        .eq("id", id)
        .maybeSingle();

      if (outcome.result === "cancelled") {
        await announceCancellation(before, patch.cancel_reason ?? "");

        /* Money was taken outside the wallet and has to go back by hand.
           Nothing is reversed automatically — this is the nudge. */
        if (outcome.refundStatus === "pending") {
          await notify({
            userId: before.user_id,
            audience: "user",
            kind: "order",
            title: `রিফান্ড প্রক্রিয়াধীন — ${before.order_no}`,
            body: `আপনার ${money(outcome.refundAmount, true)} রিফান্ড আমাদের টিম হাতে (bKash/Nagad/ব্যাংক) পাঠিয়ে দেবে · ওয়ালেটের ${money(
              outcome.walletRefunded,
              true
            )} এখনই ফেরত দেওয়া হয়েছে।`,
            link: "/account/orders",
            meta: { order_no: before.order_no, refund_status: "pending" },
            push: true,
          }).catch(() => undefined);

          await notifyAdmins({
            kind: "order",
            title: `রিফান্ড বাকি — ${before.order_no}`,
            body: `অর্ডার বাতিল হয়েছে, কিন্তু ${money(outcome.refundAmount, true)} গ্রাহককে হাতে ফেরত দিতে হবে — TrxID দিয়ে "রিফান্ড সম্পন্ন" করুন।`,
            link: `${ADMIN_BASE}/orders`,
            meta: { order_no: before.order_no, refund_status: "pending", refund_amount: outcome.refundAmount },
          }).catch(() => undefined);
        }
      }

      await recordAudit({
        actor,
        action: "deactivate",
        entity: "orders",
        entityId: id,
        diff: {
          status: { from: before.status, to: finalStatus },
          ...(patch.cancel_reason ? { cancel_reason: { from: before.cancel_reason ?? null, to: patch.cancel_reason } } : {}),
          ...(outcome.result === "cancelled"
            ? {
                wallet_refunded: { from: 0, to: outcome.walletRefunded },
                refund_status: { from: before.refund_status ?? null, to: outcome.refundStatus },
                refund_amount: { from: before.refund_amount ?? null, to: outcome.refundAmount },
              }
            : {}),
        },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      return ok({
        id,
        status: finalStatus,
        payment_status: after.data?.payment_status ?? before.payment_status,
        cancel_reason: after.data?.cancel_reason ?? patch.cancel_reason ?? null,
        already: outcome.result === "already",
        wallet_refunded: outcome.result === "cancelled" ? outcome.walletRefunded : 0,
        refund_status:
          after.data?.refund_status ??
          (outcome.result === "cancelled" ? outcome.refundStatus : null),
        refund_amount:
          after.data?.refund_amount ??
          (outcome.result === "cancelled" ? outcome.refundAmount : 0),
      });
    }

    /* ---- everything that is not a cancellation -------------------------
       The write carries the status this handler read. If the customer
       cancelled in between (or another staff member moved it), zero rows match
       and nothing is overwritten — the alternative is a shipped sale of goods
       whose stock, wallet credit and coupon were already given back. */
    const { data, error } = await db()
      .from("orders")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", seenStatus)
      .select("id, order_no, status, payment_status, user_id, refund_status, refund_amount")
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      /* Either it is gone, or it changed underneath us. Ask which, so the
         panel can say "this order was cancelled" rather than "not found". */
      const { data: now } = await db()
        .from("orders")
        .select("status")
        .eq("id", id)
        .maybeSingle();
      if (!now) return fail("অর্ডার পাওয়া যায়নি", 404);
      return fail(describeConcurrentChange(now.status), 409);
    }

    // The order's progress is the sellers' progress too — their dashboard
    // reads sub_orders.status, which used to stay "received" until delivery.
    if (patch.status) {
      await db()
        .from("sub_orders")
        .update({ status: patch.status as "received" | "packing" | "shipped" | "delivered", updated_at: new Date().toISOString() })
        .eq("order_id", id)
        .in("status", ["received", "packing", "shipped"]);
    }

    const auditAction =
      patch.payment_status === "paid" && before.payment_status !== "paid" ? "verify" : "update";
    await recordAudit({
      actor,
      action: auditAction,
      entity: "orders",
      entityId: id,
      diff: diffOf(before as unknown as Record<string, unknown>, { ...patch, cancel_reason: patch.cancel_reason ?? undefined }),
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    // marking an order delivered invites per-supplier reviews (section A)
    if (patch.status === "delivered" && data.user_id) {
      await notify({
        userId: data.user_id as string,
        audience: "user",
        kind: "order",
            title: "পণ্য পেয়েছেন? রিভিউ দিন",
        body: `অর্ডার ${data.order_no} ডেলিভারি সম্পন্ন। প্রতিটি সেলার ও পণ্যকে আলাদাভাবে রেটিং দিন।`,
        link: `/account/orders/${id}/review`,
        meta: { orderId: id, cta: "review" },
        push: true,
      }).catch(() => undefined);
    }

    // The customer should hear about a money decision either way
    if (data.user_id && patch.payment_status && patch.payment_status !== before.payment_status) {
      const paid = patch.payment_status === "paid";
      const netAmt = computeOrderMoney(before).netPayable;
      await notify({
        userId: data.user_id as string,
        audience: "user",
        kind: "order",
        title: paid ? `পেমেন্ট গৃহীত — ${data.order_no}` : `পেমেন্ট গৃহীত হয়নি — ${data.order_no}`,
        body: paid
          ? `আপনার ${money(netAmt, true)} পেমেন্ট যাচাই হয়েছে, অর্ডার প্রসেস হচ্ছে।`
          : (patch.cancel_reason as string | undefined) || "প্রেরিত TrxID যাচাই হয়নি। সঠিক তথ্য দিয়ে নতুন অর্ডার করুন।",
        link: "/account/orders",
      }).catch(() => undefined);
    }

    return ok({
      id: data.id,
      status: data.status,
      payment_status: data.payment_status,
      cancel_reason: patch.cancel_reason ?? null,
      /* Verifying the payment of a cancelled order opens a manual refund — say
         so, so the panel can show the next step instead of an empty success. */
      refund_status: data.refund_status ?? null,
      refund_amount: data.refund_amount ?? null,
    });
  } catch (error) {
    if (error instanceof OrderActionError) return fail(error.message, error.status);
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("অনুমতি নেই", 401);
    if (code === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}

/**
 * DELETE /api/foisal/orders?id=<uuid>  — orders.write
 *
 * "Remove this order from the history": test orders, duplicates, a customer
 * asking for it to be gone. The audit log keeps a full snapshot of the row.
 *
 * WHAT WAS WRONG BEFORE THIS
 * --------------------------------------------------------------------------
 * This handler restored the stock and the coupon and then deleted the row. It
 * never touched the wallet. An order that had spent ৳300 of wallet credit could
 * be deleted — the customer stayed ৳300 poorer, and because
 * `wallet_transactions.order_id` is `on delete set null`, the ledger row lost
 * the very link that would prove the debit had happened. The money was simply
 * gone, with no record to reconstruct it from.
 *
 * It also deleted a paid-but-undelivered order on request, which destroys the
 * only link between the customer's money and their purchase.
 *
 * Now the whole thing is one transaction in `order_delete()`: refund the wallet
 * if (and only if) the ledger holds a real debit, restore stock and coupon,
 * void the sub_orders, delete the row, and write the audit entry *inside* the
 * transaction. It refuses:
 *   • a delivered order — that is a sale, not a mistake (409 ORDER_DELIVERED)
 *   • a paid, undelivered order — resolve the payment first
 *     (409 ORDER_PAYMENT_UNRESOLVED)
 */
export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("orders.write");
    if (!(await canDeleteRecords(actor))) {
      return fail("অর্ডার ডিলিট করার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return fail("আইডি দিন", 422);

    const { data: before, error: loadError } = await db()
      .from("orders")
      .select("id, order_no, status, payment_status, payment_ref, user_id, coupon_code, total, wallet_used, cancel_reason")
      .eq("id", id)
      .maybeSingle<OrderRow>();
    if (loadError) throw loadError;
    if (!before) return fail("অর্ডার পাওয়া যায়নি", 404);

    // Main admin can permanently delete delivered/paid orders too (matching the confirm modal).
    // Non-admins explicitly granted `records.delete` may only delete undelivered, unpaid orders.
    const outcome = await deleteOrder(id, actor.id, actor.role === "admin");

    /* The RPC writes the audit row itself, inside the transaction, so it can
       never record a delete that was rolled back. Nothing is added here — a
       second record would only duplicate it. */
    return ok({
      id,
      order_no: outcome.orderNo || before.order_no,
      deleted: true,
      restocked_items: outcome.stockRestored,
      coupon_restored: outcome.couponRestored,
      wallet_refunded: outcome.walletRefunded,
    });
  } catch (error) {
    if (error instanceof OrderActionError) return fail(error.message, error.status);
    return handleError(error);
  }
}

/** Order counts + revenue grouped by day, used by the reports page. */
export async function GET(req: Request) {
  try {
    await requirePermission("reports.view");
    const days = Math.min(180, Number(new URL(req.url).searchParams.get("days") ?? 30) || 30);

    const since = new Date();
    since.setDate(since.getDate() - days);

    const { data, error } = await db()
      .from("orders")
      .select("id, subtotal, delivery_charge, discount, wallet_used, total, status, payment_status, payment_method, created_at")
      .gte("created_at", since.toISOString())
      .order("created_at", { ascending: true });

    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("অনুমতি নেই", 401);
    if (code === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}
