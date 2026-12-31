import { db } from "@/lib/db";
import {
  clientKey,
  currentUser,
  fail,
  handleError,
  ok,
  rateLimitShared,
  tooMany,
} from "@/lib/api";
import { paymentSubmitSchema } from "@/lib/validation";
import { canViewOrder } from "@/lib/order-access";
import { notify, notifyAdmins } from "@/lib/notify";
import { adminHref } from "@/lib/paths";

export const dynamic = "force-dynamic";

/* ==========================================================================
   POST /api/payments/submit — the customer reports a sent payment
   --------------------------------------------------------------------------
   The customer sends money to the receiving number shown on the payment page,
   then enters their TrxID here. The TrxID + sender number are stored on the
   order's (or subscription's) `payment_ref` column. The owner verifies the
   payment from the admin panel and marks it paid.

   There is no automatic "verified" state: the TrxID is only a report, the
   admin's confirm is the only thing that moves payment_status to paid.
   ========================================================================== */

function normalisePhone(value: string) {
  const digits = value.replace(/[^\d]/g, "");
  return digits.slice(-10);
}

/**
 * Does the TrxID match the method's configured pattern?
 *
 * This used to return TRUE when the pattern failed to compile, i.e. a typo in
 * the admin panel turned the check off for every customer. Validation that
 * behaves like that is worse than no validation: it reads as enforced. A
 * pattern that does not compile is a configuration error on our side, so the
 * caller treats it as "cannot verify" and refuses — see trxPatternValid().
 */
function trxMatches(pattern: string, trx: string): boolean {
  try {
    return new RegExp(pattern).test(trx);
  } catch {
    return false;
  }
}

/** Compiles the pattern once so the route can distinguish "invalid" from "no match". */
function trxPatternValid(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

type Target = {
  table: "orders" | "user_subscriptions" | "pre_orders";
  id: string;
  ref: string | null;
  status: string;
  user_id: string | null;
  /** subscriptions have no phone column — orders and pre_orders carry one */
  customer_phone?: string | null;
  payment_method: string | null;
  product_slug?: string | null;
};

type SubmitBody = {
  sub_no?: string;
  trx_id: string;
  sender_number?: string;
  amount?: number;
};

/**
 * Monthly food packages (`subscriptions`) — pay → report TrxID → admin verifies.
 *
 * WHAT WAS WRONG
 *   This path wrote `payment_ref` with a plain UPDATE and never touched
 *   `payment_refs`. Every other payment in the app goes through
 *   `payment_submit()`, which claims the TrxID first — so the monthly packages
 *   were the one hole where the same bKash TrxID could be reported twice: once
 *   on an order and once on a package (or on two packages), and both could be
 *   approved by hand because nothing compared them.
 *
 * NOW
 *   The same locked, claimed path is used with `p_kind = 'package'`:
 *   the row is locked FOR UPDATE, the TrxID is claimed in payment_refs (globally
 *   unique), the reference is written — all in one transaction, so a crash
 *   between claim and write cannot burn a TrxID. A repeated TrxID comes back as
 *   `duplicate` from the database, not from a browser check.
 *
 *   The sender number is stored next to the reference ("TRX | sender"), the
 *   same convention the rest of the panel reads with splitRef().
 */
async function submitMonthlySubscription(
  body: SubmitBody,
  user: { id: string } | null
): Promise<Response> {
  const subNo = (body.sub_no ?? "").trim().toUpperCase();
  const { data, error } = await db()
    .from("subscriptions")
    .select("id, sub_no, user_id, phone, status, package_name, payment_method, payment_ref")
    .eq("sub_no", subNo)
    .maybeSingle();
  if (error) throw error;
  if (!data) return fail("এই সাব নম্বরে কোনো সাবস্ক্রিপশন পাওয়া যায়নি", 404);
  if (data.status === "active") return fail("এই পেমেন্ট ইতিমধ্যে পরিশোধিত", 409);
  if (data.status !== "pending") return fail("এই সাবস্ক্রিপশনটির পেমেন্ট আর লাগবে না", 409);

  /* Only the owner may report payment — a logged-in user must own the row;
     a guest application is identified by its number plus the phone it was
     placed with (the sender number is that proof). */
  if (data.user_id) {
    if (!user || user.id !== data.user_id) {
      return fail("এই সাবস্ক্রিপশনে পেমেন্ট জমা দেওয়ার অনুমতি আপনার নেই", 403);
    }
  } else if (!body.sender_number || normalisePhone(data.phone) !== normalisePhone(body.sender_number)) {
    return fail("আবেদনের মোবাইল নম্বর দিয়ে পেমেন্ট করুন", 403);
  }

  const trx = body.trx_id.trim();
  if (!trx) return fail("TrxID দিন", 422);

  if (data.payment_method) {
    const { data: method, error: methodError } = await db()
      .from("payment_methods")
      .select("trx_pattern, requires_trx")
      .eq("code", data.payment_method)
      .maybeSingle();
    if (methodError) throw methodError;
    if (method?.requires_trx && !trx) return fail("TrxID দিন", 422);
    if (method?.trx_pattern) {
      if (!trxPatternValid(method.trx_pattern)) {
        console.error("[payments/submit] payment_methods.trx_pattern does not compile:", data.payment_method);
        return fail("পেমেন্ট যাচাই করা যাচ্ছে না — অ্যাডমিনের সাথে যোগাযোগ করুন", 503);
      }
      if (!trxMatches(method.trx_pattern, trx)) {
        return fail("TrxID ফরম্যাট ঠিক নয় — নির্দেশনা অনুসরণ করুন", 422);
      }
    }
  }

  const ref = body.sender_number ? `${trx} | ${body.sender_number}` : trx;

  const { data: claim, error: claimError } = await db().rpc("payment_submit" as never, {
    p_kind: "package",
    p_target: data.id,
    p_ref: ref,
    p_user: data.user_id,
  } as never);

  if (claimError) {
    if (/PAYMENT_STALE/.test(claimError.message ?? "")) {
      return fail("এই পেমেন্ট ইতিমধ্যে পরিশোধিত হয়েছে — নতুন করে জমা দেওয়ার দরকার নেই", 409);
    }
    if (/PAYMENT_REF_EMPTY/.test(claimError.message ?? "")) {
      return fail("TrxID দিন", 422);
    }
    throw claimError;
  }

  const result = claim as { result?: string; ref?: string } | null;

  if (result?.result === "duplicate") {
    return fail(
      "এই TrxID আগেই অন্য একটি অর্ডার/পেমেন্টে জমা দেওয়া হয়েছে — সঠিক TrxID দিন অথবা হেল্পলাইনে যোগাযোগ করুন",
      409
    );
  }
  if (result?.result === "paid") {
    return fail("এই পেমেন্ট ইতিমধ্যে পরিশোধিত", 409);
  }
  if (result?.result === "cancelled") {
    return fail("এই সাবস্ক্রিপশনটি বাতিল — নতুন করে আবেদন করুন", 409);
  }
  if (result?.result === "not_found") {
    return fail("এই সাব নম্বরে কোনো সাবস্ক্রিপশন পাওয়া যায়নি", 404);
  }
  if (result?.result !== "claimed" && result?.result !== "already") {
    return fail("পেমেন্ট তথ্য জমা দেওয়া যায়নি — আবার চেষ্টা করুন", 409);
  }

  const storedRef = result.ref ?? ref;

  await Promise.allSettled([
    notifyAdmins({
      kind: "payment",
      title: `নতুন TrxID জমা — ${data.sub_no}`,
      body: `${data.package_name} · মাধ্যম: ${data.payment_method ?? "online"} · TrxID: ${storedRef}${
        body.sender_number ? ` · পাঠানো নম্বর: ${body.sender_number}` : ""
      }`,
      link: adminHref("subscriptions"),
    }),
    ...(data.user_id
      ? [
          notify({
            userId: data.user_id,
            kind: "payment",
            title: `পেমেন্ট তথ্য জমা হয়েছে — ${data.sub_no}`,
            body: `TrxID: ${storedRef} — যাচাইয়ের পর আপনাকে জানানো হবে।`,
            link: "/account/subscriptions",
          }),
        ]
      : []),
  ]);

  return ok({
    ref: storedRef,
    message: "TrxID জমা দেওয়া হয়েছে — অ্যাডমিন যাচাই করবেন",
  });
}

export async function POST(req: Request) {
  try {
    const limited = await rateLimitShared(clientKey(req, "payment-submit"), 6, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const body = paymentSubmitSchema.parse(await req.json());
    const user = await currentUser().catch(() => null);

    /* Per target as well as per IP: a guest submission is authorised by the
       order's phone number, so phone guesses against one order number must
       be capped no matter how many addresses they come from. */
    const targetRef = (body.order_no ?? body.sub_no ?? body.preorder_no ?? "").toUpperCase();
    if (targetRef) {
      const perTarget = await rateLimitShared(`payment-submit-ref:${targetRef}`, 10, 60 * 60_000);
      if (!perTarget.ok) return tooMany(perTarget.retryAfter);
    }

    // Resolve the order or subscription the payment belongs to.
    let target: Target | null = null;

    if (body.order_no) {
      const { data, error } = await db()
        .from("orders")
        .select("id, payment_status, status, user_id, customer_phone, payment_method, payment_ref")
        .eq("order_no", body.order_no.toUpperCase())
        .maybeSingle();
      if (error) throw error;
      if (!data) return fail("এই অর্ডার নম্বরে কোনো অর্ডার পাওয়া যায়নি", 404);
      target = {
        table: "orders",
        id: data.id,
        ref: data.payment_ref,
        status: data.payment_status,
        user_id: data.user_id,
        customer_phone: data.customer_phone,
        payment_method: data.payment_method,
      };
    } else if (body.preorder_no) {
      const { data, error } = await db()
        .from("pre_orders")
        .select("id, payment_status, status, user_id, customer_phone, payment_method, payment_ref, product_slug")
        .eq("preorder_no", body.preorder_no.toUpperCase())
        .maybeSingle();
      if (error) throw error;
      if (!data) return fail("এই প্রি-অর্ডার নম্বরে কোনো প্রি-অর্ডার পাওয়া যায়নি", 404);
      target = {
        table: "pre_orders",
        id: data.id,
        ref: data.payment_ref,
        status: data.payment_status,
        user_id: data.user_id,
        customer_phone: data.customer_phone,
        payment_method: data.payment_method,
        product_slug: data.product_slug,
      };
    } else if (body.sub_no) {
      const { data, error } = await db()
        .from("user_subscriptions")
        .select("id, status, user_id, payment_method, payment_ref, sub_no")
        .eq("sub_no", body.sub_no.toUpperCase())
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        /* Not a premium subscription — a monthly food package in
           `subscriptions` pays through the same gateway. Handled directly:
           the plan stays pending until an admin verifies the TrxID. */
        return await submitMonthlySubscription(body, user);
      }
      target = {
        table: "user_subscriptions",
        id: data.id,
        ref: data.payment_ref,
        status: data.status,
        user_id: data.user_id,
        payment_method: data.payment_method,
      };
    }

    if (!target) return fail("অর্ডার নম্বর বা সাব নম্বর দিন", 422);

    // Only the owner may report a payment — a logged-in user must own the
    // order/sub; a guest must match the phone it was placed with.
    if (target.user_id) {
      if (!user || user.id !== target.user_id) {
        return fail("এই অর্ডারে পেমেন্ট জমা দেওয়ার অনুমতি আপনার নেই", 403);
      }
    } else {
      const phone = body.sender_number ?? "";
      const cookieOk =
        target.table === "pre_orders" && body.preorder_no
          ? await canViewOrder({ order_no: body.preorder_no.toUpperCase(), user_id: null }).catch(() => false)
          : false;
      if (!cookieOk && (!phone || normalisePhone(target.customer_phone ?? "") !== normalisePhone(phone))) {
        return fail("অর্ডারের মোবাইল নম্বর দিন", 403);
      }
    }

    if (target.status === "paid" || target.status === "active") {
      return fail("এই পেমেন্ট ইতিমধ্যে পরিশোধিত", 409);
    }

    /* ---- the TrxID must look like a TrxID ---------------------------------
       Two failure modes are fixed here. A pattern that does not compile used
       to switch the check OFF (see trxMatches above) — now it is a loud
       configuration error and the submit is refused, because silently
       accepting an unverifiable reference is exactly the hole. */
    const trx = body.trx_id.trim();

    if (target.payment_method) {
      const { data: method, error: methodError } = await db()
        .from("payment_methods")
        .select("trx_pattern, requires_trx")
        .eq("code", target.payment_method)
        .maybeSingle();
      if (methodError) throw methodError;

      if (method?.requires_trx && !trx) {
        return fail("TrxID দিন", 422);
      }

      if (method?.trx_pattern) {
        if (!trxPatternValid(method.trx_pattern)) {
          console.error(
            "[payments/submit] payment_methods.trx_pattern does not compile:",
            target.payment_method
          );
          return fail("পেমেন্ট যাচাই করা যাচ্ছে না — অ্যাডমিনের সাথে যোগাযোগ করুন", 503);
        }
        if (!trxMatches(method.trx_pattern, trx)) {
          return fail("TrxID ফরম্যাট ঠিক নয় — নির্দেশনা অনুসরণ করুন", 422);
        }
      }
    }

    const ref = body.sender_number ? `${trx} | ${body.sender_number}` : trx;

    /* ---- claim + write, ONE transaction -----------------------------------
       These were two calls: `payment_claim()` made a row in payment_refs, then
       a separate UPDATE wrote `payment_ref` on the order. A failure between
       them left the TrxID claimed and burned while attached to nothing — the
       customer retries and is told "this TrxID was already used", by themselves.
       A cancel or an admin approval landing in that window did the same.

       `payment_submit()` does both inside one transaction: the target row is
       locked FOR UPDATE, the state is re-checked, the claim is inserted, the
       reference is written — and if any step fails the claim rolls back with
       it. There is no longer an intermediate state to be stranded in.

       It still never marks anything paid. The TrxID is a claim, not proof; the
       admin confirms from the panel. */
    const { data: claim, error: claimError } = await db().rpc("payment_submit" as never, {
      p_kind:
        target.table === "orders"
          ? "order"
          : target.table === "pre_orders"
            ? "preorder"
            : "subscription",
      p_target: target.id,
      p_ref: ref,
      p_user: target.user_id,
    } as never);

    if (claimError) {
      /* PAYMENT_STALE means another request moved the order while we were in
         it. That is the same answer as "already paid" from the customer's point
         of view, and it leaves nothing half-written behind. */
      if (/PAYMENT_STALE/.test(claimError.message ?? "")) {
        return fail("এই পেমেন্ট ইতিমধ্যে পরিশোধিত হয়েছে — নতুন করে জমা দেওয়ার দরকার নেই", 409);
      }
      if (/PAYMENT_REF_EMPTY/.test(claimError.message ?? "")) {
        return fail("TrxID দিন", 422);
      }
      throw claimError;
    }

    const result = claim as { result?: string; ref?: string; attempts?: number; max_attempts?: number } | null;

    switch (result?.result) {
      case "claimed": {
        const refNo =
          body.order_no?.toUpperCase() ||
          body.preorder_no?.toUpperCase() ||
          body.sub_no?.toUpperCase() ||
          target.id;
        const amountLabel = body.amount != null ? ` · পরিমাণ: ৳${body.amount}` : "";
        const retryTag =
          result.attempts && result.attempts > 0
            ? ` (রি-সাবমিট · পূর্বের ভুল: ${result.attempts}/${result.max_attempts ?? 3})`
            : "";
        const adminLink =
          target.table === "orders"
            ? adminHref("orders")
            : target.table === "pre_orders"
              ? adminHref("pre-orders")
              : adminHref("premium");
        const userLink =
          target.table === "orders"
            ? "/account/orders"
            : target.table === "pre_orders"
              ? `/products/${target.product_slug ?? ""}`
              : "/account/premium";
        await Promise.allSettled([
          notifyAdmins({
            kind: "payment",
            title: `নতুন TrxID জমা — ${refNo}${retryTag}`,
            body: `মাধ্যম: ${target.payment_method ?? "online"}${amountLabel} · TrxID: ${result.ref ?? ref}`,
            link: adminLink,
          }),
          ...(target.user_id
            ? [
                notify({
                  userId: target.user_id,
                  kind: "payment",
                  title: `পেমেন্ট তথ্য জমা হয়েছে — ${refNo}`,
                  body: `TrxID: ${result.ref ?? ref} — যাচাইয়ের পর আপনাকে জানানো হবে।`,
                  link: userLink,
                }),
              ]
            : []),
        ]);
        return ok({
          ref: result.ref ?? ref,
          attempts: result.attempts ?? 0,
          max_attempts: result.max_attempts ?? 3,
          message: "TrxID জমা দেওয়া হয়েছে — অ্যাডমিন যাচাই করবেন",
        });
      }
      case "locked":
        return fail(
          `আপনি সর্বোচ্চ বার (${result.attempts ?? 3}/${result.max_attempts ?? 3}) ভুল পেমেন্ট তথ্য জমা দিয়েছেন — সাহায্যের জন্য আমাদের হেল্পলাইনে যোগাযোগ করুন।`,
          423
        );
      case "already":
        /* Same order, same TrxID — the customer double-tapped or came back to
           the page. Nothing changed and nothing is wrong. */
        return ok({
          ref,
          already: true,
          message: "এই TrxID আগেই জমা দেওয়া হয়েছে — অ্যাডমিন যাচাই করবেন",
        });
      case "duplicate":
        return fail("এই TrxID আগেই অন্য একটি অর্ডারে ব্যবহার করা হয়েছে — সঠিক TrxID দিন", 409);
      case "paid":
        return fail("এই পেমেন্ট ইতিমধ্যে পরিশোধিত", 409);
      case "cancelled":
        return fail("এই অর্ডারটি বাতিল হয়ে গেছে — পেমেন্ট জমা দেওয়ার দরকার নেই", 409);
      case "forbidden":
        return fail("এই অর্ডারে পেমেন্ট জমা দেওয়ার অনুমতি আপনার নেই", 403);
      case "not_found":
        return fail("অর্ডারটি পাওয়া যায়নি", 404);
      default:
        return fail("পেমেন্ট রেকর্ড করা যাচ্ছে না — একটু পরে আবার চেষ্টা করুন", 503);
    }
  } catch (error) {
    return handleError(error);
  }
}
