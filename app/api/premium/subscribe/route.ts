import { z } from "zod";
import { db } from "@/lib/db";
import { created, fail, handleError, ok, requireUser, limitGuard } from "@/lib/api";
import { getPremiumSettings, listPlans } from "@/lib/premium";
import { notify, notifyAdmins } from "@/lib/notify";
import { adminHref } from "@/lib/paths";

export const dynamic = "force-dynamic";

const schema = z.object({
  planSlug: z.string().trim().min(2).max(64),
  /** any active payment_methods.code (bkash, nagad, bank, upay, cod, …) */
  method: z.string().trim().toLowerCase().min(2).max(40),
  /** mock gateways need an explicit flag so a lazy click does not create a sub */
  confirm: z.boolean().default(true),
});

/**
 * POST /api/premium/subscribe
 * --------------------------------------------------------------------------
 * Creates a `pending` premium_subscriptions row and hands the customer to the
 * payment instructions page (/payment/[method]?sub=…) where the receiving
 * number and amount are shown. Nothing here calls a gateway, and nothing here
 * can activate a plan: the row stays `pending` until an admin marks the
 * payment received, which is what runs activatePremium().
 */
export async function POST(req: Request) {
  try {
    const guard = limitGuard(req, "premium-sub", 6, 60_000);
    if (guard) return guard;

    const user = await requireUser();
    const { planSlug, method } = schema.parse(await req.json());

    const plans = await listPlans(true);
    const plan = plans.find((p) => p.slug === planSlug);
    if (!plan) return fail("প্ল্যানটি পাওয়া যায়নি", 404);

    const settings = await getPremiumSettings();
    const client = db();

    /* A premium plan is digital: there is no delivery at which cash could be
       collected. `cod` used to create an ACTIVE subscription here, i.e. free
       premium for anyone who sent that string. */
    if (method === "cod") {
      return fail("প্রিমিয়াম প্ল্যানে ক্যাশ অন ডেলিভারি চলে না — অনলাইন পেমেন্ট বেছে নিন", 422);
    }
    const { data: paymentMethod, error: methodError } = await client
      .from("payment_methods")
      .select("code")
      .eq("code", method)
      .eq("is_active", true)
      .maybeSingle();
    if (methodError) throw methodError;
    if (!paymentMethod) return fail("এই পেমেন্ট মাধ্যমটি এখন বন্ধ আছে — অন্য একটি বেছে নিন", 422);

    // One open subscription at a time — a pending row from an abandoned
    // checkout would otherwise stack up.
    const { data: pending } = await client
      .from("user_subscriptions")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "pending");

    for (const row of pending ?? []) {
      await client.from("user_subscriptions").update({ status: "cancelled" }).eq("id", row.id);
    }

    // Lifetime already-active plan? Extend from the current expiry instead of today.
    const { data: current } = await client
      .from("user_subscriptions")
      .select("expires_at, status, tier")
      .eq("user_id", user.id)
      .in("status", ["active", "grace"])
      .order("expires_at", { ascending: false })
      .limit(1);

    const base =
      current?.[0]?.expires_at && new Date(current[0].expires_at) > new Date()
        ? new Date(current[0].expires_at)
        : new Date();

    const expires = new Date(base.getTime() + plan.duration_days * 86_400_000);
    const subNo = `PS-${Date.now().toString(36).toUpperCase()}`;

    const { data: sub, error } = await client
      .from("user_subscriptions")
      .insert({
        sub_no: subNo,
        user_id: user.id,
        plan_id: plan.id,
        plan_name_bn: plan.name_bn,
        tier: plan.tier,
        status: "pending",
        amount: plan.price,
        payment_method: method,
        platform: "web",
        started_at: new Date().toISOString(),
        expires_at: expires.toISOString(),
        grace_until: null,
        device_limit: plan.max_devices || settings.default_device_limit,
        auto_renew: false,
      })
      .select()
      .single();

    if (error) throw error;

    await Promise.allSettled([
      notifyAdmins({
        kind: "premium",
        title: `নতুন প্রিমিয়াম আবেদন #${subNo}`,
        body: `${plan.name_bn} · ৳${plan.price} · ${method.toUpperCase()}`,
        link: adminHref("premium"),
      }),
      notify({
        userId: user.id,
        kind: "premium",
        title: `প্রিমিয়াম আবেদন #${subNo} জমা হয়েছে`,
        body: `${plan.name_bn} (৳${plan.price}) — পেমেন্ট যাচাই হলেই চালু হবে।`,
        link: "/account/premium",
      }),
    ]);

    /* Section A: premium purchases use the SAME manual verification flow as
       orders. The row stays `pending` until an admin approves the TrxID, which
       is what activates the plan and issues the access code. No gateway call
       happens here, so nothing can self-activate. */
    return created({
      subscription: sub,
      redirect: `/payment/${encodeURIComponent(method)}?sub=${encodeURIComponent(subNo)}`,
      simulated: false,
      reference: subNo,
      expiresAt: expires.toISOString(),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function GET() {
  try {
    const user = await requireUser();
    const { data, error } = await db()
      .from("user_subscriptions")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    return handleError(error);
  }
}
