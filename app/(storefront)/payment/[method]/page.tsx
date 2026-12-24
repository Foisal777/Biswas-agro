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
import { PaymentGateway } from "@/components/payment/payment-gateway";
import { db } from "@/lib/db";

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
  searchParams: Promise<{ order?: string; sub?: string; preorder?: string }>;
}) {
  const { method: methodCode } = await params;
  const { order: orderNo, sub: subNo, preorder: preorderNo } = await searchParams;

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

  const amount = order
    ? Number(order.total)
    : preorder
      ? Number(preorder.total)
      : sub
        ? Number(sub.amount)
        : null;
  const paidByWallet = order
    ? Number((order as { wallet_used?: number }).wallet_used ?? 0)
    : 0;
  const due =
    amount == null
      ? null
      : Math.max(0, Math.round((amount - paidByWallet) * 100) / 100);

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
              {amount != null ? (
                <div className="flex items-center justify-between border-b border-neutral-100 py-2 text-[13px]">
                  <span className="text-neutral-500">পরিশোধযোগ্য পরিমাণ</span>
                  <span className="font-extrabold text-forest-900">
                    {money(due ?? amount, true)}
                  </span>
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
            paidByWallet={paidByWallet}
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
