import { z } from "zod";
import { db } from "@/lib/db";
import { canDeleteRecords, clientIp, fail, handleError, ok, requirePermission } from "@/lib/api";
import { diffOf, recordAudit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { grantPremiumProfile, premiumTermBase } from "@/lib/premium";
import { getPaymentSettings } from "@/lib/site-settings";

export const dynamic = "force-dynamic";

/* ==========================================================================
   /api/foisal/premium-subscriptions
   --------------------------------------------------------------------------
   GET    → pending-payment head count for the admin sidebar badge.
   PATCH  → approve | reject_payment | reset_payment_attempts | reject
     • approve                → status=active, grants plan duration, notifies user
     • reject_payment         → increments payment_reject_count, appends to
                                payment_reject_history, keeps status=pending
                                while attempts < max_attempts (3–5 configurable
                                per subscription or from payments.max_reject_attempts),
                                and notifies user with a direct resubmit link
     • reset_payment_attempts → resets payment_reject_count=0, clears reject
                                reason, optionally sets max_attempts (3..10),
                                and reopens pending/cancelled row to pending
     • reject                 → permanently cancels pending row with reason
   DELETE → permanently removes a subscription row (gated by records.delete;
            active/grace rows are restricted to main admin only), records a
            full audit_log snapshot, and removes orphaned payment_refs rows.
   ========================================================================== */

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("approve"),
    id: z.string().uuid(),
    /** what the admin saw in the SMS/app — stored verbatim on payment_ref */
    reference: z.string().trim().max(160).optional(),
  }),
  z.object({
    action: z.literal("reject_payment"),
    id: z.string().uuid(),
    reason: z.string().trim().min(2, "কারণ লিখতে হবে").max(300),
    /** optional per-subscription retry cap (e.g. 3, 4, or 5) */
    max_attempts: z.coerce.number().int().min(1).max(10).optional(),
    /** when true (or on final strike if requested), also cancel the subscription */
    cancel_subscription: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("reset_payment_attempts"),
    id: z.string().uuid(),
    /** optional fresh retry cap (defaults to existing or global setting) */
    max_attempts: z.coerce.number().int().min(1).max(10).optional(),
  }),
  z.object({
    action: z.literal("reject"),
    id: z.string().uuid(),
    reason: z.string().trim().min(2, "কারণ লিখতে হবে").max(300),
  }),
]);

type RejectHistoryEntry = {
  trx: string | null;
  reason: string;
  rejected_at: string;
  rejected_by: string;
};

type SubRow = {
  id: string;
  sub_no: string;
  user_id: string;
  plan_id: string | null;
  plan_name_bn: string;
  tier: "basic" | "full";
  amount: number | string;
  status: "pending" | "active" | "grace" | "expired" | "cancelled";
  started_at: string | null;
  expires_at: string | null;
  payment_method: string | null;
  payment_ref: string | null;
  cancel_reason: string | null;
  payment_reject_count?: number | null;
  payment_reject_reason?: string | null;
  payment_reject_history?: RejectHistoryEntry[] | null;
  payment_max_attempts?: number | null;
};

const DAY = 86_400_000;

function isMissingColumnError(err: unknown): boolean {
  const msg = String((err as { message?: string; code?: string } | null)?.message ?? "");
  const code = String((err as { code?: string } | null)?.code ?? "");
  return code === "42703" || code === "PGRST204" || /payment_reject_|payment_max_attempts/i.test(msg);
}

async function revokeOrphanPremiumRole(client: ReturnType<typeof db>, userId: string, nowIso: string) {
  const [{ data: others }, { data: profile }] = await Promise.all([
    client
      .from("user_subscriptions")
      .select("id, expires_at")
      .eq("user_id", userId)
      .in("status", ["active", "grace"])
      .gt("expires_at", nowIso)
      .limit(1),
    client.from("profiles").select("role").eq("id", userId).maybeSingle(),
  ]);
  if (!others?.length && profile?.role === "premium") {
    await client
      .from("profiles")
      .update({ role: "customer", premium_until: null })
      .eq("id", userId)
      .eq("role", "premium");
  }
}

async function loadSub(client: ReturnType<typeof db>, id: string): Promise<SubRow | null> {
  const full = await client
    .from("user_subscriptions")
    .select(
      "id, sub_no, user_id, plan_id, plan_name_bn, tier, amount, status, started_at, expires_at, payment_method, payment_ref, cancel_reason, payment_reject_count, payment_reject_reason, payment_reject_history, payment_max_attempts"
    )
    .eq("id", id)
    .maybeSingle<SubRow>();

  if (!full.error) return full.data ?? null;
  if (!isMissingColumnError(full.error)) throw full.error;

  const basic = await client
    .from("user_subscriptions")
    .select(
      "id, sub_no, user_id, plan_id, plan_name_bn, tier, amount, status, started_at, expires_at, payment_method, payment_ref, cancel_reason"
    )
    .eq("id", id)
    .maybeSingle<SubRow>();
  if (basic.error) throw basic.error;
  return basic.data ?? null;
}

function bnDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
}

function resubmitHref(sub: SubRow): string {
  const method = (sub.payment_method || "").trim().toLowerCase();
  if (!method || method === "cod" || method === "sslcommerz") return "/account/premium";
  return `/payment/${encodeURIComponent(method)}?sub=${encodeURIComponent(sub.sub_no)}`;
}

export async function GET() {
  try {
    await requirePermission("premium.manage");
    const { count, error } = await db()
      .from("user_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    if (error) throw error;
    return ok({ pending: count ?? 0 });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if (code === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return ok({ pending: 0 });
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("premium.manage");
    const body = schema.parse(await req.json());

    const client = db();
    const before = await loadSub(client, body.id);
    if (!before) return fail("সাবস্ক্রিপশনটি পাওয়া যায়নি", 404);

    const now = new Date();
    const nowIso = now.toISOString();
    const paySettings = await getPaymentSettings();
    const baseMaxAttempts =
      typeof before.payment_max_attempts === "number" && before.payment_max_attempts >= 1
        ? Math.min(10, Math.round(before.payment_max_attempts))
        : paySettings.max_reject_attempts;

    /* ── approve ─────────────────────────────────────────────────────── */
    if (body.action === "approve") {
      if (before.status === "active") {
        return ok({ already: true, subscription: before });
      }
      if (before.status === "cancelled") {
        return fail(
          "বাতিল হওয়া সাবস্ক্রিপশন সরাসরি চালু করা যায় না — আগে 'আবার সুযোগ দিন' চাপুন বা গ্রাহক নতুন করে প্ল্যান নেবেন",
          409
        );
      }

      const { data: plan } = await client
        .from("plans")
        .select("duration_days")
        .eq("id", before.plan_id ?? "")
        .maybeSingle();
      const durationDays = Number(plan?.duration_days) > 0 ? Number(plan?.duration_days) : 30;

      const base = await premiumTermBase(before.user_id, before.id);
      const expires = new Date(base.getTime() + durationDays * DAY);

      const approvePatch: Record<string, unknown> = {
        status: "active",
        payment_ref: body.reference?.trim() || before.payment_ref,
        started_at: nowIso,
        expires_at: expires.toISOString(),
        reviewed_at: nowIso,
        reviewed_by: actor.id,
        updated_at: nowIso,
        payment_reject_reason: null,
        cancel_reason: null,
      };

      let approveRes = await client
        .from("user_subscriptions")
        .update(approvePatch as never)
        .eq("id", before.id)
        .eq("status", "pending")
        .select()
        .maybeSingle();

      if (approveRes.error && isMissingColumnError(approveRes.error)) {
        delete approvePatch.payment_reject_reason;
        approveRes = await client
          .from("user_subscriptions")
          .update(approvePatch as never)
          .eq("id", before.id)
          .eq("status", "pending")
          .select()
          .maybeSingle();
      }
      if (approveRes.error) throw approveRes.error;
      if (!approveRes.data) return ok({ already: true });

      await grantPremiumProfile(before.user_id, expires);

      await recordAudit({
        actor,
        action: "approve",
        entity: "user_subscriptions",
        entityId: before.id,
        diff: diffOf(before as unknown as Record<string, unknown>, {
          status: "active",
          expires_at: expires.toISOString(),
          payment_ref: approveRes.data.payment_ref,
        }),
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      await notify({
        userId: before.user_id,
        audience: "user",
        kind: "premium",
        title: "প্রিমিয়াম সক্রিয় হয়েছে",
        body: `আপনার ${before.plan_name_bn} প্ল্যানের পেমেন্ট যাচাই হয়েছে। ${expires.toLocaleDateString(
          "bn-BD"
        )} পর্যন্ত সব লাইভ ক্যামেরা দেখতে পারবেন (${before.sub_no})।`,
        link: "/account/premium",
        meta: { subNo: before.sub_no },
        push: true,
      }).catch(() => undefined);

      return ok({ subscription: approveRes.data, expiresAt: expires.toISOString(), days: durationDays });
    }

    /* ── reject_payment (allow customer 3–5 resubmit chances) ────────── */
    if (body.action === "reject_payment") {
      if (before.status === "active" || before.status === "grace") {
        return fail("সক্রিয় সাবস্ক্রিপশনের পেমেন্ট রিজেক্ট করা যাবে না", 409);
      }
      if (before.status === "cancelled") {
        return fail("এই সাবস্ক্রিপশন ইতিমধ্যে বাতিল — আগে 'আবার সুযোগ দিন' চাপুন", 409);
      }

      const maxAttempts = body.max_attempts ?? baseMaxAttempts;
      const prevCount = Math.max(0, Number(before.payment_reject_count ?? 0));
      const nextCount = prevCount + 1;
      const locked = nextCount >= maxAttempts;
      const cancelNow = Boolean(body.cancel_subscription) && locked;
      const prevHistory = Array.isArray(before.payment_reject_history)
        ? before.payment_reject_history
        : [];
      const nextHistory: RejectHistoryEntry[] = [
        ...prevHistory,
        {
          trx: before.payment_ref ?? null,
          reason: body.reason,
          rejected_at: nowIso,
          rejected_by: actor.id,
        },
      ];

      const patch: Record<string, unknown> = {
        payment_reject_count: nextCount,
        payment_reject_reason: body.reason,
        payment_reject_history: nextHistory,
        payment_max_attempts: maxAttempts,
        reviewed_at: nowIso,
        reviewed_by: actor.id,
        updated_at: nowIso,
        ...(cancelNow
          ? {
              status: "cancelled",
              cancelled_at: nowIso,
              auto_renew: false,
              cancel_reason: body.reason,
            }
          : {}),
      };

      const { data: updated, error } = await client
        .from("user_subscriptions")
        .update(patch as never)
        .eq("id", before.id)
        .eq("status", "pending")
        .select()
        .maybeSingle();

      if (error) {
        if (isMissingColumnError(error)) {
          return fail(
            "ডাটাবেস মাইগ্রেশন ৪৪ এখনো প্রয়োগ হয়নি — আগে supabase/sql/44_premium_retry_and_delete.sql চালান",
            503
          );
        }
        throw error;
      }
      if (!updated) return ok({ already: true });

      if (cancelNow) {
        await revokeOrphanPremiumRole(client, before.user_id, nowIso);
      }

      const remaining = Math.max(0, maxAttempts - nextCount);
      const link = cancelNow ? "/live/plans" : resubmitHref(before);

      await recordAudit({
        actor,
        action: "reject",
        entity: "user_subscriptions",
        entityId: before.id,
        diff: diffOf(before as unknown as Record<string, unknown>, {
          status: cancelNow ? "cancelled" : "pending",
          payment_reject_count: nextCount,
          payment_max_attempts: maxAttempts,
          payment_reject_reason: body.reason,
        }),
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      await notify({
        userId: before.user_id,
        audience: "user",
        kind: "premium",
        title: cancelNow
          ? `পেমেন্ট সীমা শেষ — সাবস্ক্রিপশন বাতিল (${before.sub_no})`
          : locked
            ? `পেমেন্ট যাচাই লক হয়েছে — ${before.sub_no}`
            : `সঠিক পেমেন্ট তথ্য আবার জমা দিন — ${before.sub_no}`,
        body: cancelNow
          ? `কারণ: ${body.reason}\nসর্বোচ্চ ${bnDigits(maxAttempts)} বার চেষ্টা শেষ হওয়ায় এটি বাতিল করা হয়েছে।`
          : locked
            ? `কারণ: ${body.reason}\nআপনার ${bnDigits(nextCount)}/${bnDigits(maxAttempts)} বার ভুল চেষ্টা শেষ। সহায়তার জন্য হেল্পলাইনে যোগাযোগ করুন।`
            : `কারণ: ${body.reason}\nসঠিক নম্বর ও TrxID দিয়ে আবার জমা দিন (বাকি সুযোগ: ${bnDigits(remaining)}/${bnDigits(maxAttempts)} বার)।`,
        link,
        meta: { subNo: before.sub_no, reason: body.reason, attempts: nextCount, maxAttempts },
        push: true,
      }).catch(() => undefined);

      return ok({
        subscription: updated,
        cancelled: cancelNow,
        locked,
        payment_reject_count: nextCount,
        payment_max_attempts: maxAttempts,
        payment_reject_reason: body.reason,
        payment_reject_history: nextHistory,
      });
    }

    /* ── reset_payment_attempts (reopen cancelled/locked sub with 3–5 tries) */
    if (body.action === "reset_payment_attempts") {
      if (before.status === "active" || before.status === "grace") {
        return fail("সক্রিয় সাবস্ক্রিপশন রিসেট করার দরকার নেই", 409);
      }

      const maxAttempts = body.max_attempts ?? baseMaxAttempts;
      const { data: updated, error } = await client
        .from("user_subscriptions")
        .update({
          status: "pending",
          payment_reject_count: 0,
          payment_reject_reason: null,
          payment_max_attempts: maxAttempts,
          cancel_reason: null,
          cancelled_at: null,
          updated_at: nowIso,
        } as never)
        .eq("id", before.id)
        .in("status", ["pending", "cancelled", "expired"])
        .select()
        .maybeSingle();

      if (error) {
        if (isMissingColumnError(error)) {
          return fail(
            "ডাটাবেস মাইগ্রেশন ৪৪ এখনো প্রয়োগ হয়নি — আগে supabase/sql/44_premium_retry_and_delete.sql চালান",
            503
          );
        }
        throw error;
      }
      if (!updated) return ok({ already: true });

      await recordAudit({
        actor,
        action: "update",
        entity: "user_subscriptions",
        entityId: before.id,
        diff: diffOf(before as unknown as Record<string, unknown>, {
          status: "pending",
          payment_reject_count: 0,
          payment_max_attempts: maxAttempts,
          cancel_reason: null,
        }),
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      await notify({
        userId: before.user_id,
        audience: "user",
        kind: "premium",
        title: `আবার পেমেন্ট তথ্য জমা দেওয়ার সুযোগ দেওয়া হয়েছে — ${before.sub_no}`,
        body: `আপনার ${before.plan_name_bn} প্ল্যানের জন্য নতুন করে ${bnDigits(maxAttempts)} বার সঠিক মোবাইল নম্বর ও TrxID জমা দেওয়ার সুযোগ খোলা হয়েছে।`,
        link: resubmitHref(before),
        meta: { subNo: before.sub_no, maxAttempts },
        push: true,
      }).catch(() => undefined);

      return ok({
        subscription: updated,
        status: "pending",
        payment_reject_count: 0,
        payment_max_attempts: maxAttempts,
        payment_reject_reason: null,
      });
    }

    /* ── reject (permanent cancel) ───────────────────────────────────── */
    if (before.status === "cancelled") {
      return ok({ already: true, subscription: before });
    }
    if (before.status === "active" || before.status === "grace") {
      return fail("সক্রিয় সাবস্ক্রিপশন এখান থেকে বাতিল হয় না — গ্রাহকের অ্যাকাউন্ট পেজ থেকে বাতিল করুন", 409);
    }

    const { data: updated, error } = await client
      .from("user_subscriptions")
      .update({
        status: "cancelled",
        cancelled_at: nowIso,
        auto_renew: false,
        cancel_reason: body.reason,
        reviewed_at: nowIso,
        reviewed_by: actor.id,
        updated_at: nowIso,
      })
      .eq("id", before.id)
      .eq("status", "pending")
      .select()
      .maybeSingle();
    if (error) throw error;
    if (!updated) return ok({ already: true });

    await revokeOrphanPremiumRole(client, before.user_id, nowIso);

    await recordAudit({
      actor,
      action: "reject",
      entity: "user_subscriptions",
      entityId: before.id,
      diff: diffOf(before as unknown as Record<string, unknown>, {
        status: "cancelled",
        cancel_reason: body.reason,
      }),
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    await notify({
      userId: before.user_id,
      audience: "user",
      kind: "premium",
      title: `প্রিমিয়াম পেমেন্ট বাতিল হয়েছে — ${before.sub_no}`,
      body: `কারণ: ${body.reason}\n\nসঠিক তথ্য থাকলে আমাদের হেল্পলাইনে যোগাযোগ করুন অথবা নতুন করে প্ল্যান নিন।`,
      link: "/account/premium",
      meta: { subNo: before.sub_no, reason: body.reason },
      push: true,
    }).catch(() => undefined);

    return ok({ subscription: updated });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if (code === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}

/* ── DELETE /api/foisal/premium-subscriptions?id=<uuid> ────────────────── */
export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("premium.manage");
    if (!(await canDeleteRecords(actor))) {
      return fail(
        "স্থায়ীভাবে মুছে ফেলার অনুমতি আপনার নেই — মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান অথবা অ্যাক্সেস প্যানেল থেকে permission চালু করুন",
        403
      );
    }

    const url = new URL(req.url);
    const id = (url.searchParams.get("id") ?? "").trim();
    const parsedId = z.string().uuid().safeParse(id);
    if (!parsedId.success) return fail("সঠিক সাবস্ক্রিপশন আইডি দিন", 400);

    const client = db();
    const before = await loadSub(client, parsedId.data);
    if (!before) return fail("সাবস্ক্রিপশনটি পাওয়া যায়নি", 404);

    if ((before.status === "active" || before.status === "grace") && actor.role !== "admin") {
      return fail("সক্রিয় সাবস্ক্রিপশন শুধু মেইন অ্যাডমিন মুছতে পারবেন", 403);
    }

    // Remove TrxID claims bound to this subscription so they never dangle.
    await client
      .from("payment_refs")
      .delete()
      .eq("kind", "subscription")
      .eq("target_id", before.id);

    const { error: delError } = await client
      .from("user_subscriptions")
      .delete()
      .eq("id", before.id);
    if (delError) throw delError;

    if (before.status === "active" || before.status === "grace") {
      await revokeOrphanPremiumRole(client, before.user_id, new Date().toISOString());
    }

    await recordAudit({
      actor,
      action: "delete",
      entity: "user_subscriptions",
      entityId: before.id,
      diff: { before: before as unknown as Record<string, unknown>, after: null },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok({ deleted: true, id: before.id, sub_no: before.sub_no });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if (code === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}
