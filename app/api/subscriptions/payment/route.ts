import { z } from "zod";
import { db } from "@/lib/db";
import { clientKey, created, currentUser, fail, handleError, rateLimit, tooMany } from "@/lib/api";
import { notify, notifyAdmins } from "@/lib/notify";
import { adminHref } from "@/lib/paths";

export const dynamic = "force-dynamic";

/* The customer reports a payment they already made through the chosen method
   (bkash, nagad, …) on /subscription-payment. The row stays `pending` — an
   admin only flips it to `active` after checking the TrxID against the
   receiving number. Accepting the TrxID here does NOT start the plan. */
const schema = z.object({
  sub_no: z.string().trim().min(4).max(32),
  trx_id: z.string().trim().min(4, "সঠিক TrxID দিন").max(32),
  sender_number: z
    .string()
    .trim()
    .regex(/^0\d{9,10}$/, "পাঠানো নম্বর ০ দিয়ে শুরু, ১০-১১ ডিজিট")
    .optional(),
});

export async function POST(req: Request) {
  try {
    const limited = rateLimit(clientKey(req, "subscription-payment"), 10, 10 * 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const { sub_no, trx_id, sender_number } = schema.parse(await req.json());

    const { data: sub, error } = await db()
      .from("subscriptions")
      .select("id, sub_no, user_id, package_name, status, payment_method")
      .eq("sub_no", sub_no.toUpperCase())
      .maybeSingle();
    if (error) throw error;
    if (!sub) return fail("সাবস্ক্রিপশন পাওয়া যায়নি", 404);
    if (sub.status !== "pending") return fail("এই সাবস্ক্রিপশনটির পেমেন্ট আর লাগবে না", 409);

    /* A signed-in user may only report payment for their own subscription;
       a guest application is identified by its number alone. */
    const user = await currentUser().catch(() => null);
    if (user?.id && sub.user_id && sub.user_id !== user.id) return fail("অনুমতি নেই", 403);

    const { data, error: updateError } = await db()
      .from("subscriptions")
      .update({
        payment_ref: trx_id.toUpperCase(),
        payment_sender: sender_number ?? null,
        payment_submitted_at: new Date().toISOString(),
      })
      .eq("id", sub.id)
      .select("sub_no, payment_ref")
      .single();
    if (updateError) throw updateError;

    await Promise.allSettled([
      notifyAdmins({
        kind: "order",
        title: `সাবস্ক্রিপশন পেমেন্ট পেয়েছি #${data.sub_no} — যাচাই করুন`,
        body: `${sub.package_name} · ${sub.payment_method ?? "মেথড নেই"} · TrxID ${data.payment_ref}${
          sender_number ? ` · পাঠানো নম্বর ${sender_number}` : ""
        }`,
        link: adminHref("subscriptions"),
      }),
      ...(sub.user_id
        ? [
            notify({
              userId: sub.user_id,
              kind: "order",
              title: `পেমেন্ট তথ্য পেয়েছি #${data.sub_no}`,
              body: "অ্যাডমিন যাচাইয়ের পর সাবস্ক্রিপশন চালু হবে",
              link: "/account/subscriptions",
            }),
          ]
        : []),
    ]);

    return created(data);
  } catch (error) {
    return handleError(error);
  }
}
