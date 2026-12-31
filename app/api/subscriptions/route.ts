import { z } from "zod";
import { db } from "@/lib/db";
import type { TablesInsert } from "@/lib/database.types";
import { clientKey, created, currentUser, fail, handleError, ok, rateLimitShared, tooMany } from "@/lib/api";
import { subscriptionSchema } from "@/lib/validation";
import { subNumber } from "@/lib/format";
import { getPackages } from "@/lib/data";
import { notify, notifyAdmins } from "@/lib/notify";
import { adminHref } from "@/lib/paths";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const limited = await rateLimitShared(clientKey(req, "subscribe"), 5, 10 * 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const data = subscriptionSchema.parse(await req.json());
    const packages = await getPackages();
    const pkg = packages.find((p) => p.id === data.package_id);
    if (!pkg) return fail("প্যাকেজটি পাওয়া যায়নি", 404);

    const user = await currentUser().catch(() => null);

    /* A subscription is a REQUEST until payment is verified. Inserting as
       `active` here meant the plan "started" on its own, with no money taken
       and no confirmation. The row lands as `pending`; an admin moves it to
       `active` from /foisal/subscriptions once payment is confirmed. */
    const { data: sub, error } = await db()
      .from("subscriptions")
      .insert({
        sub_no: subNumber(),
        user_id: user?.id ?? null,
        plan_id: pkg.id,
        package_name: pkg.name_bn,
        customer_name: data.customer_name,
        phone: data.phone,
        division: data.division,
        district: data.district,
        upazila: data.upazila,
        address: data.address,
        members: data.members,
        start_date: data.start_date,
        frequency: data.frequency,
        price_monthly: pkg.price_monthly,
        status: "pending",
        payment_method: data.payment_method ?? null,
      } as TablesInsert<"subscriptions">)
      .select("sub_no, package_name, start_date, price_monthly, payment_method")
      .single();

    if (error) {
      /* Migration 61 adds 'pending' to the subscription_status enum. Until
         it is applied to the live database the insert is rejected with
         `invalid input value for enum subscription_status: "pending"`
         (22P02) — the subscription would crash instead of waiting. Do not
         fall back to 'active' (that was the bug this change fixes); say
         plainly that the service is awaiting the update. Once the owner
         runs supabase/sql/61_subscription_pending_status.sql this path
         never triggers again — no redeploy needed. */
      const msg = String(error.message ?? "");
      if (
        error.code === "22P02" ||
        /invalid input value for enum subscription_status/i.test(msg)
      ) {
        console.error(
          "[subscriptions] subscription_status enum is missing 'pending' — run supabase/sql/61_subscription_pending_status.sql",
          error
        );
        return fail(
          "সাবস্ক্রিপশন সেবা সাময়িকভাবে আপডেটের অপেক্ষায় আছে — কিছুক্ষণ পর আবার চেষ্টা করুন অথবা হটলাইনে কল করুন।",
          503
        );
      }
      throw error;
    }

    await Promise.allSettled([
      notifyAdmins({
        kind: "order",
        title: `নতুন সাবস্ক্রিপশন আবেদন #${sub.sub_no} — পেমেন্টের অপেক্ষায়`,
        body: `${data.customer_name} · ${pkg.name_bn} · ৳${pkg.price_monthly}/মাস`,
        link: adminHref("subscriptions"),
      }),
      ...(user?.id
        ? [
            notify({
              userId: user.id,
              kind: "order",
              title: `সাবস্ক্রিপশন আবেদন পেয়েছি #${sub.sub_no}`,
              body: `${pkg.name_bn} — পেমেন্ট যাচাইয়ের পর চালু হবে`,
              link: "/account/subscriptions",
            }),
          ]
        : []),
    ]);

    return created(sub);
  } catch (error) {
    return handleError(error);
  }
}

const actionSchema = z.object({
  sub_no: z.string().trim().min(4),
  action: z.enum(["pause", "resume", "cancel"]),
  paused_until: z.string().optional(),
});

export async function PATCH(req: Request) {
  try {
    const user = await currentUser();
    if (!user) return fail("লগইন করুন", 401);

    const { sub_no, action, paused_until } = actionSchema.parse(await req.json());

    const { data: sub } = await db()
      .from("subscriptions")
      .select("id, user_id, status")
      .eq("sub_no", sub_no.toUpperCase())
      .maybeSingle();

    if (!sub) return fail("সাবস্ক্রিপশন পাওয়া যায়নি", 404);

    /* Ownership check. The old line was
         if (sub.user_id && sub.user_id !== user.id && user.role !== "admin")
       — and `sub.user_id` is NULL for a guest subscription. Null is falsy, so
       the whole guard short-circuited and ANY signed-in customer who knew a
       subscription number could pause, resume or cancel it. A guest purchase is
       identified by its number alone, which makes it the most guessable one.
       Now: a guest subscription is staff-only, and an owned one is the owner's
       or an admin's. */
    const isAdmin = user.role === "admin";
    const isOwner = sub.user_id !== null && sub.user_id === user.id;

    if (sub.user_id === null) {
      if (!isAdmin) return fail("এই সাবস্ক্রিপশনটি শুধু অ্যাডমিন বদলাতে পারেন", 403);
    } else if (!isOwner && !isAdmin) {
      return fail("অনুমতি নেই", 403);
    }

    /* Allowed transitions on this route (for everyone, admins included —
       staff activate paid requests from /foisal/subscriptions, which checks
       the TrxID first):
         pause:  active  -> paused
         resume: paused  -> active
         cancel: pending | active | paused -> cancelled
       `resume` used to write `active` regardless of the current status, so a
       customer could turn an unpaid `pending` request (or a cancelled one)
       into a running plan. The UPDATE is also conditioned on the status we
       checked, so a concurrent admin change is never overwritten. */
    const allowedFrom: Record<typeof action, readonly string[]> = {
      pause: ["active"],
      resume: ["paused"],
      cancel: ["pending", "active", "paused"],
    };
    const current = String(sub.status ?? "");
    if (!allowedFrom[action].includes(current)) {
      const message =
        action === "resume" && current === "pending"
          ? "পেমেন্ট যাচাই না হওয়া পর্যন্ত সাবস্ক্রিপশন চালু করা যাবে না"
          : "এই অবস্থায় সাবস্ক্রিপশনটিতে এই পরিবর্তন করা যাবে না";
      return fail(message, 409);
    }

    const patch =
      action === "pause"
        ? { status: "paused" as const, paused_until: paused_until ?? null }
        : action === "resume"
        ? { status: "active" as const, paused_until: null }
        : { status: "cancelled" as const };

    const { data: changed, error } = await db()
      .from("subscriptions")
      .update(patch)
      .eq("id", sub.id)
      .eq("status", current as never)
      .select("id");
    if (error) throw error;
    if (!changed || changed.length === 0) {
      return fail("সাবস্ক্রিপশনের অবস্থা এইমাত্র বদলেছে — পেজ রিফ্রেশ করে আবার চেষ্টা করুন", 409);
    }

    return ok({ sub_no, status: patch.status });
  } catch (error) {
    return handleError(error);
  }
}
