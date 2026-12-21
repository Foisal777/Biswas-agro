import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { canDeleteRecords, clientIp, created, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { ADMIN_BASE } from "@/lib/paths";
import { toBn } from "@/lib/format";

export const dynamic = "force-dynamic";

const METHOD_LABEL: Record<string, string> = {
  bkash: "bKash",
  nagad: "Nagad",
  bank: "ব্যাংক",
  cash: "ক্যাশ",
};

const createPayoutSchema = z.object({
  seller_id: z.string().uuid("সেলার নির্বাচন করুন"),
  amount: z.coerce.number().positive("টাকার পরিমাণ ০-এর বেশি হতে হবে").max(10_000_000),
  method: z.enum(["bkash", "nagad", "bank", "cash"]).default("bkash"),
  reference: z.string().trim().max(120).optional().or(z.literal("")),
  status: z.enum(["paid", "pending"]).default("paid"),
  note: z.string().trim().max(400).optional().or(z.literal("")),
});

const updatePayoutSchema = z.object({
  id: z.string().uuid("পেআউট আইডি দিন"),
  status: z.enum(["paid", "pending", "failed"]),
  reference: z.string().trim().max(120).optional().or(z.literal("")),
  note: z.string().trim().max(400).optional().or(z.literal("")),
});

const deleteSchema = z.object({
  seller_id: z.string().uuid(),
});

type SubRow = { id: string; order_id: string; sub_no: string; seller_earning: number | string };
type ItemRow = { price: number | string; quantity: number };

function refreshPayoutPages() {
  try {
    revalidatePath(`${ADMIN_BASE}/seller-sales`);
    revalidatePath("/seller");
  } catch {
    /* ignore outside request context */
  }
}

/**
 * POST /api/foisal/seller-payments — record a payout to a seller (paid or pending).
 * Updates the seller's paidOut/payable balance immediately, writes an audit log
 * entry, and notifies the seller in-app.
 */
export async function POST(req: Request) {
  try {
    const actor = await requirePermission("payouts.write");
    const data = createPayoutSchema.parse(await req.json());
    const client = db();

    const { data: seller, error: sellerError } = await client
      .from("sellers")
      .select("id, user_id, name_bn, phone")
      .eq("id", data.seller_id)
      .maybeSingle();
    if (sellerError) throw sellerError;
    if (!seller) return fail("সেলার পাওয়া যায়নি", 404);

    const amount = Math.round(data.amount * 100) / 100;
    const nowIso = new Date().toISOString();

    const { data: payout, error } = await client
      .from("seller_payouts")
      .insert({
        seller_id: data.seller_id,
        amount,
        method: data.method,
        reference: data.reference || null,
        status: data.status,
        note: data.note || null,
        paid_at: data.status === "paid" ? nowIso : null,
        created_by: actor.id,
      })
      .select("id, seller_id, amount, method, reference, status, note, paid_at, created_at")
      .single();

    if (error) throw error;

    await recordAudit({
      actor,
      action: "create",
      entity: "seller_payouts",
      entityId: payout.id,
      diff: {
        seller: seller.name_bn,
        amount,
        method: data.method,
        status: data.status,
        reference: data.reference || null,
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    if (seller.user_id) {
      const mLabel = METHOD_LABEL[data.method] ?? data.method;
      const amtBn = `৳${toBn(Math.round(amount).toLocaleString("en-US"))}`;
      await notify({
        userId: seller.user_id,
        audience: "seller",
        kind: "payment",
        title: data.status === "paid" ? `${amtBn} পেমেন্ট সম্পন্ন হয়েছে` : `${amtBn} পেমেন্ট প্রক্রিয়াধীন`,
        body: [mLabel, data.reference ? `TrxID: ${data.reference}` : null, data.note || null]
          .filter(Boolean)
          .join(" · "),
        link: "/seller",
      }).catch(() => undefined);
    }

    refreshPayoutPages();
    return created(payout);
  } catch (error) {
    return handleError(error);
  }
}

/**
 * PATCH /api/foisal/seller-payments — update a payout's status (e.g. pending → paid/failed),
 * reference/TrxID, or note.
 */
export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("payouts.write");
    const data = updatePayoutSchema.parse(await req.json());
    const client = db();

    const { data: existing, error: fetchError } = await client
      .from("seller_payouts")
      .select("id, seller_id, amount, method, status, reference, note, paid_at")
      .eq("id", data.id)
      .maybeSingle();
    if (fetchError) throw fetchError;
    if (!existing) return fail("পেআউট রেকর্ড পাওয়া যায়নি", 404);

    const paidAt =
      data.status === "paid"
        ? existing.paid_at ?? new Date().toISOString()
        : null;

    const patch: {
      status: string;
      paid_at: string | null;
      updated_at: string;
      reference?: string | null;
      note?: string | null;
    } = {
      status: data.status,
      paid_at: paidAt,
      updated_at: new Date().toISOString(),
    };
    if (data.reference !== undefined) patch.reference = data.reference || null;
    if (data.note !== undefined) patch.note = data.note || null;

    const { data: updated, error } = await client
      .from("seller_payouts")
      .update(patch)
      .eq("id", data.id)
      .select("id, seller_id, amount, method, reference, status, note, paid_at, created_at")
      .single();
    if (error) throw error;

    await recordAudit({
      actor,
      action: "update",
      entity: "seller_payouts",
      entityId: data.id,
      diff: {
        from_status: existing.status,
        to_status: data.status,
        reference: patch.reference ?? existing.reference,
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    if (existing.status !== "paid" && data.status === "paid") {
      const { data: seller } = await client
        .from("sellers")
        .select("user_id")
        .eq("id", existing.seller_id)
        .maybeSingle();
      if (seller?.user_id) {
        const amtBn = `৳${toBn(Math.round(Number(updated.amount)).toLocaleString("en-US"))}`;
        const mLabel = METHOD_LABEL[updated.method ?? ""] ?? updated.method ?? "";
        await notify({
          userId: seller.user_id,
          audience: "seller",
          kind: "payment",
          title: `${amtBn} পেমেন্ট সম্পন্ন হয়েছে`,
          body: [mLabel, updated.reference ? `TrxID: ${updated.reference}` : null]
            .filter(Boolean)
            .join(" · "),
          link: "/seller",
        }).catch(() => undefined);
      }
    }

    refreshPayoutPages();
    return ok(updated);
  } catch (error) {
    return handleError(error);
  }
}

/**
 * DELETE /api/foisal/seller-payments  { seller_id }
 *
 * "Reset this seller's payments": wipes the seller's sub_orders, order_items
 * and seller_payouts without touching products/farms/reviews.
 */
export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("payouts.write");
    if (!(await canDeleteRecords(actor))) {
      return fail(
        "সেলার পেমেন্ট রেকর্ড রিসেট করার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।",
        403
      );
    }
    const { seller_id } = deleteSchema.parse(await req.json());

    const client = db();

    const { data: seller, error: sellerError } = await client
      .from("sellers")
      .select("id, name_bn, phone")
      .eq("id", seller_id)
      .maybeSingle();
    if (sellerError) throw sellerError;
    if (!seller) return fail("সেলার পাওয়া যায়নি", 404);

    const { data: subs, error: subError } = await client
      .from("sub_orders")
      .select("id, order_id, sub_no, seller_earning")
      .eq("seller_id", seller_id);
    if (subError) throw subError;

    const subRows = (subs ?? []) as unknown as SubRow[];
    const subIds = subRows.map((s) => s.id);
    const affectedOrderIds = Array.from(new Set(subRows.map((s) => s.order_id)));

    const { count: payoutCount, error: payoutError } = await client
      .from("seller_payouts")
      .delete()
      .eq("seller_id", seller_id)
      .select("id");
    if (payoutError) throw payoutError;

    let itemCount: number | null = 0;
    if (subIds.length) {
      const { count, error } = await client
        .from("order_items")
        .delete()
        .in("sub_order_id", subIds)
        .select("id");
      if (error) throw error;
      itemCount = count ?? 0;
    }

    const { count: subCount, error: subDeleteError } = await client
      .from("sub_orders")
      .delete()
      .eq("seller_id", seller_id)
      .select("id");
    if (subDeleteError) throw subDeleteError;

    const retotalled: string[] = [];
    const cancelled: string[] = [];
    for (const orderId of affectedOrderIds) {
      const { data: order, error: orderError } = await client
        .from("orders")
        .select("id, order_no, subtotal, delivery_charge, discount, total, status")
        .eq("id", orderId)
        .maybeSingle();
      if (orderError) throw orderError;
      if (!order) continue;

      const { data: rest, error: restError } = await client
        .from("order_items")
        .select("price, quantity")
        .eq("order_id", orderId);
      if (restError) throw restError;

      const remaining = (rest ?? []) as unknown as ItemRow[];
      const subtotal =
        Math.round(remaining.reduce((sum, i) => sum + Number(i.price ?? 0) * Number(i.quantity ?? 0), 0) * 100) / 100;

      if (remaining.length === 0) {
        await client
          .from("orders")
          .update({
            subtotal: 0,
            total: 0,
            status: "cancelled",
            cancel_reason: "সেলারের পেমেন্ট রেকর্ড অ্যাডমিন রিসেট করেছেন",
            updated_at: new Date().toISOString(),
          })
          .eq("id", orderId);
        cancelled.push(order.order_no);
      } else {
        const total = Math.max(
          0,
          Math.round((subtotal + Number(order.delivery_charge ?? 0) - Number(order.discount ?? 0)) * 100) / 100
        );
        await client
          .from("orders")
          .update({ subtotal, total, updated_at: new Date().toISOString() })
          .eq("id", orderId);
        retotalled.push(order.order_no);
      }
    }

    await recordAudit({
      actor,
      action: "delete",
      entity: "sellers",
      entityId: seller_id,
      diff: {
        seller: seller.name_bn,
        sub_orders: subCount ?? 0,
        order_items: itemCount ?? 0,
        seller_payouts: payoutCount ?? 0,
        retotalled_orders: retotalled,
        cancelled_orders: cancelled,
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    refreshPayoutPages();

    return ok({
      seller: { id: seller.id, name_bn: seller.name_bn },
      removed: {
        sub_orders: subCount ?? 0,
        order_items: itemCount ?? 0,
        seller_payouts: payoutCount ?? 0,
      },
      retotalled_orders: retotalled,
      cancelled_orders: cancelled,
    });
  } catch (error) {
    return handleError(error);
  }
}
