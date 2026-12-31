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
 * "Reset this seller's payments" (audit F6). Runs as ONE database transaction
 * in public.seller_payments_reset() (audit/sql/20_admin.sql):
 *   • main admin only
 *   • refused while any customer order holding this seller's items is live,
 *     paid, refunded or waiting for a refund — those go through the normal
 *     cancel / refund / order-delete path first. Wiping payout rows next to
 *     real sales would otherwise show the seller as owed money already paid.
 *   • otherwise deletes the seller's payouts, sub_orders and their items and
 *     re-totals the (already cancelled, unpaid) orders.
 * Products, farms and reviews are never touched.
 */
export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("payouts.write");
    if (actor.role !== "admin" || !(await canDeleteRecords(actor))) {
      return fail("সেলারের পেমেন্ট রেকর্ড রিসেট করার অনুমতি শুধু মেইন অ্যাডমিনের।", 403);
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

    const { data: result, error: resetError } = await client.rpc("seller_payments_reset" as never, {
      p_seller: seller_id,
      p_actor: actor.id,
    } as never);

    if (resetError) {
      const message = resetError.message ?? "";
      const blocked = /SELLER_RESET_BLOCKED:([^\s]*)/.exec(message);
      if (blocked) {
        const orders = blocked[1].split(",").filter(Boolean);
        return fail(
          `এই সেলারের ${toBn(orders.length)}টি অর্ডার এখনো চালু, পরিশোধিত বা রিফান্ডের অপেক্ষায় (${orders
            .slice(0, 5)
            .join(", ")}${orders.length > 5 ? " …" : ""}) — আগে অর্ডার পেজ থেকে সেগুলো বাতিল/রিফান্ড করুন, তারপর রিসেট করুন।`,
          409
        );
      }
      if (/SELLER_NOT_FOUND/.test(message)) return fail("সেলার পাওয়া যায়নি", 404);
      if (/PERMISSION_ADMIN_ONLY|PERMISSION_FORBIDDEN/.test(message)) {
        return fail("সেলারের পেমেন্ট রেকর্ড রিসেট করার অনুমতি শুধু মেইন অ্যাডমিনের।", 403);
      }
      if (/function .*seller_payments_reset|Could not find the function/i.test(message)) {
        return fail("ডেটাবেসে seller_payments_reset() নেই — audit/sql/20_admin.sql চালান।", 503);
      }
      throw resetError;
    }

    const removed = (result ?? {}) as {
      seller_payouts?: number;
      order_items?: number;
      sub_orders?: number;
      retotalled_orders?: string[];
      emptied_orders?: string[];
    };

    await recordAudit({
      actor,
      action: "delete",
      entity: "sellers",
      entityId: seller_id,
      diff: {
        seller: seller.name_bn,
        sub_orders: removed.sub_orders ?? 0,
        order_items: removed.order_items ?? 0,
        seller_payouts: removed.seller_payouts ?? 0,
        retotalled_orders: removed.retotalled_orders ?? [],
        cancelled_orders: removed.emptied_orders ?? [],
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    refreshPayoutPages();

    return ok({
      seller: { id: seller.id, name_bn: seller.name_bn },
      removed: {
        sub_orders: removed.sub_orders ?? 0,
        order_items: removed.order_items ?? 0,
        seller_payouts: removed.seller_payouts ?? 0,
      },
      retotalled_orders: removed.retotalled_orders ?? [],
      cancelled_orders: removed.emptied_orders ?? [],
    });
  } catch (error) {
    return handleError(error);
  }
}
