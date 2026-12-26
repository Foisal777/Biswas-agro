import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CreditCard, MessageCircle, Package, Phone, ShieldAlert } from "lucide-react";
import { currentUser } from "@/lib/api";
import { getOrdersForUser } from "@/lib/data";
import { defaultPaymentSettings, defaultStoreSettings, getPaymentSettings, getStoreSettings } from "@/lib/site-settings";
import { formatDateBn, money, toBn } from "@/lib/format";
import { computeOrderMoney, netPayableHeadingBn } from "@/lib/order-money";
import { EmptyState } from "@/components/ui";
import { OrderItemActions } from "@/components/shop/order-item-actions";
import { OrderProgress } from "@/components/orders/order-progress";
import { CancelOrderButton } from "@/components/shop/cancel-order-button";
import type { Order, OrderItem } from "@/lib/types";

export const dynamic = "force-dynamic";

/* Private surface — keep it out of the index and out of snippets. */
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};


const statusLabels: Record<string, { bn: string; tone: string }> = {
  received: { bn: "গৃহীত", tone: "bg-white/[0.07] text-sand-100/70" },
  packing: { bn: "প্যাকিং", tone: "bg-amber-500/15 text-amber-300" },
  shipped: { bn: "ডেলিভারির পথে", tone: "bg-sky-500/15 text-sky-300" },
  delivered: { bn: "সম্পন্ন", tone: "bg-leaf-600/20 text-leaf-700" },
  cancelled: { bn: "বাতিল", tone: "bg-red-500/15 text-red-300" },
};

export default async function OrdersPage() {
  const user = await currentUser();
  if (!user) return null;

  const [orders, paySettings, store] = await Promise.all([
    getOrdersForUser(user.id).catch(() => []) as Promise<(Order & { order_items: OrderItem[] })[]>,
    getPaymentSettings().catch(() => defaultPaymentSettings),
    getStoreSettings().catch(() => defaultStoreSettings),
  ]);

  if (!orders.length) {
    return (
      <EmptyState
          icon={<Package className="h-6 w-6" strokeWidth={1.75} aria-hidden />}
        title="এখনো কোনো অর্ডার নেই"
        body="আপনার প্রথম তাজা বাজার শুরু করুন — খামার থেকে সরাসরি।"
        action={<Link href="/products" className="btn-primary">পণ্য দেখুন</Link>}
      />
    );
  }

  const maxAttempts = paySettings.max_reject_attempts;
  const phoneDigits = (store.phone || "").replace(/[^\d+]/g, "");
  const waDigits = (store.whatsapp || store.phone || "").replace(/[^\d]/g, "");

  return (
    <div className="space-y-3">
      {orders.map((order) => {
        const status = statusLabels[order.status] ?? statusLabels.received;
        const isOnline = order.payment_method !== "cod";
        const rejectCount = Math.max(0, Number(order.payment_reject_count ?? 0));
        const remaining = Math.max(0, maxAttempts - rejectCount);
        const paymentFailed = isOnline && order.status !== "cancelled" && order.payment_status === "failed";
        const paymentLocked = paymentFailed && rejectCount >= maxAttempts;
        const paymentNeedsRetry = paymentFailed && rejectCount < maxAttempts;
        const paymentUnstarted =
          isOnline && order.status !== "cancelled" && order.payment_status === "pending" && !order.payment_ref;
        const payHref = `/payment/${encodeURIComponent(order.payment_method)}?order=${encodeURIComponent(order.order_no)}`;

        const orderMoney = computeOrderMoney({
          subtotal: order.subtotal,
          delivery_charge: order.delivery_charge,
          discount: order.discount,
          wallet_used: (order as { wallet_used?: number | null }).wallet_used,
          total: order.total,
          coupon_code: order.coupon_code,
          payment_status: order.payment_status,
          payment_method: order.payment_method,
        });

        const paymentText =
          order.payment_status === "paid"
            ? "পরিশোধিত"
            : paymentLocked
              ? `লক (${toBn(rejectCount)}/${toBn(maxAttempts)})`
              : paymentNeedsRetry
                ? "তথ্য মেলেনি"
                : order.payment_ref
                  ? "যাচাই চলছে"
                  : "অপরিশোধিত";

        return (
          <article key={order.id} className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-mono text-[13px] font-bold text-leaf-200">{order.order_no}</p>
                <p className="text-[11px] text-sand-100/60">{formatDateBn(order.created_at)}</p>
              </div>
              <span className={`badge ${status.tone}`}>{status.bn}</span>
              <div className="text-right">
                <p className="text-[10.5px] text-sand-100/60">{netPayableHeadingBn(orderMoney)}</p>
                <p className="text-[14px] font-bold">{money(orderMoney.netPayable, true)}</p>
                {orderMoney.hasAnyReduction ? (
                  <p className="text-[10px] text-sand-100/50">
                    ছাড়ের আগে মোট {money(orderMoney.grossBeforeDiscount, true)}
                    {orderMoney.hasDiscount || orderMoney.hasBundle
                      ? ` · ছাড় −${money(orderMoney.couponDiscount + orderMoney.bundleDiscount, true)}`
                      : ""}
                    {orderMoney.hasWallet ? ` · ওয়ালেট −${money(orderMoney.walletUsed, true)}` : ""}
                  </p>
                ) : null}
                <p className="text-[10.5px] text-sand-100/60">
                  {order.payment_method === "cod" ? "ক্যাশ অন ডেলিভারি" : order.payment_method.toUpperCase()}
                  {" · "}
                  {paymentText}
                </p>
              </div>
            </div>

            {order.order_items?.length ? (
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {order.order_items.slice(0, 4).map((it) => (
                  <li key={it.id} className="badge bg-white/[0.04] text-sand-100/60">
                    {it.name_bn} ×{it.quantity}
                  </li>
                ))}
                {order.order_items.length > 4 ? (
                  <li className="badge bg-white/[0.04] text-sand-100/60">
                    +{order.order_items.length - 4}
                  </li>
                ) : null}
              </ul>
            ) : null}

            {/* Wrong payment details — retry allowed OR locked with helpline */}
            {paymentNeedsRetry ? (
              <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/[0.09] p-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <div className="min-w-0 flex-1 space-y-1.5 text-[12px]">
                    <p className="font-bold text-amber-900 dark:text-amber-200">
                      পেমেন্ট তথ্য মেলেনি — আবার জমা দিন ({toBn(rejectCount)}/{toBn(maxAttempts)} · বাকি {toBn(remaining)} বার)
                    </p>
                    {order.payment_reject_reason ? (
                      <p className="text-amber-800 dark:text-amber-200/85">
                        কারণ: <span className="font-medium">{order.payment_reject_reason}</span>
                      </p>
                    ) : null}
                    <p className="text-[11px] leading-relaxed text-amber-800/85 dark:text-amber-100/75">
                      {paySettings.help_note_bn}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link href={payHref} className="btn-primary btn-sm">
                        <CreditCard className="h-3.5 w-3.5" /> আবার পেমেন্ট তথ্য দিন
                      </Link>
                      {phoneDigits ? (
                        <a href={`tel:${phoneDigits}`} className="btn-ghost btn-sm">
                          <Phone className="h-3.5 w-3.5" /> হেল্পলাইন
                        </a>
                      ) : null}
                      {waDigits ? (
                        <a
                          href={`https://wa.me/${waDigits}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-ghost btn-sm"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            ) : paymentLocked ? (
              <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/[0.08] p-3">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                  <div className="min-w-0 flex-1 space-y-1.5 text-[12px]">
                    <p className="font-bold text-red-800 dark:text-red-200">
                      সর্বোচ্চ ভুল পেমেন্ট চেষ্টা শেষ ({toBn(rejectCount)}/{toBn(maxAttempts)})
                    </p>
                    {order.payment_reject_reason ? (
                      <p className="text-red-700 dark:text-red-200/85">
                        কারণ: <span className="font-medium">{order.payment_reject_reason}</span>
                      </p>
                    ) : null}
                    <p className="text-[11px] leading-relaxed text-red-700/90 dark:text-red-100/80">
                      {paySettings.help_note_bn}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {phoneDigits ? (
                        <a href={`tel:${phoneDigits}`} className="btn-danger btn-sm">
                          <Phone className="h-3.5 w-3.5" /> হেল্পলাইনে কল করুন
                        </a>
                      ) : null}
                      {waDigits ? (
                        <a
                          href={`https://wa.me/${waDigits}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-ghost btn-sm"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                        </a>
                      ) : null}
                      <Link href="/contact" className="btn-ghost btn-sm">
                        সাপোর্ট মেসেজ
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* The whole journey, right here */}
            <OrderProgress
              status={order.status}
              deliveredAt={order.delivered_at}
              etaDays={order.eta_days}
              cancelReason={order.cancel_reason}
            />

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {paymentUnstarted ? (
                <Link href={payHref} className="btn-primary btn-sm">
                  <CreditCard className="h-3.5 w-3.5" /> পেমেন্ট সম্পন্ন করুন
                </Link>
              ) : null}
              <Link href={`/track?order=${order.order_no}`} className="btn-ghost btn-sm">
                বিস্তারিত ট্র্যাকিং
              </Link>
              <CancelOrderButton
                orderNo={order.order_no}
                status={order.status}
                refundStatus={order.refund_status ?? null}
                refundAmount={Number(order.refund_amount ?? 0)}
              />
              {order.status === "delivered" ? (
                <Link href={`/order-success?order=${order.order_no}`} className="btn-ghost btn-sm">
                  ইনভয়েস দেখুন
                </Link>
              ) : null}
            </div>

            {order.status === "delivered" && order.order_items?.length ? (
              <OrderItemActions
                orderId={order.id}
                items={order.order_items.map((it) => ({
                  id: it.id,
                  productId: it.product_id ?? null,
                  nameBn: it.name_bn,
                }))}
              />
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
