"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarClock,
  Download,
  Leaf,
  MapPin,
  Phone,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { formatDateTimeBn, money, toBn } from "@/lib/format";
import {
  PREORDER_STATUSES,
  bdTodayIso,
  addDaysIso,
  formatDateWithDay,
  slotLabel,
} from "@/lib/preorder-helpers";
import type { PreOrder, PreOrderStatus } from "@/lib/types";
import { useAdminAccess } from "./admin-access-context";

const statusMeta = (key: string) =>
  PREORDER_STATUSES.find((s) => s.key === key) ?? PREORDER_STATUSES[0];

const PAYMENT_STATUS_META: Record<string, { label: string; tone: string }> = {
  pending: { label: "অপেক্ষমান", tone: "bg-amber-100 text-amber-800" },
  paid: { label: "পরিশোধিত", tone: "bg-[#fceee6] text-[#9a3412]" },
  failed: { label: "ব্যর্থ/বাতিল", tone: "bg-red-100 text-red-700" },
  refunded: { label: "রিফান্ড", tone: "bg-stone-200 text-stone-700" },
};

const FALLBACK_METHOD_LABELS: Record<string, string> = {
  bkash: "বিকাশ",
  nagad: "নগদ",
  rocket: "রকেট",
  upay: "উপায়",
  bank: "ব্যাংক",
  cod: "COD",
};

export function PreOrderManager({
  initial,
  dbReady,
  paymentMethodNames = {},
  maxRejectAttempts = 3,
}: {
  initial: PreOrder[];
  dbReady: boolean;
  paymentMethodNames?: Record<string, string>;
  maxRejectAttempts?: number;
}) {
  const methodLabel = (code?: string | null) =>
    (code && (paymentMethodNames[code] || FALLBACK_METHOD_LABELS[code])) || code || "COD";
  const router = useRouter();
  const toast = useToast();
  const { isAdmin, canDelete, can, openRequestModal } = useAdminAccess();
  const canUpdate = can("orders.write");
  const canExport = can("data.export");
  const canDeleteRow = (row: PreOrder) =>
    isAdmin || (canDelete && row.status !== "delivered" && row.payment_status !== "paid");

  const [rows, setRows] = useState<PreOrder[]>(initial);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [selected, setSelected] = useState<PreOrder | null>(null);
  const [editStatus, setEditStatus] = useState<PreOrderStatus>("pending");
  const [editDate, setEditDate] = useState("");
  const [editNote, setEditNote] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PreOrder | null>(null);

  const today = useMemo(() => bdTodayIso(), []);
  const tomorrow = useMemo(() => addDaysIso(today, 1), [today]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: rows.length };
    for (const s of PREORDER_STATUSES) map[s.key] = 0;
    for (const r of rows) map[r.status] = (map[r.status] ?? 0) + 1;
    return map;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (dateFilter === "today" && r.preferred_date !== today) return false;
      if (dateFilter === "tomorrow" && r.preferred_date !== tomorrow) return false;
      if (dateFilter === "week") {
        const end = addDaysIso(today, 7);
        if (r.preferred_date < today || r.preferred_date > end) return false;
      }
      if (!q) return true;
      return (
        r.preorder_no.toLowerCase().includes(q) ||
        r.customer_name.toLowerCase().includes(q) ||
        r.customer_phone.toLowerCase().includes(q) ||
        r.product_name_bn.toLowerCase().includes(q) ||
        r.product_name_en.toLowerCase().includes(q) ||
        (r.payment_ref ?? "").toLowerCase().includes(q) ||
        (r.payment_method ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, query, statusFilter, dateFilter, today, tomorrow]);

  function openDetail(row: PreOrder) {
    setSelected(row);
    setEditStatus(row.status);
    setEditDate(row.preferred_date);
    setEditNote(row.admin_note ?? "");
    setRejectOpen(false);
    setRejectReason("");
  }

  async function patchPayment(
    row: PreOrder,
    payload: Record<string, unknown>,
    successTitle: string
  ) {
    setBusyId(row.id);
    try {
      const res = await fetch("/api/foisal/pre-orders", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: row.id, ...payload }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        toast.error("পেমেন্ট আপডেট ব্যর্থ", json?.message ?? "আবার চেষ্টা করুন");
        return;
      }
      const next = json.data as PreOrder;
      setRows((prev) => prev.map((r) => (r.id === next.id ? next : r)));
      setSelected(next);
      setRejectOpen(false);
      setRejectReason("");
      toast.success(successTitle, `#${next.preorder_no}`);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function saveChanges() {
    if (!selected) return;
    setBusyId(selected.id);
    try {
      const res = await fetch("/api/foisal/pre-orders", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: selected.id,
          status: editStatus,
          preferred_date: editDate,
          admin_note: editNote,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        toast.error("আপডেট ব্যর্থ", json?.message ?? "আবার চেষ্টা করুন");
        return;
      }
      const next = json.data as PreOrder;
      setRows((prev) => prev.map((r) => (r.id === next.id ? next : r)));
      setSelected(next);
      toast.success("প্রি-অর্ডার আপডেট হয়েছে", `#${next.preorder_no}`);
      router.refresh();
    } catch {
      toast.error("নেটওয়ার্ক সমস্যা");
    } finally {
      setBusyId(null);
    }
  }

  async function quickStatus(row: PreOrder, nextStatus: PreOrderStatus) {
    setBusyId(row.id);
    try {
      const res = await fetch("/api/foisal/pre-orders", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: row.id, status: nextStatus }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        toast.error("স্টেটাস বদলায়নি", json?.message);
        return;
      }
      const next = json.data as PreOrder;
      setRows((prev) => prev.map((r) => (r.id === next.id ? next : r)));
      toast.success("স্টেটাস আপডেট হয়েছে", `${next.preorder_no} → ${statusMeta(nextStatus).label}`);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete(row: PreOrder) {
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/foisal/pre-orders?id=${encodeURIComponent(row.id)}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        toast.error("মুছা যায়নি", json?.message);
        return;
      }
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setDeleting(null);
      if (selected?.id === row.id) setSelected(null);
      toast.success("প্রি-অর্ডার মুছে ফেলা হয়েছে", `#${row.preorder_no}`);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  function exportCsv() {
    const header = [
      "PreOrder No",
      "Status",
      "Product",
      "Qty",
      "Unit Price",
      "Total",
      "Preferred Date",
      "Preferred Day",
      "Time Slot",
      "Customer",
      "Phone",
      "Address",
      "Note",
      "Payment Method",
      "Payment Status",
      "TrxID",
      "Admin Note",
      "Created At",
    ];
    const escape = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const body = filtered.map((r) =>
      [
        r.preorder_no,
        r.status,
        r.product_name_bn,
        r.quantity,
        r.unit_price,
        r.total,
        r.preferred_date,
        r.preferred_day,
        r.preferred_slot,
        r.customer_name,
        r.customer_phone,
        r.address,
        r.note,
        r.payment_method,
        r.payment_status,
        r.payment_ref,
        r.admin_note,
        r.created_at,
      ]
        .map(escape)
        .join(",")
    );
    const csv = [header.join(","), ...body].join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pre-orders-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-bold">
            <CalendarClock className="h-5 w-5 text-[#c2410c]" aria-hidden />
            প্রি-অর্ডার
          </h1>
          <p className="mt-1 text-[12.5px] text-neu-muted">
            গ্রাহকদের নির্দিষ্ট তারিখ ও দিন অনুযায়ী প্রি-অর্ডার অনুরোধ পরিচালনা করুন।
          </p>
        </div>

        {canExport && filtered.length > 0 ? (
          <button type="button" onClick={exportCsv} className="btn-ghost btn-sm">
            <Download className="h-3.5 w-3.5" aria-hidden />
            CSV ডাউনলোড
          </button>
        ) : null}
      </div>

      {!dbReady ? (
        <div className="card border-dashed p-6 text-center text-[13px] text-neu-muted">
          ডেটাবেস সংযোগ পাওয়া যায়নি।
        </div>
      ) : null}

      {/* Stat summary */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <button
          type="button"
          onClick={() => setStatusFilter("")}
          className={`card p-3 text-left transition ${!statusFilter ? "border-[#c2410c] ring-1 ring-[#c2410c]/30" : ""}`}
        >
          <p className="text-[10.5px] font-medium text-neu-muted">মোট</p>
          <p className="mt-0.5 text-[20px] font-bold">{toBn(counts.all)}</p>
        </button>
        {PREORDER_STATUSES.slice(0, 5).map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setStatusFilter((prev) => (prev === s.key ? "" : s.key))}
            className={`card p-3 text-left transition ${statusFilter === s.key ? "border-[#c2410c] ring-1 ring-[#c2410c]/30" : ""}`}
          >
            <p className="truncate text-[10.5px] font-medium text-neu-muted">{s.label}</p>
            <p className="mt-0.5 text-[20px] font-bold">{toBn(counts[s.key] ?? 0)}</p>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neu-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="প্রি-অর্ডার নং, নাম, ফোন বা পণ্য…"
            className="input !rounded-full !py-2 !pl-10 text-[12.5px]"
          />
        </label>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "", label: "সব তারিখ" },
            { id: "today", label: "আজ" },
            { id: "tomorrow", label: "আগামীকাল" },
            { id: "week", label: "পরবর্তী ৭ দিন" },
          ].map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDateFilter(d.id)}
              className={`chip ${dateFilter === d.id ? "chip-active" : ""}`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-neu-sunken/70 text-[10.5px] uppercase tracking-wider text-neu-muted">
              <tr>
                <th className="px-3 py-2.5 font-semibold">নম্বর</th>
                <th className="px-3 py-2.5 font-semibold">পণ্য</th>
                <th className="px-3 py-2.5 font-semibold">কাস্টমার</th>
                <th className="px-3 py-2.5 font-semibold">পছন্দের তারিখ ও দিন</th>
                <th className="px-3 py-2.5 font-semibold">মোট</th>
                <th className="px-3 py-2.5 font-semibold">পেমেন্ট</th>
                <th className="px-3 py-2.5 font-semibold">স্টেটাস</th>
                <th className="sticky right-0 border-l border-neu-line/60 bg-neu-sunken px-3 py-2.5 text-right font-semibold">
                  অ্যাকশন
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neu-line/70">
              {filtered.map((row) => {
                const st = statusMeta(row.status);
                return (
                  <tr key={row.id} className="hover:bg-neu-sunken/40">
                    <td className="whitespace-nowrap px-3 py-2.5 align-top">
                      <button
                        type="button"
                        onClick={() => openDetail(row)}
                        className="font-mono text-[11.5px] font-bold text-[#c2410c] hover:underline"
                      >
                        {row.preorder_no}
                      </button>
                      <p className="mt-0.5 text-[10px] text-neu-faint">
                        {formatDateTimeBn(row.created_at)}
                      </p>
                    </td>

                    <td className="px-3 py-2.5 align-top">
                      <div className="flex items-center gap-2">
                        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-neu-sunken">
                          {row.product_image ? (
                            <Image src={row.product_image} alt="" fill sizes="36px" className="object-cover" />
                          ) : (
                            <span className="grid h-full place-items-center text-neu-accent/60">
                              <Leaf className="h-4 w-4" aria-hidden />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <Link
                            href={`/products/${row.product_slug}`}
                            target="_blank"
                            className="line-clamp-1 font-semibold hover:text-[#c2410c]"
                          >
                            {row.product_name_bn}
                          </Link>
                          <p className="text-[10.5px] text-neu-muted">
                            {toBn(row.quantity)} × {money(Number(row.unit_price), true)} / {row.unit}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-2.5 align-top">
                      <p className="font-semibold">{row.customer_name}</p>
                      <a href={`tel:${row.customer_phone}`} className="text-[11px] text-[#c2410c] hover:underline">
                        {row.customer_phone}
                      </a>
                      <p className="max-w-[200px] truncate text-[10.5px] text-neu-muted">{row.address}</p>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 align-top">
                      <p className="font-semibold text-[#9a3412]">
                        {formatDateWithDay(row.preferred_date, true)}
                      </p>
                      <p className="text-[10.5px] text-neu-muted">{slotLabel(row.preferred_slot, true)}</p>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 align-top font-bold">
                      {money(Number(row.total), true)}
                    </td>

                    <td className="whitespace-nowrap px-3 py-2.5 align-top">
                      {(() => {
                        const payMeta =
                          PAYMENT_STATUS_META[row.payment_status] ?? PAYMENT_STATUS_META.pending;
                        const rejCount = Math.max(0, Number(row.payment_reject_count ?? 0));
                        return (
                          <div className="space-y-1">
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${payMeta.tone}`}>
                              {methodLabel(row.payment_method)} · {payMeta.label}
                            </span>
                            {row.payment_ref ? (
                              <p className="max-w-[140px] truncate font-mono text-[10px] text-neu-muted" title={row.payment_ref}>
                                {row.payment_ref}
                              </p>
                            ) : null}
                            {rejCount > 0 ? (
                              <p className="text-[10px] font-semibold text-red-700">
                                ভুল: {toBn(rejCount)}/{toBn(maxRejectAttempts)}
                              </p>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>

                    <td className="px-3 py-2.5 align-top">
                      {canUpdate ? (
                        <select
                          aria-label={`${row.preorder_no} স্টেটাস`}
                          value={row.status}
                          disabled={busyId === row.id}
                          onChange={(e) => quickStatus(row, e.target.value as PreOrderStatus)}
                          className={`rounded-full border border-transparent px-2.5 py-1 text-[11px] font-semibold outline-none focus:border-[#c2410c] ${st.tone}`}
                        >
                          {PREORDER_STATUSES.map((s) => (
                            <option key={s.key} value={s.key} className="bg-white text-stone-900">
                              {s.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={`badge ${st.tone}`}>{st.label}</span>
                      )}
                    </td>

                    <td className="sticky right-0 whitespace-nowrap border-l border-neu-line/50 bg-neu-surface px-3 py-2.5 text-right align-top">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDetail(row)}
                          className="rounded-lg border border-neu-line px-2 py-1 text-[11px] font-medium hover:border-[#c2410c] hover:text-[#c2410c]"
                        >
                          বিস্তারিত
                        </button>
                        {canDeleteRow(row) ? (
                          <button
                            type="button"
                            onClick={() => setDeleting(row)}
                            className="rounded-lg p-1.5 text-red-500/80 hover:bg-red-50 hover:text-red-700"
                            aria-label={`প্রি-অর্ডার ${row.preorder_no} মুছুন`}
                            title="প্রি-অর্ডার মুছে ফেলুন"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openRequestModal({
                                requestType: "delete",
                                entity: "pre_orders",
                                entityId: row.id,
                                entityLabel: `#${row.preorder_no}`,
                              })
                            }
                            className="rounded-lg p-1.5 text-amber-700/80 hover:bg-amber-50 hover:text-amber-800"
                            aria-label={`প্রি-অর্ডার ${row.preorder_no} মুছতে অনুরোধ`}
                            title="ডিলিট অনুরোধ পাঠান"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {!filtered.length ? (
          <p className="py-12 text-center text-[13px] text-neu-muted">
            কোনো প্রি-অর্ডার পাওয়া যায়নি।
          </p>
        ) : null}
      </div>

      {/* Detail / manage modal */}
      {selected ? (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[#1c1917]/65 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-neu-line bg-neu-surface p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2 border-b border-neu-line/70 pb-3">
              <div>
                <h2 className="font-mono text-[16px] font-bold text-[#c2410c]">
                  #{selected.preorder_no}
                </h2>
                <p className="text-[11px] text-neu-muted">
                  জমা দেওয়া হয়েছে: {formatDateTimeBn(selected.created_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-full p-1.5 hover:bg-neu-sunken"
                aria-label="বন্ধ"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-[12.5px]">
              <div className="rounded-2xl border border-neu-line bg-neu-sunken/60 p-3">
                <p className="font-bold">{selected.product_name_bn}</p>
                <p className="text-neu-muted">
                  {toBn(selected.quantity)} × {money(Number(selected.unit_price), true)} / {selected.unit} ={" "}
                  <strong className="text-neu-ink">{money(Number(selected.total), true)}</strong>
                </p>
              </div>

              <div className="space-y-1.5 rounded-2xl border border-neu-line p-3">
                <p className="font-semibold">{selected.customer_name}</p>
                <a href={`tel:${selected.customer_phone}`} className="inline-flex items-center gap-1.5 text-[#c2410c] hover:underline">
                  <Phone className="h-3.5 w-3.5" aria-hidden />
                  {selected.customer_phone}
                </a>
                {selected.customer_email ? (
                  <p className="text-neu-muted">{selected.customer_email}</p>
                ) : null}
                <p className="flex items-start gap-1.5 text-neu-muted">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{selected.address}</span>
                </p>
                {selected.note ? (
                  <p className="rounded-xl bg-[#fceee6]/60 px-2.5 py-1.5 text-[11.5px] text-[#9a3412]">
                    কাস্টমার নোট: {selected.note}
                  </p>
                ) : null}
              </div>

              {/* Payment details & verification actions */}
              {(() => {
                const payMeta =
                  PAYMENT_STATUS_META[selected.payment_status] ?? PAYMENT_STATUS_META.pending;
                const rejCount = Math.max(0, Number(selected.payment_reject_count ?? 0));
                const history = Array.isArray(selected.payment_reject_history)
                  ? selected.payment_reject_history
                  : [];
                return (
                  <div className="space-y-2.5 rounded-2xl border border-neu-line bg-neu-sunken/40 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        পেমেন্ট: {methodLabel(selected.payment_method)}
                      </span>
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${payMeta.tone}`}>
                        {payMeta.label}
                      </span>
                    </div>
                    {selected.payment_ref ? (
                      <p className="rounded-lg bg-neu-surface px-2.5 py-1.5 font-mono text-[11.5px] text-neu-ink">
                        TrxID: {selected.payment_ref}
                      </p>
                    ) : (
                      <p className="text-[11.5px] text-neu-muted">
                        এখনো কোনো TrxID জমা দেওয়া হয়নি।
                      </p>
                    )}
                    {rejCount > 0 ? (
                      <p className="text-[11px] font-semibold text-red-700">
                        প্রত্যাখ্যাত: {toBn(rejCount)}/{toBn(maxRejectAttempts)}
                        {selected.payment_reject_reason ? ` · ${selected.payment_reject_reason}` : ""}
                      </p>
                    ) : null}
                    {history.length > 0 ? (
                      <div className="max-h-24 space-y-1 overflow-y-auto rounded-lg border border-neu-line/70 bg-neu-surface p-2 text-[10.5px]">
                        <p className="font-semibold text-neu-muted">পূর্বের প্রত্যাখ্যান ({toBn(history.length)})</p>
                        {history.slice().reverse().map((h, i) => (
                          <p key={`${h.rejected_at}-${i}`} className="text-neu-muted">
                            <span className="font-mono text-neu-ink">{h.ref ?? "—"}</span> · {h.reason}
                          </p>
                        ))}
                      </div>
                    ) : null}

                    {canUpdate ? (
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap gap-1.5">
                          {selected.payment_status !== "paid" ? (
                            <button
                              type="button"
                              disabled={busyId === selected.id}
                              onClick={() =>
                                patchPayment(
                                  selected,
                                  { payment_status: "paid" },
                                  "পেমেন্ট পরিশোধিত চিহ্নিত"
                                )
                              }
                              className="rounded-lg bg-[#c2410c] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#9a3412]"
                            >
                              পরিশোধিত (Paid)
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === selected.id}
                              onClick={() =>
                                patchPayment(
                                  selected,
                                  { payment_status: "refunded" },
                                  "পেমেন্ট রিফান্ড চিহ্নিত"
                                )
                              }
                              className="rounded-lg border border-stone-400 px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-200"
                            >
                              রিফান্ড করুন
                            </button>
                          )}
                          {selected.payment_status !== "paid" && selected.status !== "cancelled" ? (
                            <button
                              type="button"
                              disabled={busyId === selected.id}
                              onClick={() => setRejectOpen((v) => !v)}
                              className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                            >
                              TrxID প্রত্যাখ্যান
                            </button>
                          ) : null}
                          {rejCount > 0 ? (
                            <button
                              type="button"
                              disabled={busyId === selected.id}
                              onClick={() =>
                                patchPayment(
                                  selected,
                                  { action: "reset_payment_attempts" },
                                  "চেষ্টা রিসেট হয়েছে"
                                )
                              }
                              className="rounded-lg border border-amber-400 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              চেষ্টা রিসেট
                            </button>
                          ) : null}
                          {selected.payment_status === "refunded" ? (
                            <button
                              type="button"
                              disabled={busyId === selected.id}
                              onClick={() =>
                                patchPayment(
                                  selected,
                                  { payment_status: "pending" },
                                  "পেমেন্ট অপেক্ষমানে ফিরেছে"
                                )
                              }
                              className="rounded-lg border border-neu-line px-2.5 py-1 text-[11px] font-semibold hover:border-[#c2410c]"
                            >
                              অপেক্ষমান করুন
                            </button>
                          ) : null}
                        </div>

                        {rejectOpen ? (
                          <div className="space-y-1.5 rounded-xl border border-red-200 bg-red-50/70 p-2.5">
                            <input
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              placeholder="প্রত্যাখ্যানের কারণ (যেমন: ভুল TrxID / পরিমাণ মেলেনি)…"
                              className="input !py-1.5 text-[11.5px]"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === selected.id}
                                onClick={() =>
                                  patchPayment(
                                    selected,
                                    { action: "reject_payment", reject_reason: rejectReason },
                                    "TrxID প্রত্যাখ্যান করা হয়েছে"
                                  )
                                }
                                className="rounded-lg bg-red-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                              >
                                নিশ্চিত করুন
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectOpen(false)}
                                className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-neu-muted hover:bg-neu-sunken"
                              >
                                বাতিল
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  <span className="label">ডেলিভারি তারিখ</span>
                  <input
                    type="date"
                    value={editDate}
                    disabled={!canUpdate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="input"
                  />
                  <span className="mt-0.5 block text-[10.5px] text-[#9a3412]">
                    {formatDateWithDay(editDate, true)} · {slotLabel(selected.preferred_slot, true)}
                  </span>
                </label>

                <label>
                  <span className="label">স্টেটাস</span>
                  <select
                    value={editStatus}
                    disabled={!canUpdate}
                    onChange={(e) => setEditStatus(e.target.value as PreOrderStatus)}
                    className="input"
                  >
                    {PREORDER_STATUSES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="label">অ্যাডমিন নোট</span>
                <textarea
                  rows={2}
                  disabled={!canUpdate}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="কাস্টমারকে জানানো বা ইন্টারনাল নোট…"
                  className="input resize-none"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {canUpdate ? (
                <button
                  type="button"
                  disabled={busyId === selected.id}
                  onClick={saveChanges}
                  className="btn-primary flex-1"
                >
                  সংরক্ষণ করুন
                </button>
              ) : null}
              {canDeleteRow(selected) ? (
                <button
                  type="button"
                  disabled={busyId === selected.id}
                  onClick={() => setDeleting(selected)}
                  className="btn-ghost !border-red-300 !text-red-600 hover:!bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  প্রি-অর্ডার মুছুন
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    openRequestModal({
                      requestType: "delete",
                      entity: "pre_orders",
                      entityId: selected.id,
                      entityLabel: `#${selected.preorder_no}`,
                    })
                  }
                  className="btn-ghost !border-amber-400/60 !text-amber-800 hover:!bg-amber-50"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden />
                  ডিলিট অনুরোধ
                </button>
              )}
              <button type="button" onClick={() => setSelected(null)} className="btn-ghost">
                বন্ধ
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Delete confirm — matches general order delete modal */}
      {deleting ? (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-[#1c1917]/65 p-3 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-preorder-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && busyId !== deleting.id) setDeleting(null);
          }}
        >
          <div className="w-full max-w-md rounded-3xl border border-neu-line bg-neu-surface p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-red-100 text-red-600">
                <AlertTriangle className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <h3 id="delete-preorder-title" className="text-[15px] font-bold text-neu-ink">
                  প্রি-অর্ডার মুছে ফেলবেন?
                </h3>
                <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#c2410c]">
                  #{deleting.preorder_no}
                </p>
              </div>
              <button
                type="button"
                disabled={busyId === deleting.id}
                onClick={() => setDeleting(null)}
                className="ml-auto rounded-full p-1.5 hover:bg-neu-sunken"
                aria-label="বন্ধ"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <p className="mt-3 text-[12px] leading-relaxed text-neu-muted">
              প্রি-অর্ডারটি হিস্ট্রি থেকে <span className="font-semibold text-neu-ink">স্থায়ীভাবে</span> মুছে যাবে।
              এটি বাতিল নয়: গ্রাহক কোনো নোটিফিকেশন পাবেন না।
            </p>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-red-200 bg-red-50/70 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-red-700">মুছে যাবে</p>
                <ul className="mt-1.5 space-y-1 text-[11.5px] text-neu-ink">
                  <li>· {deleting.product_name_bn} ({toBn(deleting.quantity)} {deleting.unit})</li>
                  <li>· {money(Number(deleting.total), true)} এর প্রি-অর্ডার রেকর্ড</li>
                  {deleting.payment_status === "paid" ? (
                    <li className="font-semibold text-red-700">· পরিশোধিত পেমেন্টের রেকর্ডও</li>
                  ) : null}
                </ul>
              </div>
              <div className="rounded-xl border border-[#e2d8c9] bg-[#faf7f2] p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#9a3412]">স্বয়ংক্রিয়</p>
                <ul className="mt-1.5 space-y-1 text-[11.5px] text-neu-ink">
                  {deleting.payment_ref ? (
                    <li>· TrxID লক রিলিজ হবে</li>
                  ) : (
                    <li>· কোনো TrxID লক নেই</li>
                  )}
                  <li>· অডিট লগে কপি থাকবে</li>
                </ul>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={busyId === deleting.id}
                onClick={() => setDeleting(null)}
                className="btn-ghost btn-sm min-h-[40px]"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={busyId === deleting.id}
                onClick={() => confirmDelete(deleting)}
                className="btn-sm min-h-[40px] min-w-[140px] rounded-xl bg-red-600 px-4 font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {busyId === deleting.id ? "মুছে ফেলা হচ্ছে…" : "হ্যাঁ, মুছে ফেলুন"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
