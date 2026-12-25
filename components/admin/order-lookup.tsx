"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  MapPin,
  Package,
  Phone,
  Search,
  Store,
  UserRound,
  Wallet,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { adminHref } from "@/lib/paths";
import { money as formatTaka } from "@/lib/format";
import { computeOrderMoney } from "@/lib/order-money";

type LookupCustomer = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  custom_role: string | null;
  is_active: boolean;
  is_seller: boolean;
  premium_until: string | null;
  wallet_balance: number;
  wallet_earned: number;
  wallet_spent: number;
  created_at: string;
  last_login_at: string | null;
  stats: {
    totalOrders: number;
    deliveredOrders: number;
    cancelledOrders: number;
    totalSpent: number;
  };
};

type LookupOrder = {
  id: string;
  order_no: string;
  user_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  division: string | null;
  district: string | null;
  upazila: string | null;
  address: string | null;
  delivery_note: string | null;
  subtotal: number;
  delivery_charge: number;
  discount: number;
  wallet_used: number;
  total: number;
  coupon_code: string | null;
  payment_method: string | null;
  payment_status: string | null;
  payment_ref: string | null;
  payment_reject_count: number | null;
  payment_reject_reason: string | null;
  status: string;
  eta_days: string | null;
  admin_note: string | null;
  cancel_reason: string | null;
  delivered_at: string | null;
  created_at: string;
};

type LookupItem = {
  id: string;
  order_id: string;
  name_bn: string;
  unit: string | null;
  price: number;
  quantity: number;
};

type LookupSubOrder = {
  id: string;
  order_id: string;
  sub_no: string;
  seller_name: string | null;
  seller_phone: string | null;
  subtotal: number;
  status: string;
};

type LookupAddress = {
  id: string;
  user_id: string;
  label: string | null;
  full_name: string | null;
  phone: string | null;
  division: string | null;
  district: string | null;
  upazila: string | null;
  address: string | null;
  is_default: boolean;
};

type LookupComplaint = {
  id: string;
  ticket_no: string;
  user_id: string | null;
  order_id: string | null;
  problem_type: string | null;
  status: string;
  description: string | null;
  created_at: string;
};

type LookupResult = {
  query: string;
  customers: LookupCustomer[];
  orders: LookupOrder[];
  items: LookupItem[];
  subOrders: LookupSubOrder[];
  addresses: LookupAddress[];
  complaints: LookupComplaint[];
};

const ORDER_STATUS_BN: Record<string, { label: string; cls: string }> = {
  pending: { label: "পেন্ডিং", cls: "bg-amber-500/15 text-amber-700" },
  confirmed: { label: "নিশ্চিত", cls: "bg-sky-500/15 text-sky-700" },
  processing: { label: "প্রস্তুত হচ্ছে", cls: "bg-indigo-500/15 text-indigo-700" },
  packing: { label: "প্যাকিং হচ্ছে", cls: "bg-indigo-500/15 text-indigo-700" },
  shipped: { label: "পাঠানো হয়েছে", cls: "bg-purple-500/15 text-purple-700" },
  out_for_delivery: { label: "ডেলিভারির পথে", cls: "bg-blue-500/15 text-[#c2410c]" },
  delivered: { label: "ডেলিভারি সম্পন্ন", cls: "bg-[#fceee6] text-[#9a3412]" },
  cancelled: { label: "বাতিল", cls: "bg-red-500/15 text-red-700" },
};

const PAY_STATUS_BN: Record<string, { label: string; cls: string }> = {
  pending: { label: "বাকি / যাচাই হয়নি", cls: "bg-amber-500/15 text-amber-700" },
  paid: { label: "পেইড", cls: "bg-[#fceee6] text-[#9a3412]" },
  verified: { label: "ভেরিফায়েড", cls: "bg-[#fceee6] text-[#9a3412]" },
  failed: { label: "ব্যর্থ", cls: "bg-red-500/15 text-red-700" },
  refunded: { label: "রিফান্ডেড", cls: "bg-slate-500/15 text-slate-700" },
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("bn-BD", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OrderLookup({ initialQuery = "" }: { initialQuery?: string }) {
  const toast = useToast();
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setError("কমপক্ষে ২টি অক্ষর বা সংখ্যা লিখুন।");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/foisal/lookup?q=${encodeURIComponent(trimmed)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "সার্চ করা যায়নি");
      setResult(json.data as LookupResult);
    } catch (err) {
      setError((err as Error).message);
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialQuery.trim().length >= 2) {
      void runSearch(initialQuery);
    }
  }, [initialQuery, runSearch]);

  const itemsByOrder = useMemo(() => {
    const map = new Map<string, LookupItem[]>();
    for (const item of result?.items ?? []) {
      const list = map.get(item.order_id) ?? [];
      list.push(item);
      map.set(item.order_id, list);
    }
    return map;
  }, [result]);

  const subsByOrder = useMemo(() => {
    const map = new Map<string, LookupSubOrder[]>();
    for (const sub of result?.subOrders ?? []) {
      const list = map.get(sub.order_id) ?? [];
      list.push(sub);
      map.set(sub.order_id, list);
    }
    return map;
  }, [result]);

  const addressesByUser = useMemo(() => {
    const map = new Map<string, LookupAddress[]>();
    for (const addr of result?.addresses ?? []) {
      const list = map.get(addr.user_id) ?? [];
      list.push(addr);
      map.set(addr.user_id, list);
    }
    return map;
  }, [result]);

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} কপি হয়েছে`);
    } catch {
      /* ignore clipboard denial */
    }
  }

  return (
    <div className="space-y-4">
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="flex items-center gap-2 text-[17px] font-bold text-neu-ink">
              <Search className="h-4.5 w-4.5 text-neu-accent" />
              অর্ডার ও গ্রাহক সার্চ
            </h1>
            <p className="mt-0.5 text-[12px] text-neu-muted">
              ফোন নম্বর, অর্ডার/ট্র্যাকিং আইডি (যেমন BA-…), TrxID, ইমেইল বা নাম দিয়ে গ্রাহক ও অর্ডারের পুরো তথ্য এক জায়গায় দেখুন।
            </p>
          </div>
          <Link
            href={adminHref("chats")}
            className="rounded-full border border-neu-line/70 px-3 py-1.5 text-[11.5px] font-semibold text-neu-ink transition hover:bg-neu-sunken/60"
          >
            লাইভ চ্যাটে ফিরুন
          </Link>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="mt-3.5 flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neu-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="017XXXXXXXX বা অর্ডার আইডি BA-..."
              className="w-full rounded-xl border border-neu-line/80 bg-neu-bg py-2.5 pl-9 pr-3 text-[13px] text-neu-ink outline-none focus:border-neu-accent/60"
              autoFocus
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="btn-primary inline-flex items-center justify-center gap-1.5 !px-5 !py-2.5 !text-[13px]"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            খুঁজুন
          </button>
        </form>

        {error ? (
          <p className="mt-3 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-[12px] text-red-700">
            {error}
          </p>
        ) : null}
      </section>

      {result && !result.customers.length && !result.orders.length ? (
        <section className="card p-8 text-center">
          <p className="text-[13px] font-semibold text-neu-ink">“{result.query}” এর জন্য কোনো গ্রাহক বা অর্ডার পাওয়া যায়নি।</p>
          <p className="mt-1 text-[11.5px] text-neu-muted">সঠিক ফোন নম্বর অথবা অর্ডার আইডি দিয়ে আবার চেষ্টা করুন।</p>
        </section>
      ) : null}

      {result?.customers.length ? (
        <section className="space-y-3">
          <h2 className="flex items-center gap-1.5 text-[13px] font-bold text-neu-ink">
            <UserRound className="h-4 w-4 text-neu-accent" />
            গ্রাহকের তথ্য ({result.customers.length})
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {result.customers.map((c) => {
              const addresses = addressesByUser.get(c.id) ?? [];
              const isPremium = Boolean(c.premium_until && new Date(c.premium_until).getTime() > Date.now());
              return (
                <div key={c.id} className="card space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-[14px] font-bold text-neu-ink">
                        <span className="truncate">{c.full_name ?? "নাম নেই"}</span>
                        {isPremium ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                            <Award className="h-2.5 w-2.5" aria-hidden /> প্রিমিয়াম
                          </span>
                        ) : null}
                        {!c.is_active ? (
                          <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-700">
                            নিষ্ক্রিয়
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-neu-muted">{c.email ?? "ইমেইল নেই"}</p>
                    </div>
                    {c.phone ? (
                      <div className="flex items-center gap-1.5">
                        <a
                          href={`tel:${c.phone}`}
                          className="inline-flex items-center gap-1 rounded-full bg-neu-accent/15 px-2.5 py-1 text-[11px] font-semibold text-neu-accent-strong"
                        >
                          <Phone className="h-3 w-3" /> {c.phone}
                        </a>
                        <button
                          type="button"
                          onClick={() => void copy(c.phone ?? "", "ফোন নম্বর")}
                          className="grid h-7 w-7 place-items-center rounded-full border border-neu-line/70 text-neu-muted hover:text-neu-ink"
                          aria-label="ফোন নম্বর কপি"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-xl bg-neu-sunken/60 p-2.5">
                      <p className="text-[10px] text-neu-muted">মোট অর্ডার</p>
                      <p className="text-[14px] font-bold tabular-nums text-neu-ink">{c.stats.totalOrders}</p>
                    </div>
                    <div className="rounded-xl bg-neu-sunken/60 p-2.5">
                      <p className="text-[10px] text-neu-muted">সম্পন্ন</p>
                      <p className="text-[14px] font-bold tabular-nums text-[#c2410c]">{c.stats.deliveredOrders}</p>
                    </div>
                    <div className="rounded-xl bg-neu-sunken/60 p-2.5">
                      <p className="text-[10px] text-neu-muted">মোট খরচ</p>
                      <p className="text-[13px] font-bold tabular-nums text-neu-ink">{formatTaka(c.stats.totalSpent)}</p>
                    </div>
                    <div className="rounded-xl bg-neu-sunken/60 p-2.5">
                      <p className="flex items-center gap-1 text-[10px] text-neu-muted">
                        <Wallet className="h-2.5 w-2.5" /> ওয়ালেট
                      </p>
                      <p className="text-[13px] font-bold tabular-nums text-neu-accent-strong">
                        {formatTaka(Number(c.wallet_balance ?? 0))}
                      </p>
                    </div>
                  </div>

                  {addresses.length ? (
                    <div className="rounded-xl border border-neu-line/60 bg-neu-bg/50 p-2.5">
                      <p className="mb-1 flex items-center gap-1 text-[10.5px] font-semibold text-neu-muted">
                        <MapPin className="h-3 w-3" /> সেভ করা ঠিকানা
                      </p>
                      <ul className="space-y-1 text-[11.5px] text-neu-ink">
                        {addresses.map((a) => (
                          <li key={a.id}>
                            <span className="font-semibold">{a.label ?? "ঠিকানা"}:</span>{" "}
                            {[a.address, a.upazila, a.district, a.division].filter(Boolean).join(", ")}
                            {a.phone ? <span className="text-neu-muted"> ({a.phone})</span> : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <p className="text-[10.5px] text-neu-faint">
                    অ্যাকাউন্ট তৈরি: {fmtDate(c.created_at)}
                    {c.last_login_at ? ` · শেষ লগইন: ${fmtDate(c.last_login_at)}` : ""}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {result?.complaints.length ? (
        <section className="card space-y-2.5 p-4">
          <h2 className="flex items-center gap-1.5 text-[13px] font-bold text-neu-ink">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            সাম্প্রতিক অভিযোগ ({result.complaints.length})
          </h2>
          <div className="divide-y divide-neu-line/50">
            {result.complaints.map((comp) => (
              <div key={comp.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-[12px]">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-neu-ink">
                    {comp.ticket_no} · {comp.problem_type ?? "অভিযোগ"}
                    <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                      {comp.status}
                    </span>
                  </p>
                  <p className="mt-0.5 text-neu-muted">{comp.description ?? "—"}</p>
                </div>
                <span className="shrink-0 text-[10.5px] text-neu-faint">{fmtDate(comp.created_at)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {result?.orders.length ? (
        <section className="space-y-3">
          <h2 className="flex items-center gap-1.5 text-[13px] font-bold text-neu-ink">
            <Package className="h-4 w-4 text-neu-accent" />
            অর্ডারের বিস্তারিত ({result.orders.length})
          </h2>
          {result.orders.map((order) => {
            const items = itemsByOrder.get(order.id) ?? [];
            const subs = subsByOrder.get(order.id) ?? [];
            const st = ORDER_STATUS_BN[order.status] ?? { label: order.status, cls: "bg-neu-sunken text-neu-ink" };
            const ps = PAY_STATUS_BN[order.payment_status ?? "pending"] ?? {
              label: order.payment_status ?? "—",
              cls: "bg-neu-sunken text-neu-ink",
            };
            const fullAddress = [order.address, order.upazila, order.district, order.division]
              .filter(Boolean)
              .join(", ");
            const om = computeOrderMoney({
              subtotal: order.subtotal,
              delivery_charge: order.delivery_charge,
              discount: order.discount,
              wallet_used: order.wallet_used,
              total: order.total,
              coupon_code: order.coupon_code,
              payment_status: order.payment_status,
              payment_method: order.payment_method,
            });

            return (
              <article key={order.id} className="card space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-neu-line/50 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[14px] font-bold text-neu-ink">{order.order_no}</span>
                      <button
                        type="button"
                        onClick={() => void copy(order.order_no, "অর্ডার আইডি")}
                        className="grid h-6 w-6 place-items-center rounded-md border border-neu-line/70 text-neu-muted hover:text-neu-ink"
                        aria-label="অর্ডার আইডি কপি"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${st.cls}`}>{st.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${ps.cls}`}>{ps.label}</span>
                    </div>
                    <p className="mt-1 text-[11.5px] text-neu-muted">
                      {fmtDate(order.created_at)}
                      {order.delivered_at ? ` · ডেলিভারি: ${fmtDate(order.delivered_at)}` : ""}
                      {order.eta_days ? ` · সম্ভাব্য সময়: ${order.eta_days}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-neu-faint">
                      {om.isPaid ? "পরিশোধিত" : "পরিশোধযোগ্য (নেট)"}
                    </p>
                    <p className="text-[16px] font-bold tabular-nums text-neu-ink">{formatTaka(om.netPayable)}</p>
                    {om.hasAnyReduction ? (
                      <p className="text-[10.5px] tabular-nums text-neu-muted">
                        ছাড়ের আগে মোট {formatTaka(om.grossBeforeDiscount)}
                      </p>
                    ) : null}
                    <Link
                      href={adminHref("orders")}
                      className="text-[11px] font-semibold text-neu-accent-strong hover:underline"
                    >
                      অর্ডার পেজে যান →
                    </Link>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1.5 rounded-xl bg-neu-sunken/50 p-3 text-[12px]">
                    <p className="flex items-center gap-1 text-[10.5px] font-bold text-neu-muted">
                      <MapPin className="h-3 w-3" /> ডেলিভারি ও গ্রাহক
                    </p>
                    <p className="font-semibold text-neu-ink">
                      {order.customer_name ?? "—"}
                      {order.customer_phone ? (
                        <a href={`tel:${order.customer_phone}`} className="ml-2 font-normal text-neu-accent-strong hover:underline">
                          {order.customer_phone}
                        </a>
                      ) : null}
                    </p>
                    <p className="text-neu-muted">{fullAddress || "ঠিকানা নেই"}</p>
                    {order.delivery_note ? (
                      <p className="text-[11.5px] text-amber-700">নোট: {order.delivery_note}</p>
                    ) : null}
                    {order.cancel_reason ? (
                      <p className="text-[11.5px] text-red-700">বাতিলের কারণ: {order.cancel_reason}</p>
                    ) : null}
                    {order.admin_note ? (
                      <p className="text-[11.5px] text-sky-700">অ্যাডমিন নোট: {order.admin_note}</p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5 rounded-xl bg-neu-sunken/50 p-3 text-[12px]">
                    <p className="flex items-center gap-1 text-[10.5px] font-bold text-neu-muted">
                      <CreditCard className="h-3 w-3" /> পেমেন্ট ও হিসাব
                    </p>
                    <p className="text-neu-ink">
                      মাধ্যম: <span className="font-semibold">{order.payment_method ?? "—"}</span>
                      {order.payment_ref ? (
                        <span className="ml-2 font-mono text-[11.5px] text-neu-muted">TrxID: {order.payment_ref}</span>
                      ) : null}
                    </p>
                    <p className="text-[11.5px] text-neu-muted">
                      সাবটোটাল {formatTaka(om.subtotal)} + ডেলিভারি {om.delivery === 0 ? "ফ্রি" : formatTaka(om.delivery)}
                      {om.hasDiscount
                        ? ` − ছাড় ${formatTaka(om.couponDiscount)}${om.couponCode ? ` (${om.couponCode})` : ""}`
                        : ""}
                      {om.hasWallet ? ` − ওয়ালেট ${formatTaka(om.walletUsed)}` : ""}
                      {om.hasAnyReduction ? ` = পরিশোধযোগ্য ${formatTaka(om.netPayable)}` : ""}
                    </p>
                    {order.payment_reject_reason ? (
                      <p className="text-[11.5px] text-red-700">
                        পেমেন্ট রিজেক্ট ({order.payment_reject_count ?? 1} বার): {order.payment_reject_reason}
                      </p>
                    ) : null}
                  </div>
                </div>

                {items.length ? (
                  <div className="overflow-x-auto rounded-xl border border-neu-line/60">
                    <table className="w-full text-left text-[12px]">
                      <thead className="bg-neu-sunken/60 text-[10.5px] text-neu-muted">
                        <tr>
                          <th className="px-3 py-2 font-semibold">পণ্য</th>
                          <th className="px-3 py-2 text-right font-semibold">দর</th>
                          <th className="px-3 py-2 text-right font-semibold">পরিমাণ</th>
                          <th className="px-3 py-2 text-right font-semibold">মোট</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neu-line/50">
                        {items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-3 py-2 font-medium text-neu-ink">
                              {item.name_bn}
                              {item.unit ? <span className="ml-1 text-[10.5px] text-neu-muted">({item.unit})</span> : null}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-neu-muted">
                              {formatTaka(Number(item.price))}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-neu-ink">× {item.quantity}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums text-neu-ink">
                              {formatTaka(Number(item.price) * Number(item.quantity))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {subs.length ? (
                  <div className="flex flex-wrap gap-2">
                    {subs.map((sub) => (
                      <span
                        key={sub.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neu-line/60 bg-neu-bg px-2.5 py-1 text-[11px] text-neu-muted"
                      >
                        <Store className="h-3 w-3 text-neu-accent" />
                        <span className="font-mono font-semibold text-neu-ink">{sub.sub_no}</span>
                        <span>{sub.seller_name ?? "সেলার"}</span>
                        {sub.seller_phone ? <span>({sub.seller_phone})</span> : null}
                        <CheckCircle2 className="h-3 w-3 text-neu-accent" />
                        <span>{sub.status}</span>
                      </span>
                    ))}
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>
      ) : null}
    </div>
  );
}
