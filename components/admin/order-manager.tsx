"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, Ban, CheckCircle2, Download, HandCoins, Printer, QrCode, Search, Send, Trash2, X, XCircle } from "lucide-react";
import { useToast } from "@/lib/toast";
import { formatDateTimeBn, money, toBn } from "@/lib/format";
import { computeOrderMoney, netPayableHeadingBn } from "@/lib/order-money";
import type { Order } from "@/lib/types";
import { adminHref } from "@/lib/paths";
import { useAdminAccess } from "./admin-access-context";

const statuses = [
  { key: "received", label: "গৃহীত", tone: "bg-white/[0.07] text-sand-100/70" },
  { key: "packing", label: "প্যাকিং", tone: "bg-amber-500/15 text-amber-300" },
  { key: "shipped", label: "ডেলিভারির পথে", tone: "bg-sky-500/15 text-sky-300" },
  { key: "delivered", label: "সম্পন্ন", tone: "bg-leaf-600/20 text-leaf-700" },
  { key: "cancelled", label: "বাতিল", tone: "bg-red-500/15 text-red-300" },
];

const PAYMENT_LABEL: Record<string, { label: string; tone: string }> = {
  paid: { label: "পরিশোধিত", tone: "bg-leaf-600/20 text-leaf-700" },
  pending: { label: "বাকি", tone: "bg-amber-500/15 text-amber-300" },
  failed: { label: "তথ্য মেলেনি", tone: "bg-red-500/15 text-red-300" },
  refunded: { label: "রিফান্ডড", tone: "bg-sky-500/15 text-sky-300" },
};
const paymentBadge = (status: string) => PAYMENT_LABEL[status] ?? PAYMENT_LABEL.pending;

export function OrderManager({
  initial,
  dbReady,
  maxAttempts = 3,
}: {
  initial: Order[];
  dbReady: boolean;
  maxAttempts?: number;
}) {
  const router = useRouter();
  const toast = useToast();
  const { isAdmin, canDelete, can, openRequestModal } = useAdminAccess();
  const canDeleteOrder = (o: Order) =>
    isAdmin || (canDelete && o.status !== "delivered" && o.payment_status !== "paid");
  const canUpdateStatus = can("orders.write");
  const canCancel = can("orders.refund");
  /* Recording that the money was sent back is an admin/manager act; the SQL
     function refuses a customer-role id as actor. */
  const canRefund = can("orders.refund");
  const canManagePayments = can("orders.refund") || can("payments.manage");
  const canExport = can("data.export");

  const [orders, setOrders] = useState(initial);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [selected, setSelected] = useState<Order | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /* Why an order is being cancelled: "cancel" (admin decision) or
     "reject_payment" (the reported TrxID did not check out). */
  const [cancelling, setCancelling] = useState<{ order: Order; mode: "cancel" | "reject_payment" } | null>(null);
  const [reason, setReason] = useState("");
  /* Deleting is a separate, rarer step from cancelling: the row is gone, not
     marked. It gets its own confirmation so the two can never be confused. */
  const [deleting, setDeleting] = useState<Order | null>(null);
  /* Manual refunds. Nothing is reversed automatically in this shop: when a
     paid order is cancelled somebody has to send the money back by bKash/Nagad/
     bank and then record the TrxID here. This dialog is that record. */
  const [refunding, setRefunding] = useState<Order | null>(null);
  const [refundTrx, setRefundTrx] = useState("");
  const [refundMethod, setRefundMethod] = useState("bkash");
  /* "রিফান্ড বাকি" is not an order status — it cuts across statuses — so it is
     its own switch rather than one more chip in the status row. */
  const [refundOnly, setRefundOnly] = useState(false);

  const refundPendingCount = useMemo(
    () => orders.filter((o) => o.refund_status === "pending").length,
    [orders]
  );

  const filtered = useMemo(() => {
    let list = orders;
    if (statusFilter) list = list.filter((o) => o.status === statusFilter);
    if (refundOnly) list = list.filter((o) => o.refund_status === "pending");
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (o) =>
          o.order_no.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q) ||
          o.phone.includes(q)
      );
    }
    return list;
  }, [orders, query, statusFilter, refundOnly]);

  const counts = useMemo(
    () =>
      statuses.reduce<Record<string, number>>((acc, s) => {
        acc[s.key] = orders.filter((o) => o.status === s.key).length;
        return acc;
      }, {}),
    [orders]
  );

  function requestStatus(order: Order, status: string) {
    // Cancelling is never a one-click action: the reason is what the customer
    // and every seller in the order will read.
    if (status === "cancelled") {
      setReason("");
      setCancelling({ order, mode: "cancel" });
      return;
    }
    void updateStatus(order, status);
  }

  async function updateStatus(order: Order, status: string, cancel_reason?: string) {
    setBusy(order.id);
    try {
      const res = await fetch("/api/foisal/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, status, ...(cancel_reason ? { cancel_reason } : {}) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "আপডেট ব্যর্থ");
      applyPatch(order.id, { status: status as Order["status"], ...(json.data?.cancel_reason ? { cancel_reason: json.data.cancel_reason } : {}) });
      toast.success(status === "cancelled" ? "অর্ডার বাতিল — সেলার হিসাব ও স্টক ঠিক করা হয়েছে" : "স্টেটাস আপডেট হয়েছে", order.order_no);
      router.refresh();
    } catch (err) {
      toast.error("আপডেট ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /* Reject a reported payment: while attempts < maxAttempts, keeps the order
     alive and invites the customer to resubmit; only on the final strike can
     admin optionally cancel the order atomically. */
  async function confirmCancel(cancelOrderToo = false) {
    if (!cancelling) return;
    const { order, mode } = cancelling;
    setBusy(order.id);
    try {
      const res = await fetch("/api/foisal/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "reject_payment"
            ? {
                id: order.id,
                action: "reject_payment",
                cancel_reason: reason.trim() || undefined,
                cancel_order: cancelOrderToo,
              }
            : { id: order.id, status: "cancelled", cancel_reason: reason.trim() || undefined }
        ),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "ব্যর্থ");
      if (mode === "reject_payment") {
        const cancelled = Boolean(json.data?.cancelled);
        const nextCount = Number(json.data?.payment_reject_count ?? (order.payment_reject_count ?? 0) + 1);
        applyPatch(order.id, {
          ...(cancelled ? { status: "cancelled" as const } : {}),
          payment_status: "failed" as const,
          payment_reject_count: nextCount,
          payment_reject_reason: json.data?.payment_reject_reason ?? reason.trim() ?? null,
          ...(json.data?.payment_reject_history ? { payment_reject_history: json.data.payment_reject_history } : {}),
          ...(json.data?.cancel_reason ? { cancel_reason: json.data.cancel_reason } : {}),
        });
        toast.success(
          cancelled
            ? "সীমা শেষ — পেমেন্ট লক ও অর্ডার বাতিল করা হয়েছে"
            : json.data?.locked
              ? `সর্বোচ্চ ভুল চেষ্টা (${toBn(nextCount)}/${toBn(maxAttempts)}) — পেমেন্ট লক রাখা হয়েছে`
              : `রি-সাবমিট সুযোগ পাঠানো হয়েছে (${toBn(nextCount)}/${toBn(maxAttempts)})`,
          order.order_no
        );
      } else {
        applyPatch(order.id, {
          status: "cancelled",
          ...(json.data?.cancel_reason ? { cancel_reason: json.data.cancel_reason } : {}),
        });
        toast.success("অর্ডার বাতিল — সেলার হিসাব ও স্টক ঠিক করা হয়েছে", order.order_no);
      }
      setCancelling(null);
      router.refresh();
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function resetPaymentAttempts(order: Order) {
    setBusy(order.id);
    try {
      const res = await fetch("/api/foisal/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, action: "reset_payment_attempts" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "রিসেট ব্যর্থ");
      applyPatch(order.id, {
        payment_status: (json.data?.payment_status ?? "pending") as Order["payment_status"],
        payment_reject_count: 0,
        payment_reject_reason: null,
      });
      toast.success("পেমেন্ট চেষ্টা রিসেট করা হয়েছে (০/" + toBn(maxAttempts) + ")", order.order_no);
      router.refresh();
    } catch (err) {
      toast.error("রিসেট ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /* Permanently remove the order (and its items / sub-orders / parcel) from the
     history. Stock and coupon use are restored server-side when the order was
     still live; nobody is notified. */
  async function removeOrder() {
    if (!deleting) return;
    const order = deleting;
    setBusy(order.id);
    try {
      const res = await fetch(`/api/foisal/orders?id=${order.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "মুছে ফেলা যায়নি");
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      toast.success(`অর্ডার ${order.order_no} মুছে ফেলা হয়েছে`, json.data?.restocked_items ? `স্টকে ${toBn(json.data.restocked_items)}টি ফেরত গেছে` : undefined);
      setDeleting(null);
      setSelected(null);
      router.refresh();
    } catch (err) {
      toast.error("মুছে ফেলা ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function applyPatch(id: string, patch: Partial<Order>) {
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
    setSelected((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
  }

  async function markPaid(order: Order) {
    setBusy(order.id);
    try {
      const res = await fetch("/api/foisal/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, payment_status: "paid" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message ?? "আপডেট ব্যর্থ");
      applyPatch(order.id, {
        payment_status: "paid",
        ...(json?.data?.refund_status ? { refund_status: json.data.refund_status } : {}),
        ...(json?.data?.refund_amount != null ? { refund_amount: Number(json.data.refund_amount) } : {}),
      });
      toast.success(
        json?.data?.refund_status === "pending"
          ? "টাকা পাওয়া গেছে — এখন গ্রাহককে হাতে ফেরত পাঠিয়ে TrxID দিন"
          : order.payment_ref
            ? `ভেরিফাই হয়েছে — TrxID: ${order.payment_ref}`
            : "পেমেন্ট পরিশোধিত হিসেবে চিহ্নিত",
        order.order_no
      );
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /* Record a manual refund. The TrxID is mandatory: without it there is no
     evidence the money ever left, and the order would look settled forever. */
  async function confirmRefund() {
    if (!refunding) return;
    const order = refunding;
    const trx = refundTrx.trim();
    if (trx.length < 3) {
      toast.error("TrxID দিন", "যে ট্রানজেকশনে টাকা পাঠিয়েছেন তার আইডি ছাড়া রেকর্ড করা যাবে না");
      return;
    }
    setBusy(order.id);
    try {
      const res = await fetch("/api/foisal/orders/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, refund_method: refundMethod, refund_trx_id: trx }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "রিফান্ড রেকর্ড করা যায়নি");

      applyPatch(order.id, {
        refund_status: "done",
        refund_amount: Number(json.data?.refund_amount ?? order.refund_amount ?? 0),
        refund_method: json.data?.refund_method ?? refundMethod,
        refund_trx_id: json.data?.refund_trx_id ?? trx.toUpperCase(),
        refunded_at: json.data?.refunded_at ?? new Date().toISOString(),
        payment_status: "refunded",
      });
      toast.success(
        "রিফান্ড রেকর্ড হয়েছে",
        `${order.order_no} · TrxID: ${json.data?.refund_trx_id ?? trx.toUpperCase()}`
      );
      setRefunding(null);
      setRefundTrx("");
      router.refresh();
    } catch (err) {
      toast.error("রিফান্ড রেকর্ড ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function exportCsv() {
    const header = [
      "অর্ডার",
      "তারিখ",
      "কাস্টমার",
      "ফোন",
      "জেলা",
      "স্টেটাস",
      "পেমেন্ট",
      "সাবটোটাল",
      "ডেলিভারি",
      "ছাড়ের আগে মোট",
      "কুপন ছাড়",
      "ওয়ালেট কর্তন",
      "পরিশোধযোগ্য/পরিশোধিত (নেট)",
    ];
    const rows = filtered.map((o) => {
      const m = computeOrderMoney(o);
      return [
        o.order_no,
        new Date(o.created_at).toISOString(),
        o.customer_name,
        o.phone,
        o.district,
        o.status,
        o.payment_status,
        m.subtotal,
        m.delivery === 0 ? "ফ্রি" : m.delivery,
        m.grossBeforeDiscount,
        m.couponDiscount,
        m.walletUsed,
        m.netPayable,
      ];
    });
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV ডাউনলোড হয়েছে");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">অর্ডার ব্যবস্থাপনা</h1>
          <p className="text-[12px] text-sand-100/60">{toBn(orders.length)}টি অর্ডার</p>
        </div>
        {canExport ? (
          <button onClick={exportCsv} className="btn-ghost btn-sm">
            <Download className="h-4 w-4" /> CSV রপ্তানি
          </button>
        ) : null}
      </div>

      {!dbReady ? (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-200/90">
          ডেটাবেস সংযুক্ত নেই — অর্ডার লোড করা যাচ্ছে না।
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-52">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sand-100/30" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="অর্ডার নম্বর / নাম / ফোন"
            className="input !rounded-full !py-2.5 !pl-10 text-[12.5px]"
          />
        </label>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          <button onClick={() => setStatusFilter("")} className={`chip shrink-0 ${!statusFilter ? "chip-active" : ""}`}>
            সব ({toBn(orders.length)})
          </button>
          <button
            onClick={() => setRefundOnly((v) => !v)}
            className={`chip shrink-0 ${
              refundOnly ? "!border-amber-400/60 !bg-amber-500/20 !text-amber-200" : ""
            }`}
            title="যেসব বাতিল অর্ডারে গ্রাহকের টাকা এখনো ফেরত দেওয়া হয়নি"
          >
            <HandCoins className="mr-1 inline h-3 w-3" /> রিফান্ড বাকি ({toBn(refundPendingCount)})
          </button>
          {statuses.map((s) => (
            <button
              key={s.key}
              onClick={() => setStatusFilter(s.key)}
              className={`chip shrink-0 ${statusFilter === s.key ? "chip-active" : ""}`}
            >
              {s.label} ({toBn(counts[s.key] ?? 0)})
            </button>
          ))}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          {/* min-width makes the wrapper actually scroll instead of crushing
              the order number into one character per line on a phone */}
          <table className="w-full min-w-[760px] text-left text-[12px]">
            <thead className="bg-white/[0.02] text-[10.5px] uppercase tracking-wider text-sand-100/60">
              <tr>
                <th className="px-3 py-2.5 font-medium">অর্ডার</th>
                <th className="px-2 py-2.5 font-medium">কাস্টমার</th>
                <th className="px-2 py-2.5 font-medium">এলাকা</th>
                <th className="px-2 py-2.5 font-medium">পেমেন্ট</th>
                <th className="px-2 py-2.5 font-medium">স্টেটাস</th>
                <th className="px-3 py-2.5 text-right font-medium">মোট</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {filtered.map((o) => (
                <tr key={o.id} className="cursor-pointer hover:bg-white/[0.02]" onClick={() => setSelected(o)}>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <p className="font-mono text-[11px] font-semibold text-leaf-200">{o.order_no}</p>
                    <p className="text-[9.5px] text-sand-100/30">{formatDateTimeBn(o.created_at)}</p>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5">
                    <p className="truncate">{o.customer_name}</p>
                    <p className="text-[9.5px] text-sand-100/30">{o.phone}</p>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5">
                    <p>{o.district}</p>
                    <p className="text-[9.5px] text-sand-100/30">{o.upazila}</p>
                  </td>
                  <td className="px-2 py-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`badge !text-[9px] ${paymentBadge(o.payment_status).tone}`}>
                        {paymentBadge(o.payment_status).label}
                      </span>
                      {(o.payment_reject_count ?? 0) > 0 ? (
                        <span
                          className={`badge !text-[8.5px] ${
                            (o.payment_reject_count ?? 0) >= maxAttempts
                              ? "bg-red-500/20 text-red-300"
                              : "bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          ভুল {toBn(o.payment_reject_count ?? 0)}/{toBn(maxAttempts)}
                        </span>
                      ) : null}
                      {o.refund_status === "pending" ? (
                        <span className="badge !text-[8.5px] bg-amber-500/25 text-amber-100" title="গ্রাহকের টাকা এখনো পাঠানো হয়নি">
                          <HandCoins className="mr-0.5 inline h-2.5 w-2.5" /> রিফান্ড বাকি
                        </span>
                      ) : o.refund_status === "done" ? (
                        <span className="badge !text-[8.5px] bg-sky-500/20 text-sky-200" title={`TrxID: ${o.refund_trx_id ?? "—"}`}>
                          রিফান্ড সম্পন্ন
                        </span>
                      ) : null}
                    </div>
                    {o.payment_ref ? (
                      <p className="mt-0.5 max-w-[140px] truncate font-mono text-[9px] text-sand-100/60" title={o.payment_ref}>
                        {o.payment_ref.split(" | ")[0]}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[9px] uppercase text-sand-100/30">{o.payment_method}</p>
                    )}
                  </td>
                  <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <select
                      value={o.status}
                      onChange={(e) => requestStatus(o, e.target.value)}
                      disabled={busy === o.id || !canUpdateStatus}
                      className="input !w-auto !rounded-lg !px-2 !py-1 !text-[10.5px]"
                    >
                      {statuses
                        .filter((s) => s.key !== "cancelled" || canCancel || o.status === "cancelled")
                        .map((s) => (
                          <option key={s.key} value={s.key} className="bg-ink-800">{s.label}</option>
                        ))}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {(() => {
                        const m = computeOrderMoney(o);
                        return (
                          <div className="text-right">
                            <p>{money(m.netPayable, true)}</p>
                            {m.hasAnyReduction ? (
                              <p className="text-[9.5px] font-normal text-sand-100/45">
                                মোট {money(m.grossBeforeDiscount, true)}
                              </p>
                            ) : null}
                          </div>
                        );
                      })()}
                      {isAdmin ? (
                        <Link
                          href={adminHref(`orders/${o.order_no}/label?mode=invoice`)}
                          target="_blank"
                          onClick={(e) => e.stopPropagation()}
                          className="rounded-lg p-1.5 text-sand-100/60 hover:bg-leaf-600/15 hover:text-leaf-200"
                          aria-label={`অর্ডার ${o.order_no}-এর ইনভয়েস`}
                          title="ইনভয়েস / রসিদ প্রিন্ট"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </Link>
                      ) : null}
                      {canDeleteOrder(o) ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleting(o);
                          }}
                          className="rounded-lg p-1.5 text-sand-100/30 hover:bg-red-500/15 hover:text-red-300"
                          aria-label={`অর্ডার ${o.order_no} মুছুন`}
                          title="অর্ডার মুছে ফেলুন"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openRequestModal({
                              requestType: "delete",
                              entity: "orders",
                              entityId: o.id,
                              entityLabel: o.order_no,
                            });
                          }}
                          className="rounded-lg p-1.5 text-sand-100/50 hover:bg-amber-500/15 hover:text-amber-700"
                          aria-label={`অর্ডার ${o.order_no} মুছতে/বদলাতে অ্যাডমিনকে অনুরোধ`}
                          title="ডিলিট বা পরিবর্তনের অনুরোধ পাঠান"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length ? (
          <p className="py-10 text-center text-[12px] text-sand-100/60">কোনো অর্ডার পাওয়া যায়নি</p>
        ) : null}
      </div>

      {/* refund dialog — the record of money that actually left the shop */}
      {refunding ? (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-ink-950/80 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void confirmRefund();
            }}
            className="card w-full max-w-md p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold">রিফান্ড সম্পন্ন করুন</h2>
                <p className="mt-0.5 text-[11.5px] text-sand-100/60">
                  {refunding.order_no} · {refunding.customer_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefunding(null)}
                className="rounded-lg p-1 text-sand-100/50 hover:bg-white/5"
                aria-label="বন্ধ করুন"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[12px] text-amber-100">
              <p className="font-bold">ফেরত দিতে হবে: {money(Number(refunding.refund_amount ?? 0), true)}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-amber-100/85">
                এই টাকা ইতিমধ্যে গ্রাহককে পাঠিয়েছেন তবেই রেকর্ড করুন। অ্যাপ নিজে কোনো টাকা
                ফেরত দেয় না — শুধু আপনার দেওয়া তথ্য সংরক্ষণ করে।
              </p>
            </div>

            <label className="mt-3 block text-[11.5px] text-sand-100/70">
              যে মাধ্যমে পাঠিয়েছেন
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value)}
                className="input mt-1 !py-2 text-[12.5px]"
              >
                <option value="bkash">বিকাশ</option>
                <option value="nagad">নগদ</option>
                <option value="rocket">রকেট</option>
                <option value="bank">ব্যাংক</option>
                <option value="cash">হাতে হাতে</option>
                <option value="other">অন্যান্য</option>
              </select>
            </label>

            <label className="mt-3 block text-[11.5px] text-sand-100/70">
              TrxID (বাধ্যতামূলক)
              <input
                value={refundTrx}
                onChange={(e) => setRefundTrx(e.target.value)}
                placeholder="যেমন: 9F7HK2LM3P"
                autoComplete="off"
                className="input mt-1 font-mono !py-2 text-[12.5px] uppercase"
              />
            </label>

            <p className="mt-2 text-[10.5px] leading-relaxed text-sand-100/45">
              একবার রেকর্ড হলে আর বদলানো যাবে না (অডিট লগে থেকে যাবে)। ভুল হলে অ্যাডমিনের
              সাথে যোগাযোগ করুন।
            </p>

            <div className="mt-4 flex gap-2">
              <button type="submit" disabled={busy === refunding.id} className="btn-primary btn-sm">
                <CheckCircle2 className="h-3.5 w-3.5" /> রিফান্ড রেকর্ড করুন
              </button>
              <button type="button" onClick={() => setRefunding(null)} className="btn-ghost btn-sm">
                বাতিল
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* cancel / reject-payment dialog */}
      {cancelling ? (
        (() => {
          const isReject = cancelling.mode === "reject_payment";
          const prevCount = Math.max(0, Number(cancelling.order.payment_reject_count ?? 0));
          const nextCount = prevCount + 1;
          const remainingAfter = Math.max(0, maxAttempts - nextCount);
          const isFinalStrike = isReject && nextCount >= maxAttempts;

          return (
            <div className="fixed inset-0 z-[95] flex items-center justify-center bg-ink-950/80 p-3 backdrop-blur-sm" role="dialog" aria-modal="true">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void confirmCancel(false);
                }}
                className="card w-full max-w-md p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[15px] font-bold text-neu-ink">
                      {!isReject
                        ? "অর্ডার বাতিল"
                        : isFinalStrike
                          ? `সর্বোচ্চ ভুল চেষ্টা (${toBn(nextCount)}/${toBn(maxAttempts)})`
                          : `ভুল পেমেন্ট তথ্য — রি-সাবমিট চাই (${toBn(nextCount)}/${toBn(maxAttempts)})`}
                    </h2>
                    <p className="mt-0.5 font-mono text-[11px] text-neu-muted">{cancelling.order.order_no}</p>
                  </div>
                  <button type="button" onClick={() => setCancelling(null)} className="neu-icon-btn" aria-label="বন্ধ">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {isReject && cancelling.order.payment_ref ? (
                  <p className="mt-3 rounded-lg bg-neu-inset/60 px-3 py-2 text-[11.5px] text-neu-muted">
                    রিপোর্ট করা তথ্য: <span className="font-mono text-neu-ink">{cancelling.order.payment_ref}</span>
                  </p>
                ) : null}

                <label className="mt-3 block">
                  <span className="label">কারণ (গ্রাহক দেখতে পাবেন)</span>
                  <textarea
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="input resize-none"
                    placeholder={
                      isReject
                        ? "যেমন: bKash-এ এই TrxID পাওয়া যায়নি অথবা Sender Number ভুল"
                        : "যেমন: পণ্য স্টকে নেই"
                    }
                    maxLength={300}
                  />
                </label>

                {!isReject ? (
                  <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
                    এতে সেলারদের সাব-অর্ডার বাতিল হবে (বিক্রয় থেকে বাদ), স্টক ফিরে আসবে, কুপনের ব্যবহার ফেরত যাবে এবং
                    গ্রাহক ও সেলার নোটিফিকেশন পাবেন।
                  </div>
                ) : isFinalStrike ? (
                  <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] leading-relaxed text-red-200">
                    এটি গ্রাহকের শেষ সুযোগ ({toBn(nextCount)}/{toBn(maxAttempts)})। এর পর গ্রাহক আর নিজে পেমেন্ট তথ্য জমা দিতে
                    পারবেন না এবং হেল্পলাইনে যোগাযোগের নির্দেশনা দেখবেন। চাইলে এখনই অর্ডারটি বাতিল করতে পারেন।
                  </div>
                ) : (
                  <div className="mt-3 rounded-lg border border-orange-200 bg-[#fceee6] px-3 py-2 text-[11px] leading-relaxed text-[#7c2d12]">
                    অর্ডারটি <strong>এখন বাতিল হবে না</strong>। গ্রাহক আরও <strong>{toBn(remainingAfter)} বার</strong> সঠিক
                    TrxID ও Sender Number জমা দেওয়ার সুযোগ পাবেন এবং সরাসরি পেমেন্ট লিঙ্কসহ নোটিফিকেশন পাবেন।
                  </div>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  {!isReject ? (
                    <button type="submit" disabled={busy === cancelling.order.id} className="btn-danger flex-1">
                      {busy === cancelling.order.id ? "হচ্ছে…" : "অর্ডার বাতিল করুন"}
                    </button>
                  ) : isFinalStrike ? (
                    <>
                      <button
                        type="submit"
                        disabled={busy === cancelling.order.id}
                        className="btn-ghost flex-1 !border-amber-500/40 !text-amber-200"
                      >
                        {busy === cancelling.order.id ? "হচ্ছে…" : "শুধু লক রাখুন"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void confirmCancel(true)}
                        disabled={busy === cancelling.order.id}
                        className="btn-danger flex-1"
                      >
                        {busy === cancelling.order.id ? "হচ্ছে…" : "লক ও বাতিল করুন"}
                      </button>
                    </>
                  ) : (
                    <button type="submit" disabled={busy === cancelling.order.id} className="btn-primary flex-1">
                      {busy === cancelling.order.id
                        ? "হচ্ছে…"
                        : `রি-সাবমিট চাই (${toBn(nextCount)}/${toBn(maxAttempts)})`}
                    </button>
                  )}
                  <button type="button" onClick={() => setCancelling(null)} className="btn-ghost">
                    ফিরে যান
                  </button>
                </div>
              </form>
            </div>
          );
        })()
      ) : null}

      {/* delete confirmation */}
      {deleting ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-ink-950/80 p-3 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-order-title"
        >
          <div className="card w-full max-w-md p-5">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-red-500/10 text-red-300">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2 id="delete-order-title" className="text-[15px] font-bold text-neu-ink">
                  অর্ডার মুছে ফেলবেন?
                </h2>
                <p className="mt-0.5 font-mono text-[11px] text-neu-muted">{deleting.order_no}</p>
              </div>
              <button type="button" onClick={() => setDeleting(null)} className="neu-icon-btn ml-auto" aria-label="বন্ধ">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-[12px] leading-relaxed text-neu-muted">
              অর্ডারটি হিস্ট্রি থেকে <span className="font-semibold text-neu-ink">স্থায়ীভাবে</span> মুছে যাবে —
              আইটেম, সেলারদের সাব-অর্ডার ও পার্সেল/লেবেল সহ। এটি বাতিল নয়: গ্রাহক বা সেলার কেউ নোটিফিকেশন পাবেন না।
            </p>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-red-300">মুছে যাবে</p>
                <ul className="mt-1.5 space-y-1 text-[11.5px] text-neu-ink">
                  <li>· {toBn((deleting.order_items ?? []).length)}টি আইটেম</li>
                  <li>· {money(computeOrderMoney(deleting).netPayable, true)} এর অর্ডার রেকর্ড</li>
                  {deleting.payment_status === "paid" ? <li className="text-red-300">· পরিশোধিত পেমেন্টের রেকর্ডও</li> : null}
                </ul>
              </div>
              <div className="rounded-xl border border-leaf-600/20 bg-leaf-600/5 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-leaf-700">স্বয়ংক্রিয়</p>
                <ul className="mt-1.5 space-y-1 text-[11.5px] text-neu-ink">
                  {deleting.status !== "delivered" && deleting.status !== "cancelled" ? (
                    <>
                      <li>· স্টক আগের জায়গায় ফেরত</li>
                      <li>· কুপন ব্যবহার ফেরত (থাকলে)</li>
                    </>
                  ) : (
                    <li>· {deleting.status === "delivered" ? "ডেলিভারি হয়ে গেছে — স্টক ফেরত দরকার নেই" : "বাতিল অর্ডারে স্টক আগেই ফেরত গেছে"}</li>
                  )}
                  <li>· অডিট লগে কপি থাকবে</li>
                </ul>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleting(null)} className="btn-ghost btn-sm min-h-[40px]" disabled={busy === deleting.id}>
                বাতিল
              </button>
              <button type="button" onClick={() => void removeOrder()} disabled={busy === deleting.id} className="btn-danger btn-sm min-h-[40px] min-w-[140px]">
                {busy === deleting.id ? "মুছে ফেলা হচ্ছে…" : "হ্যাঁ, মুছে ফেলুন"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* invoice drawer */}
      {selected ? (
        <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-ink-950/80 p-3 backdrop-blur-sm sm:p-6 print:bg-white print:p-0">
          <div className="card my-4 w-full max-w-lg p-5 print:border-0 print:bg-white print:text-black">
            <div className="flex items-center justify-between print:hidden">
              <h2 className="text-[15px] font-bold">অর্ডার বিস্তারিত</h2>
              <div className="flex gap-1">
                <button onClick={() => window.print()} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="প্রিন্ট">
                  <Printer className="h-4 w-4" />
                </button>
                <button onClick={() => setSelected(null)} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="বন্ধ">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-3 border-b border-white/[0.08] pb-3 print:border-black/20">
              <p className="text-[16px] font-bold">বিশ্বাস এগ্রো — ইনভয়েস</p>
              <p className="font-mono text-[11px]">{selected.order_no}</p>
              <p className="text-[10.5px] text-sand-100/60 print:text-black/60">{formatDateTimeBn(selected.created_at)}</p>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-[11.5px]">
              <div>
                <p className="text-[9.5px] uppercase tracking-wider opacity-50">বিল টু</p>
                <p className="font-semibold">{selected.customer_name}</p>
                <p>{selected.phone}</p>
                {selected.email ? <p className="opacity-70">{selected.email}</p> : null}
              </div>
              <div>
                <p className="text-[9.5px] uppercase tracking-wider opacity-50">ডেলিভারি ঠিকানা</p>
                <p>{selected.address}</p>
                <p>{selected.upazila}, {selected.district}, {selected.division}</p>
              </div>
            </div>

            {/* ── payment verification ─────────────────────────────────────── */}
            <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 print:border-black/15 print:bg-black/[0.02]">
              <div className="flex items-center justify-between">
                <p className="text-[9.5px] uppercase tracking-wider opacity-50">পেমেন্ট যাচাই</p>
                <span className={`badge !text-[9px] ${paymentBadge(selected.payment_status).tone}`}>
                  {paymentBadge(selected.payment_status).label}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11.5px]">
                <span className="opacity-60">মাধ্যম</span>
                <span className="font-medium uppercase">{selected.payment_method}</span>
              </div>
              {(() => {
                const sm = computeOrderMoney(selected);
                return (
                  <div className="mt-1 flex items-center justify-between text-[11.5px]">
                    <span className="opacity-60">
                      {selected.payment_status === "paid" ? "পরিশোধিত পরিমাণ" : "প্রত্যাশিত পেমেন্ট"}
                    </span>
                    <span className="font-bold text-leaf-200">{money(sm.netPayable, true)}</span>
                  </div>
                );
              })()}
              {selected.payment_ref ? (
                <>
                  <div className="mt-1 flex items-start justify-between gap-3">
                    <span className="opacity-60">TrxID</span>
                    <span className="break-all text-right font-mono text-[11px] text-leaf-200">{selected.payment_ref}</span>
                  </div>
                  {selected.payment_ref.includes(" | ") ? (
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <span className="opacity-60">প্রেমিত নম্বর</span>
                      <span className="break-all text-right font-mono text-[11px]">{selected.payment_ref.split(" | ")[1]}</span>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="mt-1 text-[10.5px] italic opacity-50">
                  গ্রাহক TrxID জমা দেননি — টাকা পাওয়ার পর চিহ্নিত করুন
                </p>
              )}

              {(selected.payment_reject_count ?? 0) > 0 ? (
                <div
                  className={`mt-2.5 rounded-lg border px-2.5 py-2 text-[10.5px] ${
                    (selected.payment_reject_count ?? 0) >= maxAttempts
                      ? "border-red-500/30 bg-red-500/10 text-red-200"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                  }`}
                >
                  <p className="font-bold">
                    ভুল তথ্য চেষ্টা: {toBn(selected.payment_reject_count ?? 0)} / {toBn(maxAttempts)}
                    {(selected.payment_reject_count ?? 0) >= maxAttempts
                      ? " · লক (এখন অর্ডার বাতিল বা রিসেট করতে পারবেন)"
                      : ` · বাকি ${toBn(Math.max(0, maxAttempts - (selected.payment_reject_count ?? 0)))} বার`}
                  </p>
                  {selected.payment_reject_reason ? (
                    <p className="mt-0.5 opacity-90">শেষ কারণ: {selected.payment_reject_reason}</p>
                  ) : null}
                  {Array.isArray(selected.payment_reject_history) && selected.payment_reject_history.length > 0 ? (
                    <ul className="mt-1.5 space-y-1 border-t border-white/10 pt-1.5 text-[10px] opacity-85">
                      {selected.payment_reject_history.map((entry, idx) => (
                        <li key={`${entry.rejected_at}-${idx}`} className="flex flex-wrap justify-between gap-x-2">
                          <span className="font-mono">{entry.ref || "—"}</span>
                          <span>{entry.reason}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>

            <table className="mt-3 w-full text-[11.5px]">
              <thead className="border-y border-white/[0.08] text-[9.5px] uppercase tracking-wider opacity-50 print:border-black/20">
                <tr>
                  <th className="py-1.5 text-left font-medium">পণ্য</th>
                  <th className="py-1.5 text-center font-medium">পরিমাণ</th>
                  <th className="py-1.5 text-right font-medium">মূল্য</th>
                </tr>
              </thead>
              <tbody>
                {(selected.order_items ?? []).map((it) => (
                  <tr key={it.id} className="border-b border-white/[0.04] print:border-black/10">
                    <td className="py-1.5">
                      <p className="font-medium">{it.name_bn}</p>
                      <p className="text-[10px] opacity-55">
                        {money(Number(it.price), true)} / {it.unit || "টি"}
                      </p>
                    </td>
                    <td className="py-1.5 text-center">
                      {toBn(it.quantity)} {it.unit || "টি"}
                    </td>
                    <td className="py-1.5 text-right font-medium">{money(Number(it.price) * it.quantity, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {(() => {
              const sm = computeOrderMoney(selected);
              return (
                <div className="mt-3 space-y-1.5 text-[11.5px]">
                  <div className="flex justify-between">
                    <span className="opacity-60">সাবটোটাল (পণ্যের মূল্য)</span>
                    <span>{money(sm.subtotal, true)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-60">ডেলিভারি চার্জ</span>
                    <span className={sm.delivery === 0 ? "font-semibold text-leaf-300" : ""}>
                      {sm.delivery === 0 ? "ফ্রি" : money(sm.delivery, true)}
                    </span>
                  </div>
                  {sm.hasAnyReduction ? (
                    <div className="flex justify-between border-t border-white/[0.06] pt-1 font-semibold">
                      <span>ছাড়ের আগে মোট মূল্য</span>
                      <span>{money(sm.grossBeforeDiscount, true)}</span>
                    </div>
                  ) : null}
                  {sm.hasDiscount ? (
                    <div className="flex justify-between text-leaf-300">
                      <span>কুপন ছাড় {sm.couponCode ? `(${sm.couponCode})` : ""}</span>
                      <span>−{money(sm.couponDiscount, true)}</span>
                    </div>
                  ) : null}
                  {sm.hasWallet ? (
                    <div className="flex justify-between text-amber-300">
                      <span>ওয়ালেট ব্যালেন্স কর্তন</span>
                      <span>−{money(sm.walletUsed, true)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between border-t border-white/[0.08] pt-2 text-[13.5px] font-bold print:border-black/20">
                    <span>{netPayableHeadingBn(sm)}</span>
                    <span className="text-leaf-200">{money(sm.netPayable, true)}</span>
                  </div>
                  {sm.totalSavings > 0 ? (
                    <p className="text-right text-[10px] text-leaf-300/85">
                      মোট সাশ্রয়: {money(sm.totalSavings, true)}
                    </p>
                  ) : null}
                </div>
              );
            })()}

            {selected.status === "cancelled" ? (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/8 p-3 text-[12px] text-red-200">
                <Ban className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">অর্ডার বাতিল</p>
                  <p className="mt-0.5 text-red-200/80">{selected.cancel_reason ?? "কারণ লেখা হয়নি"}</p>
                  <p className="mt-1 text-[10.5px] text-red-200/60">সেলারদের সাব-অর্ডার বাতিল, স্টক ফেরত ও নোটিফিকেশন পাঠানো হয়েছে।</p>
                </div>
              </div>
            ) : null}

            {/* ---- manual refund ------------------------------------------
                This shop never reverses a payment by itself: the owner sends
                the money back by bKash/Nagad/bank and records it here. The
                block therefore states plainly what to do next instead of
                showing a "refunded" badge nobody earned. */}
            {selected.refund_status === "pending" ? (
              <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-[12px] text-amber-100">
                <p className="flex items-center gap-1.5 font-bold">
                  <HandCoins className="h-4 w-4 shrink-0" /> রিফান্ড বাকি —{" "}
                  {money(Number(selected.refund_amount ?? 0), true)}
                </p>
                <p className="mt-1 leading-relaxed text-amber-100/85">
                  ওয়ালেটের অংশ ইতিমধ্যে ফেরত দেওয়া হয়েছে। বাকি টাকা গ্রাহককে হাতে
                  (bKash/Nagad/ব্যাংক) পাঠান, তারপর TrxID দিয়ে নিচের বোতামে রেকর্ড করুন।
                  {selected.payment_ref
                    ? " গ্রাহক যে TrxID পাঠিয়েছিলেন সেটি আগে যাচাই করুন — টাকা না পেলে রিফান্ড নয়।"
                    : " গ্রাহক কোনো TrxID জমা দেননি, তাই ফোনে যাচাই করে নিন।"}
                </p>
                <p className="mt-1 text-[10.5px] text-amber-100/60">
                  গ্রাহকের দেওয়া TrxID: <span className="font-mono">{selected.payment_ref?.split(" | ")[0] ?? "—"}</span>
                </p>
              </div>
            ) : selected.refund_status === "done" ? (
              <div className="mt-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-[12px] text-sky-100">
                <p className="font-bold">রিফান্ড সম্পন্ন — {money(Number(selected.refund_amount ?? 0), true)}</p>
                <p className="mt-1 font-mono text-[11px] text-sky-100/85">
                  {selected.refund_method ?? "manual"} · TrxID: {selected.refund_trx_id ?? "—"}
                </p>
                {selected.refunded_at ? (
                  <p className="text-[10.5px] text-sky-100/60">পাঠানো হয়েছে: {formatDateTimeBn(selected.refunded_at)}</p>
                ) : null}
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap gap-2 print:hidden">
              {canManagePayments &&
              selected.payment_status !== "paid" &&
              /* A cancelled order's payment can still be settled: the customer
                 says they sent money for an order that was cancelled, so it has
                 to be verified and — if it really arrived — sent back by hand.
                 Verifying it opens the refund request; it never marks anything
                 refunded by itself. */
              (selected.status !== "cancelled" || selected.refund_status == null) ? (
                <button
                  onClick={() => markPaid(selected)}
                  disabled={busy === selected.id}
                  className="btn-primary btn-sm"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {selected.status === "cancelled"
                    ? "টাকা পেয়েছি — রিফান্ড খুলুন"
                    : "ভেরিফাই করুন (পরিশোধিত)"}
                </button>
              ) : null}
              {selected.payment_status === "paid" ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-leaf-600/15 px-3 py-1.5 text-[11px] font-semibold text-leaf-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> পরিশোধিত
                </span>
              ) : null}
              {selected.payment_status === "failed" ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/15 px-3 py-1.5 text-[11px] font-semibold text-red-300">
                  <XCircle className="h-3.5 w-3.5" />
                  {(selected.payment_reject_count ?? 0) >= maxAttempts
                    ? `লক (${toBn(selected.payment_reject_count ?? 0)}/${toBn(maxAttempts)})`
                    : `তথ্য মেলেনি (${toBn(selected.payment_reject_count ?? 0)}/${toBn(maxAttempts)})`}
                </span>
              ) : null}
              {canManagePayments && selected.status !== "cancelled" && selected.payment_method !== "cod" && selected.payment_status !== "paid" ? (
                <button
                  onClick={() => {
                    setReason("");
                    setCancelling({ order: selected, mode: "reject_payment" });
                  }}
                  disabled={busy === selected.id}
                  className="btn-ghost btn-sm !border-amber-500/40 !text-amber-300 hover:!bg-amber-500/10"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  {(selected.payment_reject_count ?? 0) + 1 >= maxAttempts
                    ? "শেষ ভুল চিহ্নিত / বাতিল"
                    : `ভুল তথ্য — রি-সাবমিট (${toBn((selected.payment_reject_count ?? 0) + 1)}/${toBn(maxAttempts)})`}
                </button>
              ) : null}
              {canManagePayments && selected.status !== "cancelled" && (selected.payment_reject_count ?? 0) > 0 ? (
                <button
                  onClick={() => void resetPaymentAttempts(selected)}
                  disabled={busy === selected.id}
                  className="btn-ghost btn-sm !border-leaf-500/35 !text-leaf-300 hover:!bg-leaf-500/10"
                >
                  চেষ্টা রিসেট (০/{toBn(maxAttempts)})
                </button>
              ) : null}
              {canCancel &&
              selected.status !== "cancelled" &&
              (selected.payment_method === "cod" || (selected.payment_reject_count ?? 0) >= maxAttempts) ? (
                <button
                  onClick={() => {
                    setReason("");
                    setCancelling({ order: selected, mode: "cancel" });
                  }}
                  disabled={busy === selected.id}
                  className="btn-ghost btn-sm !border-red-500/30 !text-red-300 hover:!bg-red-500/10"
                >
                  <XCircle className="h-3.5 w-3.5" /> অর্ডার বাতিল
                </button>
              ) : null}
              {canRefund && selected.refund_status === "pending" ? (
                <button
                  onClick={() => {
                    setRefundTrx("");
                    setRefundMethod(
                      ["bkash", "nagad", "rocket"].includes(String(selected.payment_method))
                        ? String(selected.payment_method)
                        : "bkash"
                    );
                    setRefunding(selected);
                  }}
                  disabled={busy === selected.id}
                  className="btn-primary btn-sm !bg-amber-500/90 !text-ink-950 hover:!bg-amber-400"
                >
                  <HandCoins className="h-3.5 w-3.5" /> রিফান্ড সম্পন্ন করুন
                </button>
              ) : null}
              {canDeleteOrder(selected) && selected.refund_status !== "pending" ? (
                <button
                  onClick={() => setDeleting(selected)}
                  disabled={busy === selected.id}
                  className="btn-ghost btn-sm !border-red-500/30 !text-red-300 hover:!bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" /> অর্ডার মুছুন
                </button>
              ) : (
                <button
                  onClick={() =>
                    openRequestModal({
                      requestType: "delete",
                      entity: "orders",
                      entityId: selected.id,
                      entityLabel: selected.order_no,
                    })
                  }
                  className="btn-ghost btn-sm !border-amber-500/35 !text-amber-700 hover:!bg-amber-500/10"
                >
                  <Send className="h-3.5 w-3.5" /> ডিলিট / পরিবর্তনের অনুরোধ
                </button>
              )}
              {isAdmin ? (
                <>
                  <Link
                    href={adminHref(`orders/${selected.order_no}/label?mode=invoice`)}
                    className="btn-primary btn-sm"
                    target="_blank"
                  >
                    <Printer className="h-3.5 w-3.5" /> ইনভয়েস / রসিদ প্রিন্ট
                  </Link>
                  <Link
                    href={adminHref(`orders/${selected.order_no}/label?mode=label`)}
                    className="btn-ghost btn-sm"
                    target="_blank"
                  >
                    <QrCode className="h-3.5 w-3.5" /> শিপিং লেবেল + QR
                  </Link>
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
