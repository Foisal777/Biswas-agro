import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, CheckCircle2 } from "lucide-react";
import { getOrderByNo } from "@/lib/data";
import { canViewOrder } from "@/lib/order-access";
import { currentUser } from "@/lib/api";
import { getMethodByCode } from "@/lib/payment-methods";
import { getStoreSettings, defaultStoreSettings, getPaymentSettings, defaultPaymentSettings } from "@/lib/site-settings";
import { money } from "@/lib/format";
import { computeOrderMoney } from "@/lib/order-money";
import { PaymentGateway } from "@/components/payment/payment-gateway";
import { db } from "@/lib/db";
import { hasPaymentViewAccess, verifyPaymentPhone } from "./view-access";

/* Private surface — keep it out of the index and out of snippets. */
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

export default async function PaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ method: string }>;
  searchParams: Promise<{ order?: string; sub?: string; preorder?: string; verify?: string }>;
}) {
  const { method: methodCode } = await params;
  const { order: orderNo, sub: subNo, preorder: preorderNo, verify } = await searchParams;

  if (!orderNo && !subNo && !preorderNo) {
    return (
      <div className="container-x py-20 text-center">
        <h1 className="text-2xl font-bold">অর্ডার নম্বর পাওয়া যায়নি</h1>
        <Link href="/products" className="btn-primary mt-5">
          পণ্য দেখুন
        </Link>
      </div>
    );
  }

  const [method, store, paySettings] = await Promise.all([
    getMethodByCode(methodCode).catch(() => null),
    getStoreSettings().catch(() => defaultStoreSettings),
    getPaymentSettings().catch(() => defaultPaymentSettings),
  ]);
  if (!method) notFound();

  // Amount is always resolved server-side — never read from the URL.
  const [order, sub, preorder, viewer] = await Promise.all([
    orderNo ? getOrderByNo(orderNo).catch(() => null) : Promise.resolve(null),
    subNo ? getSubscription(subNo).catch(() => null) : Promise.resolve(null),
    preorderNo ? getPreOrderByNo(preorderNo).catch(() => null) : Promise.resolve(null),
    currentUser().catch(() => null),
  ]);

  const ownOrder = order ? await canViewOrder(order) : false;
  const ownPreOrder = preorder
    ? await canViewOrder({ order_no: preorder.preorder_no, user_id: preorder.user_id })
    : false;
  const ownSub = Boolean(sub && viewer && sub.user_id === viewer.id);
  const isCod = method.kind === "cod";

  /* Order numbers are sequential, so a stranger must not see the amount,
     discount or coupon code of someone else's order. Owner, staff and the
     placing browser pass via canViewOrder(); anyone else confirms the
     order's phone number first (same idea as /track). */
  const gateRef = order ? order.order_no : !order && preorder ? preorder.preorder_no : null;
  const gateKind: "order" | "preorder" = order ? "order" : "preorder";
  const gated =
    gateRef !== null &&
    !(order ? ownOrder : ownPreOrder) &&
    !(await hasPaymentViewAccess(gateRef));

  if (gated && gateRef) {
    const verifyMessage =
      verify === "limited"
        ? "অনেকবার চেষ্টা হয়েছে — কিছুক্ষণ পর আবার চেষ্টা করুন।"
        : verify === "failed"
          ? "ফোন নম্বরটি এই অর্ডারের সাথে মেলেনি।"
          : null;
    return (
      <div className="min-h-[75vh] bg-[#eef2f5]/70 px-3 py-8 sm:px-6 sm:py-12">
        <div className="mx-auto max-w-[420px] rounded-2xl bg-white p-6 shadow-xl ring-1 ring-black/5">
          <h1 className="text-lg font-bold text-forest-900">পেমেন্টের তথ্য দেখতে ফোন নম্বর দিন</h1>
          <p className="mt-1.5 text-[13px] text-neutral-600">
            #{gateRef} অর্ডারের সময় যে মোবাইল নম্বর দিয়েছিলেন সেটি লিখুন।
          </p>
          <form action={verifyPaymentPhone} className="mt-4 space-y-3">
            <input type="hidden" name="method" value={method.code} />
            <input type="hidden" name="kind" value={gateKind} />
            <input type="hidden" name="ref" value={gateRef} />
            <label className="block text-[13px] font-medium text-neutral-700">
              মোবাইল নম্বর
              <input
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                required
                minLength={10}
                maxLength={20}
                placeholder="01XXXXXXXXX"
                className="input mt-1 w-full"
              />
            </label>
            {verifyMessage ? (
              <p role="alert" className="text-[12px] font-medium text-red-600">
                {verifyMessage}
              </p>
            ) : null}
            <button type="submit" className="btn-primary w-full justify-center">
              যাচাই করুন
            </button>
          </form>
          <Link href="/track" className="mt-4 inline-block text-[12px] font-medium text-neutral-600 hover:text-forest-900">
            অর্ডার ট্র্যাক করুন
          </Link>
        </div>
      </div>
    );
  }

  const orderMoney = order
    ? computeOrderMoney({
        subtotal: order.subtotal,
        delivery_charge: order.delivery_charge,
        discount: order.discount,
        wallet_used: (order as { wallet_used?: number | null }).wallet_used,
        total: order.total,
        coupon_code: order.coupon_code,
        payment_status: order.payment_status,
        payment_method: order.payment_method,
      })
    : null;

  const amount = orderMoney
    ? orderMoney.totalAfterCoupon
    : preorder
      ? Number(preorder.total)
      : sub
        ? Number(sub.amount)
        : null;
  const paidByWallet = orderMoney ? orderMoney.walletUsed : 0;
  /* Coupon + combo-builder tier: both are reductions on the bill, and the
     payment page must show the same number the order will charge. */
  const discountAmount = orderMoney ? orderMoney.couponDiscount + orderMoney.bundleDiscount : 0;
  const couponCode = orderMoney ? orderMoney.couponCode : null;
  const due = orderMoney
    ? orderMoney.netPayable
    : amount == null
      ? null
      : Math.max(0, Math.round(amount * 100) / 100);

  const subRejectCount = ownSub
    ? Math.max(0, Number(sub?.payment_reject_count ?? 0))
    : 0;
  const subMaxAttempts =
    ownSub && typeof sub?.payment_max_attempts === "number" && sub.payment_max_attempts >= 1
      ? Math.min(10, Math.round(sub.payment_max_attempts))
      : paySettings.max_reject_attempts;
  const subRejectedRetry = ownSub && sub?.status === "pending" && subRejectCount > 0;

  const paymentStatus =
    order?.payment_status ??
    preorder?.payment_status ??
    (sub?.status === "active"
      ? "paid"
      : sub?.status === "cancelled" || subRejectedRetry
        ? "failed"
        : "pending");
  const paymentRef = ownOrder
    ? ((order as { payment_ref?: string | null } | null)?.payment_ref ?? null)
    : ownPreOrder
      ? preorder?.payment_ref ?? null
      : ownSub
        ? sub?.payment_ref ?? null
        : null;
  const rejectCount = ownOrder
    ? Math.max(0, Number((order as { payment_reject_count?: number } | null)?.payment_reject_count ?? 0))
    : ownPreOrder
      ? Math.max(0, Number(preorder?.payment_reject_count ?? 0))
      : subRejectCount;
  const maxAttempts = ownOrder || ownPreOrder ? paySettings.max_reject_attempts : subMaxAttempts;
  const rejectReason = ownOrder
    ? ((order as { payment_reject_reason?: string | null } | null)?.payment_reject_reason ?? null)
    : ownPreOrder
      ? preorder?.payment_reject_reason ?? null
      : ownSub
        ? (sub?.payment_reject_reason ?? sub?.cancel_reason ?? null)
        : null;

  const refLabel = order
    ? `#${order.order_no}`
    : preorder
      ? `#${preorder.preorder_no}`
      : sub
        ? sub.sub_no
        : "";
  const trackHref = order
    ? `/track?order=${order.order_no}`
    : preorder
      ? `/products/${preorder.product_slug}`
      : "/account/premium";

  return (
    <div className="min-h-[75vh] bg-[#eef2f5]/70 px-3 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-[460px]">
        <div className="mb-4 flex items-center justify-between text-[12px]">
          <Link
            href={trackHref}
            className="inline-flex items-center gap-1 font-medium text-neutral-600 transition hover:text-forest-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> ফিরে যান
          </Link>
          <span className="font-mono text-[11px] font-semibold text-neutral-500">
            পেমেন্ট · {refLabel}
          </span>
        </div>

        {isCod ? (
          <div className="overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-black/5">
            <div className="bg-gradient-to-br from-forest-700 to-forest-900 px-6 py-8 text-center text-white">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white/20">
                <CheckCircle2 className="h-8 w-8 text-white" />
              </span>
              <h1 className="mt-4 text-xl font-bold">
                ক্যাশ অন ডেলিভারি — পণ্য হাতে পেয়ে টাকা দিন
              </h1>
              <p className="mt-1.5 text-[13px] text-white/85">
                পণ্য ডেলিভারির সময় ডেলিভারি ম্যানকে ঠিক পরিমাণ টাকা দিন।
              </p>
            </div>
            <div className="p-5">
              {due != null ? (
                <div className="space-y-1.5 border-b border-neutral-100 py-2.5 text-[13px]">
                  {orderMoney && orderMoney.subtotal > 0 ? (
                    <div className="flex items-center justify-between text-[12px] text-neutral-500">
                      <span>ছাড়ের আগে মোট মূল্য (পণ্য + ডেলিভারি)</span>
                      <span className="font-semibold text-neutral-700">{money(orderMoney.grossBeforeDiscount, true)}</span>
                    </div>
                  ) : null}
                  {discountAmount > 0 ? (
                    <div className="flex items-center justify-between text-[12px] text-emerald-700">
                      <span>
                        ছাড়
                        {couponCode ? ` (${couponCode})` : ""}
                        {orderMoney?.hasBundle ? " · কম্বো টায়ার" : ""}
                      </span>
                      <span className="font-semibold">−{money(discountAmount, true)}</span>
                    </div>
                  ) : null}
                  {paidByWallet > 0 ? (
                    <div className="flex items-center justify-between text-[12px] text-[#c2410c]">
                      <span>ওয়ালেট ব্যালেন্স কর্তন</span>
                      <span className="font-semibold">−{money(paidByWallet, true)}</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="font-semibold text-neutral-600">
                      {paidByWallet > 0 || discountAmount > 0
                        ? "ডেলিভারিতে পরিশোধযোগ্য (ছাড়/ওয়ালেট কর্তনের পর)"
                        : "ডেলিভারিতে পরিশোধযোগ্য পরিমাণ"}
                    </span>
                    <span className="text-[16px] font-extrabold text-forest-900">
                      {money(due, true)}
                    </span>
                  </div>
                </div>
              ) : null}
              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <Link href={trackHref} className="btn-primary flex-1 justify-center">
                  <BadgeCheck className="h-4 w-4" /> অর্ডার ট্র্যাক করুন
                </Link>
                <Link href="/products" className="btn-ghost flex-1 justify-center">
                  আরও পণ্য দেখুন
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <PaymentGateway
            method={method}
            orderNo={order?.order_no ?? orderNo ?? undefined}
            subNo={sub?.sub_no ?? subNo ?? undefined}
            preorderNo={preorder?.preorder_no ?? preorderNo ?? undefined}
            amount={due}
            grossAmount={orderMoney ? orderMoney.grossBeforeDiscount : amount}
            paidByWallet={paidByWallet}
            discountAmount={discountAmount}
            couponCode={couponCode}
            initialPhone={ownOrder ? order?.phone ?? "" : ownPreOrder ? preorder?.customer_phone ?? "" : ""}
            initialPaymentStatus={paymentStatus}
            initialPaymentRef={paymentRef}
            canPoll={Boolean(ownOrder || ownPreOrder || ownSub)}
            trackHref={trackHref}
            helpline={store.phone || null}
            whatsapp={store.whatsapp || null}
            initialRejectCount={rejectCount}
            initialMaxAttempts={maxAttempts}
            initialRejectReason={rejectReason}
            helpNoteBn={paySettings.help_note_bn}
            helpNoteEn={paySettings.help_note_en}
          />
        )}
      </div>
    </div>
  );
}

type PaymentPreOrder = {
  preorder_no: string;
  product_slug: string;
  total: number | string;
  user_id: string | null;
  customer_phone: string | null;
  payment_method: string;
  payment_status: string;
  payment_ref: string | null;
  payment_reject_count?: number | null;
  payment_reject_reason?: string | null;
};

async function getPreOrderByNo(preorderNo: string): Promise<PaymentPreOrder | null> {
  const { data, error } = await db()
    .from("pre_orders")
    .select(
      "preorder_no, product_slug, total, user_id, customer_phone, payment_method, payment_status, payment_ref, payment_reject_count, payment_reject_reason"
    )
    .eq("preorder_no", preorderNo.toUpperCase())
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as PaymentPreOrder;
}

type PaymentSub = {
  sub_no: string;
  amount: number | string;
  status: string;
  plan_name_bn: string;
  user_id: string;
  payment_method: string | null;
  payment_ref: string | null;
  cancel_reason: string | null;
  payment_reject_count?: number | null;
  payment_reject_reason?: string | null;
  payment_max_attempts?: number | null;
};

async function getSubscription(subNo: string): Promise<PaymentSub | null> {
  const full = await db()
    .from("user_subscriptions")
    .select(
      "sub_no, amount, status, plan_name_bn, user_id, payment_method, payment_ref, cancel_reason, payment_reject_count, payment_reject_reason, payment_max_attempts"
    )
    .eq("sub_no", subNo.toUpperCase())
    .maybeSingle();
  if (!full.error && full.data) return full.data as unknown as PaymentSub;

  const basic = await db()
    .from("user_subscriptions")
    .select("sub_no, amount, status, plan_name_bn, user_id, payment_method, payment_ref, cancel_reason")
    .eq("sub_no", subNo.toUpperCase())
    .maybeSingle();
  if (!basic.error && basic.data) return basic.data as unknown as PaymentSub;

  /* Monthly food packages live in `subscriptions`, not `user_subscriptions`.
     Same payment flow as orders/premium: pay here, report the TrxID, and an
     admin verifies it before the plan goes active. */
  const { data: monthly, error } = await db()
    .from("subscriptions")
    .select("sub_no, price_monthly, status, package_name, user_id, payment_method, payment_ref")
    .eq("sub_no", subNo.toUpperCase())
    .maybeSingle();
  if (error || !monthly) return null;
  return {
    sub_no: monthly.sub_no,
    amount: monthly.price_monthly,
    status: monthly.status,
    plan_name_bn: monthly.package_name,
    user_id: monthly.user_id ?? "",
    payment_method: monthly.payment_method,
    payment_ref: monthly.payment_ref,
    cancel_reason: null,
    payment_reject_count: 0,
    payment_reject_reason: null,
    payment_max_attempts: null,
  };
}
