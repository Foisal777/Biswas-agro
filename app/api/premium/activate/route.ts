import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { fail, handleError, limitGuard, ok, requireUser } from "@/lib/api";
import { notify } from "@/lib/notify";
import { grantPremiumProfile, premiumTermBase } from "@/lib/premium";
import { premiumCancelPatch } from "@/lib/premium-cancel";

export const dynamic = "force-dynamic";

const schema = z.object({
  subNo: z.string().trim().min(4).max(40),
  reference: z.string().max(120).optional(),
});

/**
 * POST /api/premium/activate
 * --------------------------------------------------------------------------
 * Sandbox stand-in for a gateway callback. Idempotent: activating an
 * already-active subscription is a no-op.
 *
 * SECURITY — this route activates a plan WITHOUT taking money, so it must
 * never be callable by a customer. Previously any signed-in user could POST
 * their own pending sub_no here and get a free year of premium. There is
 * exactly one legitimate path to `active`:
 *     owner marks the payment received -> activatePremium()
 * so this handler is closed to everyone except an admin (the sandbox
 * "simulate success" button, when the owner deliberately tests). The brief
 * is explicit that only an admin may approve a payment.
 *
 * The cancel path (DELETE) stays customer-accessible — cancelling your own
 * subscription is always allowed.
 */
export async function POST(req: Request) {
  try {
    const limit = limitGuard(req, "api-premium-activate", 30, 60_000);
    if (limit) return limit;
    const user = await requireUser();
    const { subNo, reference } = schema.parse(await req.json());

    const client = db();
    const { data: sub, error } = await client
      .from("user_subscriptions")
      .select("*")
      .eq("sub_no", subNo.toUpperCase())
      .maybeSingle();

    if (error) throw error;
    if (!sub) return fail("সাবস্ক্রিপশন পাওয়া যায়নি", 404);

    /* Admin-only. A customer pointing this at their own pending row would
       otherwise activate a plan they never paid for. */
    if (user.role !== "admin") {
      return fail("এই কাজটি শুধুমাত্র অ্যাডমিন করতে পারেন। পেমেন্ট যাচাইয়ের পর প্ল্যান নিজে থেকেই চালু হবে।", 403);
    }

    if (sub.status === "active") return ok({ already: true, subscription: sub });

    /* Length comes from the plan the customer actually bought (30 / 182 / 365
       days) — a hard-coded 30 gave a yearly customer one month. */
    const { data: plan } = await client
      .from("plans")
      .select("duration_days")
      .eq("id", sub.plan_id ?? "")
      .maybeSingle();
    const durationDays = Number(plan?.duration_days) > 0 ? Number(plan?.duration_days) : 30;

    const now = new Date();
    /* Extend an existing live plan; do not add the new term to a lapsed one. */
    const base = await premiumTermBase(sub.user_id, sub.id);
    const expires = new Date(base.getTime() + durationDays * 86_400_000);

    const { data: updated, error: updateError } = await client
      .from("user_subscriptions")
      .update({
        status: "active",
        payment_ref: reference ?? sub.payment_ref ?? null,
        started_at: now.toISOString(),
        expires_at: expires.toISOString(),
      })
      .eq("id", sub.id)
      .select()
      .single();

    if (updateError) throw updateError;

    await grantPremiumProfile(sub.user_id, expires);

    await notify({
      userId: sub.user_id,
      kind: "premium",
          title: "প্রিমিয়াম সক্রিয় হয়েছে",
      body: `আপনার ${sub.tier === "full" ? "ফুল অ্যাক্সেস" : "বেসিক"} প্ল্যান ${
        expires.toLocaleDateString("bn-BD")
      } পর্যন্ত সক্রিয়। এখন সব লাইভ ক্যামেরা দেখতে পারবেন।`,
      link: "/live",
    }).catch(() => undefined);

    return ok({ subscription: updated, expiresAt: expires.toISOString() });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * GET /api/premium/activate?subNo=... — old sandbox redirect target.
 *
 * It must never change anything: it used to call POST with the visitor's
 * cookies, so a customer could activate their own unpaid plan just by getting a
 * signed-in admin to open a link.
 */
export async function GET(req: Request) {
  return NextResponse.redirect(new URL("/live/plans", req.url));
}

export async function DELETE(req: Request) {
  try {
    const limit = limitGuard(req, "api-premium-activate", 30, 60_000);
    if (limit) return limit;
    const user = await requireUser();
    const { subNo } = schema.parse(await req.json());

    const client = db();
    const { data: sub, error } = await client
      .from("user_subscriptions")
      .select("*")
      .eq("sub_no", subNo.toUpperCase())
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) throw error;
    if (!sub) return fail("সাবস্ক্রিপশন পাওয়া যায়নি", 404);

    /* ---------------------------------------------------------------------
       Cancelling = "do not renew", NOT "revoke access".
       ---------------------------------------------------------------------
       This used to write status='cancelled' and nothing else, and the reply
       promised "মেয়াদ শেষ পর্যন্ত অ্যাক্সেস থাকবে". Both could not be true:
       getActiveSubscription() only looks at active / grace / pending, so the
       row vanished from the check the instant it was cancelled and the plan
       ended on the spot — the customer lost the months they had already paid
       for, which is exactly what the note promised they would keep.

       Now the paid row keeps its `status` (active, or grace if it is already
       in the courtesy window) and only marks itself as not-renewing:
         auto_renew = false, cancelled_at = now(), cancel_reason = 'customer'
       Access therefore runs to expires_at and then expires normally through
       sweepExpired(). The renewal reminder is suppressed by cancelled_at.
       --------------------------------------------------------------------- */
    if (sub.status === "cancelled") {
      return ok({ already: true, subscription: sub, note: "সাবস্ক্রিপশন আগেই বাতিল করা হয়েছে" });
    }

    /* An unpaid request (pending) has nothing to keep — cancelling it really
       does end it, because no money was taken and no period has begun. */
    const unpaid = sub.status === "pending";

    /* The rule itself lives in lib/premium.ts so it can be tested; see
       premiumCancelPatch() for why a paid plan keeps its status. */
    const patch = premiumCancelPatch(sub.status);

    const { data, error: updateError } = await client
      .from("user_subscriptions")
      .update(patch)
      .eq("id", sub.id)
      .eq("user_id", user.id)
      .select()
      .maybeSingle();

    if (updateError) throw updateError;
    if (!data) return fail("সাবস্ক্রিপশন পাওয়া যায়নি", 404);

    const until = new Date(String(data.expires_at ?? ""));
    const daysLeft = Number.isFinite(until.getTime())
      ? Math.max(0, Math.ceil((until.getTime() - Date.now()) / 86_400_000))
      : 0;

    await notify({
      userId: user.id,
      audience: "user",
      kind: "premium",
      title: unpaid ? "প্রিমিয়াম আবেদন বাতিল হয়েছে" : "প্রিমিয়াম নবায়ন বন্ধ হয়েছে",
      body: unpaid
        ? "পেমেন্ট না হওয়ায় আবেদনটি বাতিল করা হয়েছে — আবার সাবস্ক্রাইব করতে পারবেন।"
        : `আপনার প্ল্যানের মেয়াদ ${daysLeft} দিন বাকি আছে — শেষ দিন পর্যন্ত সব সুবিধা চালু থাকবে। এরপর আর নবায়ন হবে না।`,
      link: "/account/premium",
      meta: { sub_no: data.sub_no, days_left: daysLeft },
    }).catch(() => undefined);

    return ok({
      subscription: data,
      note: unpaid
        ? "আবেদন বাতিল হয়েছে — কোনো টাকা কাটা হয়নি"
        : "নবায়ন বন্ধ হয়েছে — মেয়াদ শেষ পর্যন্ত অ্যাক্সেস থাকবে",
      days_left: daysLeft,
    });
  } catch (error) {
    return handleError(error);
  }
}
