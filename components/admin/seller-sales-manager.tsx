"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Loader2,
  Package,
  RotateCcw,
  Search,
  Send,
  Truck,
  Wallet,
  XCircle,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { orderStatusLabelBn, sellerStatusLabelBn } from "@/lib/sellers";
import { toBn } from "@/lib/format";
import type { SellerSalesPayoutItem, SellerSalesRow } from "@/lib/seller-sales";
import { useAdminAccess } from "./admin-access-context";

const money = (n: number) => `৳${toBn(Math.round(Number(n || 0)).toLocaleString("en-US"))}`;
const when = (iso: string) =>
  new Date(iso).toLocaleDateString("bn-BD", { day: "numeric", month: "short", year: "numeric" });

const METHOD_LABEL: Record<string, string> = {
  bkash: "bKash",
  nagad: "Nagad",
  bank: "ব্যাংক",
  cash: "ক্যাশ",
};

const PAYOUT_STATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: "পরিশোধিত", cls: "bg-leaf-600/15 text-leaf-700" },
  pending: { label: "প্রক্রিয়াধীন", cls: "bg-amber-500/15 text-amber-700" },
  failed: { label: "ব্যর্থ", cls: "bg-red-500/15 text-red-600" },
};

const STATUS_TONE: Record<string, string> = {
  delivered: "bg-leaf-600/20 text-leaf-700",
  shipped: "bg-sky-500/15 text-sky-700",
  packing: "bg-amber-500/15 text-amber-700",
  received: "bg-amber-500/15 text-amber-700",
  cancelled: "bg-red-500/15 text-red-600",
};

type FilterTab = "all" | "due" | "pending";
type PayoutMethod = "bkash" | "nagad" | "bank" | "cash";

function payoutAccountText(r: Pick<SellerSalesRow, "payout_method" | "payout_number" | "bank_name" | "bank_account">) {
  if (r.payout_method === "bank") {
    const parts = [r.bank_name, r.bank_account, r.payout_number].filter(Boolean);
    return parts.length ? parts.join(" · ") : "ব্যাংক তথ্য নেই";
  }
  const label = r.payout_method ? METHOD_LABEL[r.payout_method] ?? r.payout_method : "পদ্ধতি নেই";
  return r.payout_number ? `${label} · ${r.payout_number}` : label;
}

export function SellerSalesManager({ rows, dbReady }: { rows: SellerSalesRow[]; dbReady: boolean }) {
  const toast = useToast();
  const { can } = useAdminAccess();
  const canPay = can("payouts.write");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [paySellerId, setPaySellerId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      toast.success("কপি হয়েছে", text);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    }).catch(() => undefined);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (tab === "due" && r.payable <= 0 && r.pendingPayout <= 0) return false;
      if (tab === "pending" && r.pending <= 0) return false;
      if (!q) return true;
      return (
        r.name_bn.toLowerCase().includes(q) ||
        r.slug.toLowerCase().includes(q) ||
        (r.phone ?? "").includes(query.trim()) ||
        (r.payout_number ?? "").includes(query.trim())
      );
    });
  }, [rows, query, tab]);

  const totals = useMemo(
    () =>
      filtered.reduce(
        (t, r) => ({
          sold: t.sold + r.sold,
          soldAmount: t.soldAmount + r.soldAmount,
          commissionTotal: t.commissionTotal + r.commissionTotal,
          pending: t.pending + r.pending,
          payable: t.payable + r.payable,
          pendingAmount: t.pendingAmount + r.pendingAmount,
          owed: t.owed + r.owed,
          paidOut: t.paidOut + r.paidOut,
        }),
        {
          sold: 0,
          soldAmount: 0,
          commissionTotal: 0,
          pending: 0,
          payable: 0,
          pendingAmount: 0,
          owed: 0,
          paidOut: 0,
        }
      ),
    [filtered]
  );

  const dueCount = useMemo(() => rows.filter((r) => r.payable > 0 || r.pendingPayout > 0).length, [rows]);
  const pendingOrderCount = useMemo(() => rows.filter((r) => r.pending > 0).length, [rows]);

  function exportCsv() {
    const head = [
      "সেলার",
      "স্টোর",
      "ফোন",
      "পেমেন্ট মাধ্যম",
      "পেমেন্ট নম্বর",
      "কমিশন %",
      "বিক্রয় (ডেলিভারি)",
      "বিক্রয়ের পরিমাণ",
      "কমিশন কাটা",
      "মোট আয়",
      "পরিশোধিত",
      "পাওনা / বাকি",
      "পেন্ডিং অর্ডার",
      "বন্দী অর্থ",
      "লাইভ পণ্য",
      "পেন্ডিং পণ্য",
    ];
    const lines = filtered.map((r) => [
      r.name_bn,
      r.slug,
      r.phone ?? "",
      r.payout_method ?? "",
      r.payout_method === "bank" ? [r.bank_name, r.bank_account, r.payout_number].filter(Boolean).join(" / ") : r.payout_number ?? "",
      String(r.commission_percent),
      String(r.sold),
      String(Math.round(r.soldAmount)),
      String(Math.round(r.commissionTotal)),
      String(Math.round(r.owed)),
      String(Math.round(r.paidOut)),
      String(Math.round(r.payable)),
      String(r.pending),
      String(Math.round(r.pendingAmount)),
      String(r.liveProducts),
      String(r.pendingProducts),
    ]);
    const csv = [head, ...lines]
      .map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `seller-sales-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success("CSV ডাউনলোড হয়েছে", `${filtered.length} জন সেলার`);
  }

  if (!dbReady) {
    return (
      <div className="card p-6 text-[12.5px] text-neu-muted">
        ডেটাবেস সংযোগ নেই — সেলার বিক্রয়ের তথ্য দেখানো যাচ্ছে না।
      </div>
    );
  }

  const activeSeller = openId ? rows.find((r) => r.id === openId) ?? null : null;
  const payingSeller = paySellerId ? rows.find((r) => r.id === paySellerId) ?? null : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-extrabold tracking-tight text-neu-ink">সেলার বিক্রয় ও পেমেন্ট</h1>
          <p className="mt-0.5 text-[12px] text-neu-muted">
            কোন সেলার কত বিক্রি করেছে, কত টাকা বাকি/পাওনা, ইতিমধ্যে কত পরিশোধিত এবং সরাসরি পেমেন্ট রেকর্ড করুন।
          </p>
        </div>
        <button onClick={exportCsv} className="btn-ghost btn-sm" disabled={!filtered.length}>
          <Download className="h-3.5 w-3.5" /> CSV
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={Package} label="মোট বিক্রয়" value={`${toBn(totals.sold)} অর্ডার`} sub={money(totals.soldAmount)} />
        <Stat
          icon={Clock}
          label="পেন্ডিং অর্ডার"
          value={`${toBn(totals.pending)} অর্ডার`}
          sub={money(totals.pendingAmount)}
          subLabel="বন্দী অর্থ"
        />
        <Stat
          icon={Wallet}
          label="সেলারদের পাওনা"
          value={money(totals.payable)}
          sub={`মোট আয় ${money(totals.owed)}`}
        />
        <Stat
          icon={Truck}
          label="পরিশোধিত"
          value={money(totals.paidOut)}
          sub={`কমিশন ${money(totals.commissionTotal)}`}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neu-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="input pl-10"
            placeholder="সেলারের নাম, স্টোর বা পেমেন্ট নম্বর দিয়ে খুঁজুন…"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab("all")}
            className={`chip ${tab === "all" ? "chip-active" : ""}`}
          >
            সবাই ({toBn(rows.length)})
          </button>
          <button
            type="button"
            onClick={() => setTab("due")}
            className={`chip ${tab === "due" ? "chip-active" : ""}`}
          >
            পাওনা বাকি ({toBn(dueCount)})
          </button>
          <button
            type="button"
            onClick={() => setTab("pending")}
            className={`chip ${tab === "pending" ? "chip-active" : ""}`}
          >
            পেন্ডিং অর্ডার ({toBn(pendingOrderCount)})
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card p-8 text-center text-[12.5px] text-neu-muted">কোনো সেলার পাওয়া যায়নি</div>
      ) : (
        <>
          {/* Mobile card list — everything visible without horizontal scrolling */}
          <div className="space-y-3 md:hidden">
            {filtered.map((r) => {
              const copyTarget = r.payout_method === "bank" ? r.bank_account || r.payout_number : r.payout_number;
              return (
                <div key={r.id} className="card space-y-3 p-4">
                  <div className="flex items-start gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-neu-raised text-[14px] font-bold text-neu-ink neu-shadow-raised-xs">
                      {r.name_bn.slice(0, 1)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[14px] font-bold text-neu-ink">{r.name_bn}</p>
                        <span className="rounded-full bg-neu-sunken px-2 py-0.5 text-[9.5px] font-semibold text-neu-muted">
                          কমিশন {toBn(r.commission_percent)}%
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-neu-muted">
                        {r.slug} · {r.phone}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-neu-ink">
                        <span className="truncate font-medium">{payoutAccountText(r)}</span>
                        {copyTarget ? (
                          <button
                            type="button"
                            onClick={() => copyText(copyTarget, `m-${r.id}`)}
                            className="shrink-0 rounded p-1 text-neu-muted hover:bg-neu-sunken hover:text-neu-ink"
                            aria-label="নম্বর কপি করুন"
                          >
                            {copiedKey === `m-${r.id}` ? (
                              <Check className="h-3 w-3 text-leaf-700" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="neu-inset-sm rounded-xl p-2.5">
                      <p className="text-[10px] text-neu-muted">বিক্রয় ({toBn(r.sold)})</p>
                      <p className="text-[13.5px] font-bold text-neu-ink">{money(r.soldAmount)}</p>
                    </div>
                    <div className="neu-inset-sm rounded-xl p-2.5">
                      <p className="text-[10px] text-neu-muted">পেন্ডিং ({toBn(r.pending)})</p>
                      <p className="text-[13.5px] font-bold text-amber-600">{money(r.pendingAmount)}</p>
                    </div>
                    <div className="neu-inset-sm rounded-xl p-2.5">
                      <p className="text-[10px] text-neu-muted">এখন পাওনা / বাকি</p>
                      <p className={`text-[14px] font-extrabold ${r.payable > 0 ? "text-leaf-700" : "text-neu-ink"}`}>
                        {money(r.payable)}
                      </p>
                    </div>
                    <div className="neu-inset-sm rounded-xl p-2.5">
                      <p className="text-[10px] text-neu-muted">পরিশোধিত</p>
                      <p className="text-[13.5px] font-bold text-neu-ink">{money(r.paidOut)}</p>
                    </div>
                  </div>

                  {r.pendingPayout > 0 ? (
                    <p className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-700">
                      প্রক্রিয়াধীন পেমেন্ট: {money(r.pendingPayout)}
                    </p>
                  ) : null}

                  <div className="flex gap-2">
                    {canPay ? (
                      <button
                        type="button"
                        onClick={() => setPaySellerId(r.id)}
                        className="btn-primary btn-sm flex-1"
                      >
                        <Banknote className="h-3.5 w-3.5" /> পেমেন্ট করুন
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setOpenId(r.id)}
                      className="btn-ghost btn-sm flex-1"
                    >
                      বিস্তারিত ও ইতিহাস <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="card hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-neu-line bg-neu-sunken/50 text-[10.5px] uppercase tracking-wider text-neu-muted">
                    <th className="px-4 py-3 font-semibold">সেলার ও পেমেন্ট তথ্য</th>
                    <th className="px-3 py-3 text-right font-semibold">বিক্রয়</th>
                    <th className="px-3 py-3 text-right font-semibold">পেন্ডিং</th>
                    <th className="px-3 py-3 text-right font-semibold">পাওনা / বাকি</th>
                    <th className="px-3 py-3 text-right font-semibold">পরিশোধিত</th>
                    <th className="px-3 py-3 text-right font-semibold">পণ্য</th>
                    <th className="px-4 py-3 text-right font-semibold">কাজ</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => {
                    const copyTarget = r.payout_method === "bank" ? r.bank_account || r.payout_number : r.payout_number;
                    return (
                      <tr key={r.id} className="border-b border-neu-line/60 last:border-0 hover:bg-neu-sunken/20">
                        <td className="px-4 py-3.5">
                          <div className="flex items-start gap-3">
                            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-neu-raised text-[13px] font-bold text-neu-ink neu-shadow-raised-xs">
                              {r.name_bn.slice(0, 1)}
                            </div>
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => setOpenId(r.id)}
                                className="truncate text-left text-[12.5px] font-bold text-neu-ink hover:text-neu-accent"
                              >
                                {r.name_bn}
                              </button>
                              <p className="truncate text-[10.5px] text-neu-muted">
                                {r.slug} · {r.phone} · কমিশন {toBn(r.commission_percent)}%
                              </p>
                              <p className="mt-0.5 flex items-center gap-1 text-[10.5px] font-medium text-neu-ink/80">
                                <span className="truncate">{payoutAccountText(r)}</span>
                                {copyTarget ? (
                                  <button
                                    type="button"
                                    onClick={() => copyText(copyTarget, `d-${r.id}`)}
                                    className="rounded p-0.5 text-neu-muted hover:text-neu-ink"
                                    aria-label="নম্বর কপি করুন"
                                  >
                                    {copiedKey === `d-${r.id}` ? (
                                      <Check className="h-3 w-3 text-leaf-700" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                ) : null}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <p className="font-semibold text-neu-ink">{toBn(r.sold)}</p>
                          <p className="text-[10.5px] text-neu-muted">{money(r.soldAmount)}</p>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <p className="font-semibold text-amber-600">{toBn(r.pending)}</p>
                          <p className="text-[10.5px] text-neu-muted">{money(r.pendingAmount)}</p>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <p className={`font-bold ${r.payable > 0 ? "text-leaf-700" : "text-neu-ink"}`}>
                            {money(r.payable)}
                          </p>
                          <p className="text-[10.5px] text-neu-muted">আয় {money(r.owed)}</p>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <p className="font-semibold text-neu-ink">{money(r.paidOut)}</p>
                          {r.pendingPayout > 0 ? (
                            <p className="text-[10px] font-medium text-amber-600">
                              +{money(r.pendingPayout)} প্রক্রিয়াধীন
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <p className="font-semibold text-neu-ink">{toBn(r.liveProducts)}</p>
                          {r.pendingProducts > 0 ? (
                            <p className="text-[10px] text-amber-600">{toBn(r.pendingProducts)} পেন্ডিং</p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canPay ? (
                              <button
                                type="button"
                                onClick={() => setPaySellerId(r.id)}
                                className="btn-primary btn-sm whitespace-nowrap"
                              >
                                <Banknote className="h-3.5 w-3.5" /> পেমেন্ট করুন
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setOpenId(r.id)}
                              className="btn-ghost btn-sm whitespace-nowrap"
                            >
                              বিস্তারিত
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeSeller ? (
        <SellerDetail
          row={activeSeller}
          canPay={canPay}
          onPay={() => setPaySellerId(activeSeller.id)}
          onCopy={(text, key) => copyText(text, key)}
          copiedKey={copiedKey}
          onClose={() => setOpenId(null)}
        />
      ) : null}

      {payingSeller ? (
        <PayoutModal
          row={payingSeller}
          onClose={() => setPaySellerId(null)}
        />
      ) : null}
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  sub,
  subLabel,
}: {
  icon: typeof Package;
  label: string;
  value: string;
  sub?: string;
  subLabel?: string;
}) {
  return (
    <div className="card flex items-start gap-3 p-4">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-neu-raised neu-shadow-raised-xs">
        <Icon className="h-4 w-4 text-neu-accent" />
      </div>
      <div className="min-w-0">
        <p className="text-[10.5px] font-medium uppercase tracking-wider text-neu-muted">{label}</p>
        <p className="mt-0.5 truncate text-[16px] font-extrabold text-neu-ink">{value}</p>
        {sub ? (
          <p className="truncate text-[10.5px] text-neu-muted">
            {subLabel ? `${subLabel}: ` : ""}
            {sub}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function PayoutModal({ row, onClose }: { row: SellerSalesRow; onClose: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const defaultMethod: PayoutMethod =
    row.payout_method === "nagad" || row.payout_method === "bank" || row.payout_method === "cash"
      ? row.payout_method
      : "bkash";

  const [amount, setAmount] = useState(row.payable > 0 ? String(Math.round(row.payable)) : "");
  const [method, setMethod] = useState<PayoutMethod>(defaultMethod);
  const [status, setStatus] = useState<"paid" | "pending">("paid");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      toast.error("সঠিক টাকার পরিমাণ লিখুন");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/foisal/seller-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seller_id: row.id,
          amount: numeric,
          method,
          status,
          reference: reference.trim(),
          note: note.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!res.ok || !json?.ok) {
        toast.error("পেমেন্ট সেভ হয়নি", json?.message);
        return;
      }
      toast.success(
        status === "paid" ? "পেমেন্ট সম্পন্ন হিসেবে সেভ হয়েছে" : "পেমেন্ট প্রক্রিয়াধীন হিসেবে সেভ হয়েছে",
        `${row.name_bn} · ${money(numeric)}`
      );
      onClose();
      router.refresh();
    } catch {
      toast.error("নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[105] flex items-start justify-center overflow-y-auto bg-ink-950/75 p-3 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="card my-6 w-full max-w-md space-y-4 p-5"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-extrabold text-neu-ink">সেলারকে পেমেন্ট রেকর্ড</h2>
            <p className="mt-0.5 text-[11.5px] text-neu-muted">
              {row.name_bn} · {payoutAccountText(row)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="neu-icon-btn" aria-label="বন্ধ">
            <XCircle className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="neu-inset-sm rounded-xl p-2">
            <p className="text-[10px] text-neu-muted">মোট আয়</p>
            <p className="text-[13px] font-bold text-neu-ink">{money(row.owed)}</p>
          </div>
          <div className="neu-inset-sm rounded-xl p-2">
            <p className="text-[10px] text-neu-muted">পরিশোধিত</p>
            <p className="text-[13px] font-bold text-neu-ink">{money(row.paidOut)}</p>
          </div>
          <div className="neu-inset-sm rounded-xl p-2">
            <p className="text-[10px] text-neu-muted">বাকি / পাওনা</p>
            <p className="text-[13px] font-extrabold text-leaf-700">{money(row.payable)}</p>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className="label mb-1" htmlFor="payout-amount">পরিমাণ (৳) *</label>
            {row.payable > 0 ? (
              <button
                type="button"
                onClick={() => setAmount(String(Math.round(row.payable)))}
                className="text-[10.5px] font-semibold text-neu-accent hover:underline"
              >
                পুরো বাকি বসান ({money(row.payable)})
              </button>
            ) : null}
          </div>
          <input
            id="payout-amount"
            type="number"
            min="1"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="input"
            placeholder="যেমন: 1500"
          />
          {Number(amount) > row.payable && row.payable >= 0 ? (
            <p className="mt-1 text-[10.5px] text-amber-700">
              পাওনা {money(row.payable)}-এর চেয়ে বেশি লিখলে এটি অগ্রিম পেমেন্ট হিসেবে রেকর্ড হবে।
            </p>
          ) : null}
        </div>

        <div>
          <span className="label">পেমেন্ট মাধ্যম *</span>
          <div className="flex flex-wrap gap-1.5">
            {(["bkash", "nagad", "bank", "cash"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`chip ${method === m ? "chip-active" : ""}`}
              >
                {METHOD_LABEL[m]}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="label">স্টেটাস</span>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setStatus("paid")}
              className={`chip ${status === "paid" ? "chip-active" : ""}`}
            >
              পরিশোধিত (টাকা পাঠানো হয়েছে)
            </button>
            <button
              type="button"
              onClick={() => setStatus("pending")}
              className={`chip ${status === "pending" ? "chip-active" : ""}`}
            >
              প্রক্রিয়াধীন
            </button>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="payout-ref">TrxID / রেফারেন্স নম্বর</label>
          <input
            id="payout-ref"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            className="input font-mono text-xs"
            placeholder={method === "cash" ? "ক্যাশ রসিদ নম্বর (ঐচ্ছিক)" : "যেমন: BL58XYZ92Q"}
          />
        </div>

        <div>
          <label className="label" htmlFor="payout-note">নোট (ঐচ্ছিক)</label>
          <textarea
            id="payout-note"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="input"
            placeholder="কোন সপ্তাহের পেমেন্ট বা বাড়তি মন্তব্য"
          />
        </div>

        <p className="rounded-lg bg-neu-sunken/70 px-3 py-2 text-[10.5px] leading-relaxed text-neu-muted">
          এখানে সেভ করলে সেলারের ড্যাশবোর্ড ও নোটিফিকেশনে সাথে সাথে আপডেট পৌঁছে যাবে। টাকা প্রথমে bKash/Nagad/ব্যাংকে পাঠিয়ে তারপর TrxID সহ সেভ করুন।
        </p>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost btn-sm" disabled={busy}>
            বাতিল
          </button>
          <button type="submit" disabled={busy} className="btn-primary btn-sm">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            পেমেন্ট সেভ করুন
          </button>
        </div>
      </form>
    </div>
  );
}

function SellerDetail({
  row,
  canPay,
  onPay,
  onCopy,
  copiedKey,
  onClose,
}: {
  row: SellerSalesRow;
  canPay: boolean;
  onPay: () => void;
  onCopy: (text: string, key: string) => void;
  copiedKey: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const { canDelete, openRequestModal } = useAdminAccess();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const hasPayments = row.sold + row.pending > 0 || row.paidOut > 0 || row.payouts.length > 0;
  const copyTarget = row.payout_method === "bank" ? row.bank_account || row.payout_number : row.payout_number;

  async function updatePayoutStatus(item: SellerSalesPayoutItem, nextStatus: "paid" | "failed") {
    setUpdatingId(item.id);
    try {
      const res = await fetch("/api/foisal/seller-payments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, status: nextStatus }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!res.ok || !json?.ok) {
        toast.error("আপডেট হয়নি", json?.message);
        return;
      }
      toast.success(nextStatus === "paid" ? "পরিশোধিত হিসেবে আপডেট হয়েছে" : "ব্যর্থ হিসেবে চিহ্নিত হয়েছে");
      router.refresh();
    } catch {
      toast.error("নেটওয়ার্ক সমস্যা");
    } finally {
      setUpdatingId(null);
    }
  }

  async function resetPayments() {
    setBusy(true);
    try {
      const res = await fetch("/api/foisal/seller-payments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seller_id: row.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        data?: { removed?: Record<string, number> };
      } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.message ?? "রিসেট করা যায়নি");
        return;
      }
      const removed = json.data?.removed ?? {};
      toast.success(
        `রিসেট হয়েছে — সাব-অর্ডার ${toBn(removed.sub_orders ?? 0)}টি, আইটেম ${toBn(
          removed.order_items ?? 0
        )}টি, পেআউট ${toBn(removed.seller_payouts ?? 0)}টি মুছে ফেলা হয়েছে। পণ্য অক্ষত আছে।`
      );
      setConfirming(false);
      onClose();
      router.refresh();
    } catch {
      toast.error("নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-ink-950/80 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="card max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-extrabold text-neu-ink">{row.name_bn}</h2>
            <p className="mt-0.5 text-[11.5px] text-neu-muted">
              {row.slug} · {row.phone} · কমিশন {toBn(row.commission_percent)}%
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {hasPayments ? (
              canDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="btn btn-sm min-h-[34px] border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-600 transition hover:bg-red-100"
                  title="এই সেলারের পেমেন্ট/অর্ডার রেকর্ড মুছে ফেলুন — পণ্য থাকবে"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> রিসেট
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    openRequestModal({
                      requestType: "delete",
                      entity: "sellers",
                      entityId: row.id,
                      entityLabel: `${row.name_bn} — পেমেন্ট রিসেট`,
                    })
                  }
                  className="btn btn-sm min-h-[34px] border border-amber-200 bg-amber-50 px-2.5 text-[11px] font-semibold text-amber-700 transition hover:bg-amber-100"
                >
                  <Send className="h-3.5 w-3.5" /> রিসেট অনুরোধ
                </button>
              )
            ) : null}
            <button type="button" onClick={onClose} className="neu-icon-btn" aria-label="বন্ধ">
              <XCircle className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Payout Account & Quick Pay Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neu-accent/25 bg-neu-accent-soft/40 p-3.5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neu-muted">
              পেমেন্ট পাঠানোর অ্যাকাউন্ট
            </p>
            <div className="mt-0.5 flex items-center gap-2">
              <p className="truncate text-[13.5px] font-bold text-neu-ink">{payoutAccountText(row)}</p>
              {copyTarget ? (
                <button
                  type="button"
                  onClick={() => onCopy(copyTarget, `modal-${row.id}`)}
                  className="rounded-lg border border-neu-line bg-white px-2 py-0.5 text-[10.5px] font-semibold text-neu-ink hover:bg-neu-sunken"
                >
                  {copiedKey === `modal-${row.id}` ? "কপি হয়েছে" : "কপি"}
                </button>
              ) : null}
            </div>
          </div>
          {canPay ? (
            <button type="button" onClick={onPay} className="btn-primary btn-sm shrink-0">
              <Banknote className="h-3.5 w-3.5" /> পেমেন্ট রেকর্ড করুন
            </button>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <div className="neu-inset-sm rounded-xl p-3">
            <p className="text-[10px] uppercase tracking-wider text-neu-muted">মোট বিক্রয় ({toBn(row.sold)})</p>
            <p className="mt-0.5 text-[15px] font-bold text-neu-ink">{money(row.soldAmount)}</p>
          </div>
          <div className="neu-inset-sm rounded-xl p-3">
            <p className="text-[10px] uppercase tracking-wider text-neu-muted">কমিশন কাটা</p>
            <p className="mt-0.5 text-[15px] font-bold text-amber-700">{money(row.commissionTotal)}</p>
          </div>
          <div className="neu-inset-sm rounded-xl p-3">
            <p className="text-[10px] uppercase tracking-wider text-neu-muted">সেলারের মোট আয়</p>
            <p className="mt-0.5 text-[15px] font-bold text-neu-ink">{money(row.owed)}</p>
          </div>
          <div className="neu-inset-sm rounded-xl p-3">
            <p className="text-[10px] uppercase tracking-wider text-neu-muted">ইতিমধ্যে পরিশোধিত</p>
            <p className="mt-0.5 text-[15px] font-bold text-neu-ink">{money(row.paidOut)}</p>
          </div>
          <div className="neu-inset-sm rounded-xl p-3">
            <p className="text-[10px] uppercase tracking-wider text-neu-muted">এখন পাওনা / বাকি</p>
            <p className={`mt-0.5 text-[15px] font-extrabold ${row.payable > 0 ? "text-leaf-700" : "text-neu-ink"}`}>
              {money(row.payable)}
            </p>
          </div>
          <div className="neu-inset-sm rounded-xl p-3">
            <p className="text-[10px] uppercase tracking-wider text-neu-muted">পেন্ডিং ({toBn(row.pending)})</p>
            <p className="mt-0.5 text-[15px] font-bold text-amber-600">{money(row.pendingAmount)}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <span className={`chip ${row.status === "approved" ? "chip-active" : ""}`}>
            {sellerStatusLabelBn[row.status] ?? row.status}
          </span>
          <span className="chip">লাইভ পণ্য {toBn(row.liveProducts)}</span>
          {row.pendingProducts > 0 ? (
            <span className="chip text-amber-600">পেন্ডিং পণ্য {toBn(row.pendingProducts)}</span>
          ) : null}
        </div>

        {/* Full Payout History */}
        <h3 className="mt-5 text-[12.5px] font-bold text-neu-ink">
          পেমেন্ট ইতিহাস ({toBn(row.payouts.length)})
        </h3>
        {row.payouts.length === 0 ? (
          <p className="mt-1 rounded-xl border border-dashed border-neu-line p-3 text-[11.5px] text-neu-muted">
            এখনো কোনো পেমেন্ট রেকর্ড নেই। উপরের &ldquo;পেমেন্ট রেকর্ড করুন&rdquo; বাটন থেকে প্রথম পেমেন্ট যোগ করুন।
          </p>
        ) : (
          <ul className="mt-1.5 divide-y divide-neu-line/70">
            {row.payouts.map((p) => {
              const badge = PAYOUT_STATUS[p.status] ?? { label: p.status, cls: "bg-neu-sunken text-neu-muted" };
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[11.5px]">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-neu-ink">{money(p.amount)}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {p.method ? (
                        <span className="text-[10.5px] text-neu-muted">
                          {METHOD_LABEL[p.method] ?? p.method}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-neu-muted">
                      {when(p.paid_at || p.created_at)}
                      {p.reference ? ` · TrxID: ${p.reference}` : ""}
                      {p.note ? ` · ${p.note}` : ""}
                    </p>
                  </div>
                  {canPay && p.status === "pending" ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={updatingId === p.id}
                        onClick={() => updatePayoutStatus(p, "paid")}
                        className="rounded-lg bg-leaf-600/15 px-2 py-1 text-[10.5px] font-semibold text-leaf-700 hover:bg-leaf-600/25 disabled:opacity-50"
                      >
                        পরিশোধিত
                      </button>
                      <button
                        type="button"
                        disabled={updatingId === p.id}
                        onClick={() => updatePayoutStatus(p, "failed")}
                        className="rounded-lg bg-red-500/10 px-2 py-1 text-[10.5px] font-semibold text-red-600 hover:bg-red-500/20 disabled:opacity-50"
                      >
                        ব্যর্থ
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        <h3 className="mt-5 text-[12.5px] font-bold text-neu-ink">সাম্প্রতিক অর্ডার</h3>
        {row.sub_orders.length === 0 ? (
          <p className="mt-1 text-[11.5px] text-neu-muted">কোনো অর্ডার নেই</p>
        ) : (
          <ul className="mt-1.5 divide-y divide-neu-line/70">
            {row.sub_orders.map((o) => (
              <li key={o.sub_no} className="flex items-center justify-between gap-2 py-2 text-[11.5px]">
                <div className="min-w-0">
                  <p className="truncate font-mono text-neu-muted">{o.sub_no}</p>
                  <p className="text-[10.5px] text-neu-muted">
                    {when(o.created_at)} · কমিশন {money(o.commission)}
                  </p>
                </div>
                <span className={`badge ${STATUS_TONE[o.status] ?? ""}`}>
                  {orderStatusLabelBn[o.status] ?? o.status}
                </span>
                <span className="w-20 shrink-0 text-right font-semibold text-neu-ink">
                  {money(o.seller_earning)}
                </span>
              </li>
            ))}
          </ul>
        )}

        {confirming ? (
          <ResetConfirm
            row={row}
            busy={busy}
            onCancel={() => setConfirming(false)}
            onConfirm={resetPayments}
          />
        ) : null}

        <h3 className="mt-5 text-[12.5px] font-bold text-neu-ink">পণ্যসমূহ</h3>
        {row.products.length === 0 ? (
          <p className="mt-1 text-[11.5px] text-neu-muted">কোনো পণ্য নেই</p>
        ) : (
          <ul className="mt-1.5 divide-y divide-neu-line/70">
            {row.products.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-[11.5px]">
                <div className="min-w-0">
                  <p className="truncate text-neu-ink">{p.name_bn}</p>
                  <p className="text-[10.5px] text-neu-muted">স্টক {toBn(p.stock)}</p>
                </div>
                <span
                  className={`badge ${
                    p.approval_status === "approved" && p.is_active
                      ? "bg-leaf-600/15 text-leaf-700"
                      : p.approval_status === "pending"
                        ? "bg-amber-500/15 text-amber-600"
                        : "bg-neu-sunken text-neu-muted"
                  }`}
                >
                  {p.approval_status === "approved" && p.is_active
                    ? "লাইভ"
                    : p.approval_status === "pending"
                      ? "অনুমোদন বাকি"
                      : "বন্ধ"}
                </span>
                <span className="w-20 shrink-0 text-right font-semibold text-neu-ink">{money(p.price)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ResetConfirm({
  row,
  busy,
  onCancel,
  onConfirm,
}: {
  row: SellerSalesRow;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-ink-950/70 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="reset-title"
    >
      <div className="card w-full max-w-md p-5">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-red-500/10 text-red-600">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 id="reset-title" className="text-[15px] font-extrabold text-neu-ink">
              {row.name_bn} — পেমেন্ট রিসেট?
            </h3>
            <p className="mt-1 text-[11.5px] leading-relaxed text-neu-muted">
              এটি ফিরিয়ে আনা যাবে না। শুধু চালিয়ে যান যদি এই সেলারের বিক্রয়/পেমেন্ট রেকর্ড নতুন করে শুরু করতে চান।
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-red-200/70 bg-red-50/60 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-red-600">মুছে যাবে</p>
            <ul className="mt-1.5 space-y-1 text-[11.5px] text-neu-ink">
              <li>· {toBn(row.sold + row.pending)}টি সাব-অর্ডার ও তার আইটেম</li>
              <li>· {money(row.payable)} প্রদেয় ও কমিশন রেকর্ড</li>
              <li>· {money(row.paidOut)} পরিশোধিত পেআউট</li>
            </ul>
          </div>
          <div className="rounded-xl border border-leaf-600/20 bg-leaf-600/5 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-leaf-700">থেকে যাবে</p>
            <ul className="mt-1.5 space-y-1 text-[11.5px] text-neu-ink">
              <li>· {toBn(row.liveProducts)}টি লাইভ পণ্য</li>
              <li>· সেলারের প্রোফাইল, খামার ও রিভিউ</li>
              <li>· স্টক ও পণ্যের দাম</li>
            </ul>
          </div>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn btn-ghost btn-sm min-h-[40px]" disabled={busy}>
            বাতিল
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="btn btn-danger btn-sm min-h-[40px] min-w-[130px]"
          >
            {busy ? "মুছে ফেলা হচ্ছে…" : "হ্যাঁ, রিসেট করুন"}
          </button>
        </div>
      </div>
    </div>
  );
}
