import { db } from "@/lib/db";
import type { Json, TablesUpdate } from "@/lib/database.types";
import type { PaymentRejectEntry } from "@/lib/types";
import { canDeleteRecords, clientIp, fail, handleError, ok, requirePermission } from "@/lib/api";
import { diffOf, recordAudit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { getPaymentSettings } from "@/lib/site-settings";
import { preOrderUpdateSchema } from "@/lib/validation";
import { PREORDER_STATUSES, formatShortDate, weekdayLabelBn } from "@/lib/preorder-helpers";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePermission("orders.read");
    const url = new URL(req.url);
    const status = url.searchParams.get("status")?.trim() || "";
    const q = url.searchParams.get("q")?.trim() || "";

    let query = db()
      .from("pre_orders")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300);

    if (status && PREORDER_STATUSES.some((s) => s.key === status)) {
      query = query.eq("status", status);
    }
    if (q) {
      const safe = q.replace(/[%,()]/g, " ").trim();
      if (safe) {
        query = query.or(
          `preorder_no.ilike.%${safe}%,customer_name.ilike.%${safe}%,customer_phone.ilike.%${safe}%,product_name_bn.ilike.%${safe}%`
        );
      }
    }

    const { data, error } = await query;
    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401) return fail("অনুমতি নেই", 401);
    if (status === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("orders.write");
    const input = preOrderUpdateSchema.parse(await req.json());

    const client = db();
    const { data: before, error: loadErr } = await client
      .from("pre_orders")
      .select("*")
      .eq("id", input.id)
      .maybeSingle();

    if (loadErr) throw loadErr;
    if (!before) return fail("প্রি-অর্ডার পাওয়া যায়নি", 404);

    if (input.action === "reset_payment_attempts") {
      const nextPaymentStatus = before.payment_status === "failed" ? "pending" : before.payment_status;
      const { data: updated, error: resetErr } = await client
        .from("pre_orders")
        .update({
          payment_reject_count: 0,
          payment_reject_reason: null,
          payment_status: nextPaymentStatus,
        })
        .eq("id", input.id)
        .select("*")
        .single();
      if (resetErr) throw resetErr;

      await recordAudit({
        actor,
        action: "update",
        entity: "pre_orders",
        entityId: input.id,
        diff: { payment_reject_count: { from: before.payment_reject_count ?? 0, to: 0 } },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      if (before.user_id || before.customer_phone) {
        const payLink =
          before.payment_method && before.payment_method !== "cod"
            ? `/payment/${encodeURIComponent(before.payment_method)}?preorder=${encodeURIComponent(before.preorder_no)}`
            : `/products/${before.product_slug}`;
        await notify({
          userId: before.user_id ?? null,
          kind: "payment",
          title: `পুনরায় পেমেন্টের সুযোগ — #${before.preorder_no}`,
          body: "হেল্পলাইন থেকে আপনার প্রি-অর্ডার পেমেন্ট চেষ্টা রিসেট করা হয়েছে। এখন আবার সঠিক TrxID জমা দিন।",
          link: payLink,
          phone: before.customer_phone,
          email: before.customer_email || undefined,
          storeInApp: Boolean(before.user_id),
        }).catch(() => undefined);
      }

      return ok(updated);
    }

    if (input.action === "reject_payment") {
      if (before.status === "cancelled") {
        return fail("এই প্রি-অর্ডারটি ইতিমধ্যে বাতিল হয়ে গেছে", 409);
      }
      if (before.payment_status === "paid") {
        return fail("পরিশোধিত পেমেন্ট প্রত্যাখ্যান করা যায় না", 409);
      }
      const paySettings = await getPaymentSettings();
      const maxAttempts = paySettings.max_reject_attempts;
      const prevCount = Math.max(0, Number(before.payment_reject_count ?? 0));
      const nextCount = prevCount + 1;
      const remaining = Math.max(0, maxAttempts - nextCount);
      const cleanReason =
        input.reject_reason?.trim() || "প্রেরিত TrxID বা Sender Number যাচাই করে পাওয়া যায়নি";
      const prevHistory = Array.isArray(before.payment_reject_history)
        ? (before.payment_reject_history as unknown as PaymentRejectEntry[])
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

      const { data: updated, error: rejErr } = await client
        .from("pre_orders")
        .update({
          payment_status: "failed",
          payment_reject_count: nextCount,
          payment_reject_reason: cleanReason,
          payment_reject_history: nextHistory as unknown as Json,
        })
        .eq("id", input.id)
        .select("*")
        .single();
      if (rejErr) throw rejErr;

      await recordAudit({
        actor,
        action: "update",
        entity: "pre_orders",
        entityId: input.id,
        diff: {
          payment_status: { from: before.payment_status, to: "failed" },
          payment_reject_count: { from: prevCount, to: nextCount },
        },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      if (before.user_id || before.customer_phone) {
        const payLink =
          before.payment_method && before.payment_method !== "cod"
            ? `/payment/${encodeURIComponent(before.payment_method)}?preorder=${encodeURIComponent(before.preorder_no)}`
            : `/products/${before.product_slug}`;
        const bodyText =
          remaining > 0
            ? `কারণ: ${cleanReason}। আরও ${remaining} বার সঠিক TrxID জমা দেওয়ার সুযোগ আছে।`
            : `কারণ: ${cleanReason}। সর্বোচ্চ চেষ্টা (${maxAttempts}) শেষ — সহায়তার জন্য হেল্পলাইনে যোগাযোগ করুন।`;
        await notify({
          userId: before.user_id ?? null,
          kind: "payment",
          title: `প্রি-অর্ডার পেমেন্ট প্রত্যাখ্যাত — #${before.preorder_no}`,
          body: bodyText,
          link: payLink,
          phone: before.customer_phone,
          email: before.customer_email || undefined,
          storeInApp: Boolean(before.user_id),
        }).catch(() => undefined);
      }

      return ok(updated);
    }

    const patch: TablesUpdate<"pre_orders"> = {};
    if (input.status !== undefined) patch.status = input.status;
    if (input.payment_status !== undefined) patch.payment_status = input.payment_status;
    if (input.admin_note !== undefined) patch.admin_note = input.admin_note || null;
    if (input.preferred_date !== undefined) {
      patch.preferred_date = input.preferred_date;
      patch.preferred_day = weekdayLabelBn(input.preferred_date);
    }

    if (!Object.keys(patch).length) {
      return fail("কোনো পরিবর্তন দেওয়া হয়নি", 422);
    }

    const { data: updated, error: updateErr } = await client
      .from("pre_orders")
      .update(patch)
      .eq("id", input.id)
      .select("*")
      .single();

    if (updateErr) throw updateErr;

    await recordAudit({
      actor,
      action: "update",
      entity: "pre_orders",
      entityId: input.id,
      diff: diffOf(before as Record<string, unknown>, patch as Record<string, unknown>),
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    if (input.payment_status && input.payment_status !== before.payment_status) {
      const payLabel =
        input.payment_status === "paid"
          ? "পরিশোধিত"
          : input.payment_status === "refunded"
            ? "রিফান্ড করা হয়েছে"
            : input.payment_status === "failed"
              ? "ব্যর্থ"
              : "অপেক্ষমান";
      if (before.user_id || before.customer_phone) {
        await notify({
          userId: before.user_id ?? null,
          kind: "payment",
          title: `প্রি-অর্ডার #${before.preorder_no} পেমেন্ট: ${payLabel}`,
          body: `${before.product_name_bn} · মোট ৳${before.total}`,
          link: `/products/${before.product_slug}`,
          phone: before.customer_phone,
          email: before.customer_email || undefined,
          storeInApp: Boolean(before.user_id),
        }).catch(() => undefined);
      }
    }

    if (input.status && input.status !== before.status) {
      const label = PREORDER_STATUSES.find((s) => s.key === input.status)?.label ?? input.status;
      if (before.user_id || before.customer_phone) {
        await notify({
          userId: before.user_id ?? null,
          kind: "order",
          title: `প্রি-অর্ডার #${before.preorder_no}: ${label}`,
          body: `${before.product_name_bn} · ডেলিভারি: ${weekdayLabelBn(updated.preferred_date)}, ${formatShortDate(updated.preferred_date, true)}${input.admin_note ? ` · ${input.admin_note}` : ""}`,
          link: `/products/${before.product_slug}`,
          phone: before.customer_phone,
          email: before.customer_email || undefined,
          storeInApp: Boolean(before.user_id),
        }).catch(() => undefined);
      }
    }

    return ok(updated);
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401) return fail("অনুমতি নেই", 401);
    if (status === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("orders.write");
    if (!(await canDeleteRecords(actor))) {
      return fail(
        "প্রি-অর্ডার মুছে ফেলার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।",
        403
      );
    }

    const id = new URL(req.url).searchParams.get("id");
    if (!id) return fail("প্রি-অর্ডার আইডি দিন", 422);

    const { data: existing } = await db()
      .from("pre_orders")
      .select("id, preorder_no, product_name_bn, status, payment_status, payment_ref, total")
      .eq("id", id)
      .maybeSingle();

    if (!existing) return fail("প্রি-অর্ডার পাওয়া যায়নি", 404);

    // Match general order delete rules: main admin may permanently delete any
    // pre-order (including delivered/paid); non-admins granted `records.delete`
    // may only delete undelivered, unpaid pre-orders.
    if (
      actor.role !== "admin" &&
      (existing.status === "delivered" || existing.payment_status === "paid")
    ) {
      return fail(
        "ডেলিভার্ড বা পরিশোধিত প্রি-অর্ডার শুধুমাত্র মেইন অ্যাডমিন মুছতে পারবেন।",
        403
      );
    }

    const { error } = await db().from("pre_orders").delete().eq("id", id);
    if (error) throw error;

    // Release claimed TrxID references so deleted test/wrong pre-orders don't
    // leave orphaned payment locks behind.
    const { data: releasedRefs } = await db()
      .from("payment_refs")
      .delete()
      .eq("kind", "preorder")
      .eq("target_id", id)
      .select("id");

    await recordAudit({
      actor,
      action: "delete",
      entity: "pre_orders",
      entityId: id,
      diff: {
        preorder_no: { from: existing.preorder_no, to: null },
        status: { from: existing.status, to: null },
        payment_status: { from: existing.payment_status, to: null },
        payment_ref: { from: existing.payment_ref ?? null, to: null },
        total: { from: existing.total, to: null },
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    return ok({
      id,
      preorder_no: existing.preorder_no,
      deleted: true,
      payment_refs_released: releasedRefs?.length ?? 0,
    });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401) return fail("অনুমতি নেই", 401);
    if (status === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}
