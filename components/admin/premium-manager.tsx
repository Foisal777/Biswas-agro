"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  CreditCard,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { formatDateTimeBn, money, toBn } from "@/lib/format";
import { useAdminAccess } from "@/components/admin/admin-access-context";

type RejectHistoryEntry = {
  trx: string | null;
  reason: string;
  rejected_at: string;
  rejected_by: string;
};

export type AdminPremiumSub = {
  id: string;
  sub_no: string;
  user_id: string;
  plan_name_bn: string;
  tier: string;
  amount: number;
  status: string;
  started_at: string | null;
  expires_at: string | null;
  payment_method: string | null;
  payment_ref: string | null;
  cancel_reason: string | null;
  reviewed_at?: string | null;
  created_at: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  payment_reject_count?: number | null;
  payment_reject_reason?: string | null;
  payment_reject_history?: RejectHistoryEntry[] | null;
  payment_max_attempts?: number | null;
};

const STATUS_TONE: Record<string, string> = {
  active: "border border-leaf-600/30 bg-neu-accent-soft text-leaf-700",
  grace: "border border-amber-300 bg-amber-50 text-amber-800",
  pending: "border border-sky-300 bg-sky-50 text-sky-900",
  expired: "border border-neu-line bg-black/[0.04] text-neu-muted",
  cancelled: "border border-red-300 bg-red-50 text-red-700",
};

const STATUS_LABEL: Record<string, string> = {
  pending: "অপেক্ষমাণ",
  active: "সক্রিয়",
  grace: "গ্রেস পিরিয়ড",
  expired: "মেয়াদ শেষ",
  cancelled: "বাতিল",
};

function splitRef(ref: string | null): { trx: string; sender: string | null } {
  if (!ref) return { trx: "", sender: null };
  const [trx, ...rest] = ref.split(" | ");
  const sender = rest.join(" | ").trim();
  return { trx: trx.trim(), sender: sender || null };
}

const METHOD_LABEL: Record<string, string> = {
  bkash: "বিকাশ",
  nagad: "নগদ",
  rocket: "রকেট",
  upay: "উপায়",
  bank: "ব্যাংক",
  sslcommerz: "কার্ড / SSLCommerz",
  cod: "ক্যাশ অন ডেলিভারি",
};

export function PremiumManager({
  initial,
  defaultMaxAttempts = 3,
}: {
  initial: AdminPremiumSub[];
  defaultMaxAttempts?: number;
}) {
  const router = useRouter();
  const { success, error: errorToast } = useToast();
  const { isAdmin, canDelete, openRequestModal } = useAdminAccess();

  const [rows, setRows] = useState(initial);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"pending" | "active" | "cancelled" | "all">("pending");
  const [busy, setBusy] = useState<string | null>(null);

  const [approving, setApproving] = useState<AdminPremiumSub | null>(null);
  const [reference, setReference] = useState("");

  const [retrying, setRetrying] = useState<AdminPremiumSub | null>(null);
  const [retryReason, setRetryReason] = useState("");
  const [retryMaxAttempts, setRetryMaxAttempts] = useState(Math.min(5, Math.max(3, defaultMaxAttempts)));
  const [cancelOnStrike, setCancelOnStrike] = useState(false);

  const [reopening, setReopening] = useState<AdminPremiumSub | null>(null);
  const [reopenMaxAttempts, setReopenMaxAttempts] = useState(Math.min(5, Math.max(3, defaultMaxAttempts)));

  const [rejecting, setRejecting] = useState<AdminPremiumSub | null>(null);
  const [reason, setReason] = useState("");

  const [deleting, setDeleting] = useState<AdminPremiumSub | null>(null);

  const counts = useMemo(
    () => ({
      pending: rows.filter((r) => r.status === "pending").length,
      active: rows.filter((r) => r.status === "active" || r.status === "grace").length,
      cancelled: rows.filter((r) => r.status === "cancelled" || r.status === "expired").length,
    }),
    [rows]
  );

  const filtered = useMemo(() => {
    let list = rows;
    if (filter === "pending") list = list.filter((r) => r.status === "pending");
    else if (filter === "active") list = list.filter((r) => r.status === "active" || r.status === "grace");
    else if (filter === "cancelled") {
      list = list.filter((r) => r.status === "cancelled" || r.status === "expired");
    }

    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((r) =>
        [r.sub_no, r.customer_name, r.customer_phone, r.payment_ref, r.plan_name_bn, r.payment_method]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      );
    }
    return [...list].sort((a, b) => {
      if (a.status === "pending" && b.status !== "pending") return -1;
      if (b.status === "pending" && a.status !== "pending") return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [rows, filter, query]);

  function patchRow(id: string, patch: Partial<AdminPremiumSub>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function effectiveMax(sub: AdminPremiumSub): number {
    return typeof sub.payment_max_attempts === "number" && sub.payment_max_attempts >= 1
      ? Math.min(10, Math.round(sub.payment_max_attempts))
      : defaultMaxAttempts;
  }

  async function decide(
    sub: AdminPremiumSub,
    payload:
      | { action: "approve"; reference?: string }
      | { action: "reject_payment"; reason: string; max_attempts: number; cancel_subscription?: boolean }
      | { action: "reset_payment_attempts"; max_attempts: number }
      | { action: "reject"; reason: string }
  ) {
    setBusy(sub.id);
    try {
      const res = await fetch("/api/foisal/premium-subscriptions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sub.id, ...payload }),
      });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.message ?? "ব্যর্থ হয়েছে");

      const data = json?.data ?? {};
      const saved = data.subscription ?? null;

      if (payload.action === "approve") {
        patchRow(sub.id, {
          status: "active",
          ...(saved?.expires_at ? { expires_at: saved.expires_at } : {}),
          ...(saved?.started_at ? { started_at: saved.started_at } : {}),
          ...(saved?.payment_ref ? { payment_ref: saved.payment_ref } : {}),
          payment_reject_reason: null,
          cancel_reason: null,
        });
        success("প্রিমিয়াম চালু হয়েছে", `${sub.sub_no} — গ্রাহক এখনই লাইভ ক্যামেরা দেখতে পারবেন`);
        setApproving(null);
        setReference("");
      } else if (payload.action === "reject_payment") {
        const cancelled = Boolean(data.cancelled);
        const count = Number(data.payment_reject_count ?? (sub.payment_reject_count ?? 0) + 1);
        patchRow(sub.id, {
          ...(cancelled ? { status: "cancelled", cancel_reason: payload.reason } : {}),
          payment_reject_count: count,
          payment_max_attempts: Number(data.payment_max_attempts ?? payload.max_attempts),
          payment_reject_reason: payload.reason,
          ...(Array.isArray(data.payment_reject_history)
            ? { payment_reject_history: data.payment_reject_history }
            : {}),
        });
        success(
          cancelled
            ? "সীমা শেষ — সাবস্ক্রিপশন বাতিল করা হয়েছে"
            : data.locked
              ? `সর্বোচ্চ ভুল চেষ্টা শেষ (${toBn(count)}/${toBn(payload.max_attempts)})`
              : `রি-সাবমিট সুযোগ পাঠানো হয়েছে (${toBn(count)}/${toBn(payload.max_attempts)})`,
          sub.sub_no
        );
        setRetrying(null);
        setRetryReason("");
        setCancelOnStrike(false);
      } else if (payload.action === "reset_payment_attempts") {
        patchRow(sub.id, {
          status: "pending",
          payment_reject_count: 0,
          payment_reject_reason: null,
          payment_max_attempts: Number(data.payment_max_attempts ?? payload.max_attempts),
          cancel_reason: null,
        });
        success(
          `আবার ${toBn(payload.max_attempts)} বার পেমেন্ট সুযোগ খোলা হয়েছে`,
          sub.sub_no
        );
        setReopening(null);
      } else {
        patchRow(sub.id, {
          status: "cancelled",
          cancel_reason: payload.reason,
        });
        success("পেমেন্ট বাতিল — গ্রাহক কারণসহ নোটিফিকেশন পাবেন", sub.sub_no);
        setRejecting(null);
        setReason("");
      }
      router.refresh();
    } catch (err) {
      errorToast("কাজটি সম্পন্ন হয়নি", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    const sub = deleting;
    setBusy(sub.id);
    try {
      const res = await fetch(`/api/foisal/premium-subscriptions?id=${encodeURIComponent(sub.id)}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "মুছে ফেলা যায়নি");
      setRows((prev) => prev.filter((r) => r.id !== sub.id));
      success(`সাবস্ক্রিপশন ${sub.sub_no} মুছে ফেলা হয়েছে`);
      setDeleting(null);
      router.refresh();
    } catch (err) {
      errorToast("মুছে ফেলা ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      success("কপি হয়েছে", text);
    } catch {
      errorToast("কপি করা যায়নি", "হাতে লিখে নিন");
    }
  }

  return (
    <div className="space-y-4">
      {/* queue summary + filter */}
      <div className="grid grid-cols-3 gap-2.5">
        {(
          [
            { key: "pending", label: "যাচাইয়ের অপেক্ষায়", value: counts.pending, tone: "text-sky-800" },
            { key: "active", label: "সক্রিয়", value: counts.active, tone: "text-leaf-700" },
            { key: "cancelled", label: "বাতিল / ইতিহাস", value: counts.cancelled, tone: "text-red-700" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setFilter(t.key)}
            className={`card p-3 text-left transition ${
              filter === t.key ? "ring-2 ring-neu-accent/50" : "hover:ring-1 hover:ring-neu-accent/25"
            }`}
          >
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-neu-muted">{t.label}</p>
            <p className={`mt-0.5 text-xl font-bold ${t.tone}`}>{toBn(t.value)}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neu-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="সাব নং, নাম, মোবাইল বা TrxID"
            className="input !pl-9"
            aria-label="খুঁজুন"
          />
        </label>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
          className="input w-auto"
          aria-label="ফিল্টার"
        >
          <option value="pending">শুধু অপেক্ষমাণ</option>
          <option value="active">সক্রিয়</option>
          <option value="cancelled">বাতিল / ইতিহাস</option>
          <option value="all">সব</option>
        </select>
      </div>

      {/* pending hint */}
      {counts.pending > 0 && filter === "pending" ? (
        <p className="flex items-start gap-2 rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-sky-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {toBn(counts.pending)}টি পেমেন্ট যাচাইয়ের অপেক্ষায়। ভুল নম্বর বা TrxID হলে <b>ভুল তথ্য — রি-সাবমিট</b>{" "}
            চাপুন এবং গ্রাহককে ৩–৫ বার নতুন তথ্য জমা দেওয়ার সুযোগ দিন।
          </span>
        </p>
      ) : null}

      {/* list */}
      {filtered.length === 0 ? (
        <div className="card px-4 py-10 text-center">
          <Receipt className="mx-auto h-6 w-6 text-neu-muted" strokeWidth={1.75} aria-hidden />
          <p className="mt-2 text-[13px] font-semibold text-neu-ink">
            {filter === "pending" ? "এখন কোনো পেমেন্ট যাচাইয়ের অপেক্ষায় নেই" : "এই তালিকায় কিছু নেই"}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-relaxed text-neu-muted">
            গ্রাহক প্ল্যান কিনলে, নির্দেশনা অনুযায়ী টাকা পাঠিয়ে TrxID জমা দিলে সেটি এখানে হাজির হবে।
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {filtered.map((s) => {
            const { trx, sender } = splitRef(s.payment_ref);
            const isPending = s.status === "pending";
            const isLive = s.status === "active" || s.status === "grace";
            const rejects = Math.max(0, Number(s.payment_reject_count ?? 0));
            const maxTry = effectiveMax(s);
            const canRowDelete = canDelete && (!isLive || isAdmin);
            const hist = Array.isArray(s.payment_reject_history) ? s.payment_reject_history : [];

            return (
              <li
                key={s.id}
                className={`card overflow-hidden ${isPending ? "border-sky-300" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-neu-line/50 px-4 py-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-mono text-[12.5px] font-bold text-neu-ink">
                      {s.sub_no}
                      <button
                        type="button"
                        onClick={() => copy(s.sub_no)}
                        className="text-neu-muted transition hover:text-neu-ink"
                        aria-label="সাব নং কপি"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </p>
                    <p className="mt-0.5 text-[12px] text-neu-muted">
                      {s.customer_name ?? "—"}
                      {s.customer_phone ? ` · ${s.customer_phone}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {rejects > 0 ? (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                          rejects >= maxTry
                            ? "border-red-300 bg-red-50 text-red-700"
                            : "border-amber-300 bg-amber-50 text-amber-800"
                        }`}
                      >
                        ভুল {toBn(rejects)}/{toBn(maxTry)}
                      </span>
                    ) : null}
                    <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${STATUS_TONE[s.status] ?? ""}`}>
                      {STATUS_LABEL[s.status] ?? s.status}
                    </span>
                    <span className="text-[15px] font-bold text-leaf-700">{money(Number(s.amount), true)}</span>
                  </div>
                </div>

                <div className="grid gap-2 px-4 py-3 text-[12px] sm:grid-cols-2">
                  <div className="flex items-center gap-2 text-neu-muted">
                    <Receipt className="h-3.5 w-3.5 shrink-0 text-neu-muted" />
                    <span className="truncate font-medium text-neu-ink">{s.plan_name_bn}</span>
                  </div>
                  <div className="flex items-center gap-2 text-neu-muted">
                    <CreditCard className="h-3.5 w-3.5 shrink-0 text-neu-muted" />
                    <span>{METHOD_LABEL[s.payment_method ?? ""] ?? s.payment_method ?? "—"}</span>
                  </div>
                  <div className="flex items-start gap-2 text-neu-muted">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neu-muted" />
                    {trx ? (
                      <span className="min-w-0">
                        TrxID:{" "}
                        <button
                          type="button"
                          onClick={() => copy(trx)}
                          className="break-all font-mono font-semibold text-leaf-700 hover:underline"
                          title="কপি করুন"
                        >
                          {trx}
                        </button>
                        {sender ? (
                          <span className="mt-0.5 block text-[11px] text-neu-muted">
                            প্রেরক: <span className="font-mono text-neu-ink">{sender}</span>
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="font-medium text-amber-800">গ্রাহক এখনো TrxID জমা দেননি</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-neu-muted">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-neu-muted" />
                    <span>{formatDateTimeBn(s.created_at)}</span>
                  </div>
                  {s.expires_at ? (
                    <div className="flex items-center gap-2 text-neu-muted sm:col-span-2">
                      <Smartphone className="h-3.5 w-3.5 shrink-0 text-neu-muted" />
                      <span>
                        মেয়াদ {new Date(s.expires_at).toLocaleDateString("bn-BD")} পর্যন্ত
                        {s.reviewed_at ? ` · যাচাই ${formatDateTimeBn(s.reviewed_at)}` : ""}
                      </span>
                    </div>
                  ) : null}
                  {s.payment_reject_reason ? (
                    <p className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-amber-900 sm:col-span-2">
                      সর্বশেষ ভুল নোট: {s.payment_reject_reason}
                    </p>
                  ) : null}
                  {s.cancel_reason ? (
                    <p className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-red-800 sm:col-span-2">
                      বাতিলের কারণ: {s.cancel_reason}
                    </p>
                  ) : null}
                  {hist.length > 0 ? (
                    <details className="rounded-lg border border-neu-line/60 bg-black/[0.02] px-2.5 py-1.5 text-[11px] text-neu-muted sm:col-span-2">
                      <summary className="cursor-pointer font-semibold text-neu-ink">
                        আগের ভুল চেষ্টার তালিকা ({toBn(hist.length)}টি)
                      </summary>
                      <ul className="mt-1.5 space-y-1 border-t border-neu-line/50 pt-1.5">
                        {hist.map((h, i) => (
                          <li key={`${s.id}-h-${i}`}>
                            {toBn(i + 1)}. <span className="font-mono text-neu-ink">{h.trx || "TrxID নেই"}</span> — {h.reason}{" "}
                            <span className="text-[10.5px]">({formatDateTimeBn(h.rejected_at)})</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>

                {/* actions */}
                <div className="flex flex-wrap gap-2 border-t border-neu-line/50 bg-black/[0.015] px-4 py-3">
                  {isPending ? (
                    <>
                      <button
                        type="button"
                        disabled={busy === s.id}
                        onClick={() => {
                          setReference(trx);
                          setApproving(s);
                        }}
                        className="btn-primary btn-sm flex-1 whitespace-nowrap !px-3 text-[12px]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> যাচাই করে চালু করুন
                      </button>
                      <button
                        type="button"
                        disabled={busy === s.id}
                        onClick={() => {
                          setRetryReason("");
                          setRetryMaxAttempts(Math.min(5, Math.max(3, maxTry)));
                          setCancelOnStrike(false);
                          setRetrying(s);
                        }}
                        className="btn-ghost btn-sm flex-1 whitespace-nowrap !border-amber-400 !bg-amber-50 !px-3 text-[12px] !text-amber-900 hover:!bg-amber-100"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> ভুল তথ্য — রি-সাবমিট
                      </button>
                      <button
                        type="button"
                        disabled={busy === s.id}
                        onClick={() => {
                          setReason("");
                          setRejecting(s);
                        }}
                        className="btn-ghost btn-sm whitespace-nowrap !border-red-300 !bg-red-50 !px-3 text-[12px] !text-red-700 hover:!bg-red-100"
                      >
                        <XCircle className="h-3.5 w-3.5" /> বাতিল
                      </button>
                    </>
                  ) : !isLive ? (
                    <button
                      type="button"
                      disabled={busy === s.id}
                      onClick={() => {
                        setReopenMaxAttempts(Math.min(5, Math.max(3, maxTry)));
                        setReopening(s);
                      }}
                      className="btn-ghost btn-sm flex-1 whitespace-nowrap !border-sky-300 !bg-sky-50 !px-3 text-[12px] !text-sky-900 hover:!bg-sky-100"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> আবার সুযোগ দিন (৩–৫ বার)
                    </button>
                  ) : null}

                  {canRowDelete ? (
                    <button
                      type="button"
                      disabled={busy === s.id}
                      onClick={() => setDeleting(s)}
                      className="btn-ghost btn-sm whitespace-nowrap !border-red-300 !px-3 text-[12px] !text-red-700 hover:!bg-red-50"
                      title="স্থায়ীভাবে মুছুন"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> মুছুন
                    </button>
                  ) : !isLive ? (
                    <button
                      type="button"
                      onClick={() =>
                        openRequestModal({
                          requestType: "delete",
                          entity: "user_subscriptions",
                          entityId: s.id,
                          entityLabel: `${s.sub_no} · ${s.plan_name_bn}`,
                        })
                      }
                      className="btn-ghost btn-sm whitespace-nowrap !px-3 text-[12px]"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> ডিলিট অনুরোধ
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {counts.pending === 0 && filtered.length > 0 ? (
        <p className="text-center text-[11px] text-neu-muted">
          <ChevronDown className="mx-auto mb-1 h-3.5 w-3.5" />
          সক্রিয় ও বাতিল হওয়া পেমেন্টের ইতিহাস উপরে ফিল্টার করে দেখুন
        </p>
      ) : null}

      {/* ── approve dialog ─────────────────────────────────────────── */}
      {approving ? (
        <div className="fixed inset-0 z-[70] grid place-items-end bg-black/45 p-0 backdrop-blur-sm sm:place-items-center sm:p-4">
          <form
            className="w-full max-w-md rounded-t-xl border border-white/80 bg-neu-surface p-4 shadow-neu animate-pop sm:rounded-xl"
            onSubmit={(e) => {
              e.preventDefault();
              void decide(approving, {
                action: "approve",
                ...(reference.trim() ? { reference: reference.trim() } : {}),
              });
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-neu-ink">পেমেন্ট যাচাই করে প্ল্যান চালু</h2>
                <p className="mt-0.5 font-mono text-[11px] text-neu-muted">{approving.sub_no}</p>
              </div>
              <button type="button" onClick={() => setApproving(null)} className="neu-icon-btn" aria-label="বন্ধ">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 space-y-1.5 rounded-xl bg-neu-inset-sm px-3.5 py-3 text-[11.5px] text-neu-muted">
              <p className="flex justify-between gap-3">
                <span>গ্রাহক</span>
                <span className="text-right text-neu-ink">
                  {approving.customer_name ?? "—"}
                  {approving.customer_phone ? ` · ${approving.customer_phone}` : ""}
                </span>
              </p>
              <p className="flex justify-between gap-3">
                <span>প্ল্যান</span>
                <span className="text-right text-neu-ink">{approving.plan_name_bn}</span>
              </p>
              <p className="flex justify-between gap-3">
                <span>পরিমাণ</span>
                <span className="text-right font-semibold text-leaf-700">{money(Number(approving.amount), true)}</span>
              </p>
              <p className="flex justify-between gap-3">
                <span>মাধ্যম</span>
                <span className="text-right text-neu-ink">
                  {METHOD_LABEL[approving.payment_method ?? ""] ?? approving.payment_method ?? "—"}
                </span>
              </p>
            </div>

            <label className="mt-3 block">
              <span className="label">
                TrxID <span className="font-normal opacity-75">(খালি রাখলে গ্রাহকের দেওয়াটাই থাকবে)</span>
              </span>
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="input font-mono"
                placeholder="যেমন: 8N7A2K4L9M"
                maxLength={160}
              />
            </label>

            <div className="mt-3 rounded-lg border border-leaf-600/30 bg-neu-accent-soft/70 px-3 py-2 text-[11px] leading-relaxed text-leaf-700">
              চালু করলে গ্রাহকের অ্যাকাউন্টে প্ল্যানের পুরো মেয়াদ যোগ হবে এবং সাথে সাথেই লাইভ ক্যামেরা খুলে যাবে।
            </div>

            <div className="mt-4 flex gap-2">
              <button type="submit" disabled={busy === approving.id} className="btn-primary flex-1">
                {busy === approving.id ? "চালু হচ্ছে…" : "হ্যাঁ, চালু করুন"}
              </button>
              <button type="button" onClick={() => setApproving(null)} className="btn-ghost">
                ফিরে যান
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* ── reject_payment (allow retry 3–5 chances) ───────────────── */}
      {retrying ? (
        <div className="fixed inset-0 z-[70] grid place-items-end bg-black/45 p-0 backdrop-blur-sm sm:place-items-center sm:p-4">
          <form
            className="w-full max-w-md rounded-t-xl border border-white/80 bg-neu-surface p-4 shadow-neu animate-pop sm:rounded-xl"
            onSubmit={(e) => {
              e.preventDefault();
              if (retryReason.trim().length < 2) return;
              void decide(retrying, {
                action: "reject_payment",
                reason: retryReason.trim(),
                max_attempts: retryMaxAttempts,
                cancel_subscription: cancelOnStrike,
              });
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-neu-ink">ভুল তথ্য — পুনরায় জমা দেওয়ার সুযোগ দিন</h2>
                <p className="mt-0.5 font-mono text-[11px] text-neu-muted">{retrying.sub_no}</p>
              </div>
              <button type="button" onClick={() => setRetrying(null)} className="neu-icon-btn" aria-label="বন্ধ">
                <X className="h-4 w-4" />
              </button>
            </div>

            {retrying.payment_ref ? (
              <p className="mt-3 break-all rounded-lg bg-neu-inset-sm px-3 py-2 text-[11.5px] text-neu-muted">
                গ্রাহকের দেওয়া: <span className="font-mono text-neu-ink">{retrying.payment_ref}</span>
              </p>
            ) : null}

            <div className="mt-3">
              <span className="label">সর্বোচ্চ কত বার সুযোগ দেবেন?</span>
              <div className="grid grid-cols-3 gap-2">
                {[3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRetryMaxAttempts(n)}
                    className={`rounded-xl border px-3 py-2 text-[12.5px] font-semibold transition ${
                      retryMaxAttempts === n
                        ? "border-leaf-700 bg-neu-accent-soft text-leaf-700"
                        : "border-neu-line bg-white text-neu-ink hover:border-leaf-700/40"
                    }`}
                  >
                    {toBn(n)} বার
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-neu-muted">
                এই সাবস্ক্রিপশনে আগে ভুল হয়েছে: {toBn(retrying.payment_reject_count ?? 0)} বার
              </p>
            </div>

            <label className="mt-3 block">
              <span className="label">ভুলের কারণ (গ্রাহক এটি দেখবেন)</span>
              <textarea
                rows={3}
                required
                value={retryReason}
                onChange={(e) => setRetryReason(e.target.value)}
                className="input resize-none"
                placeholder="যেমন: মোবাইল নম্বর বা TrxID ভুল হয়েছে — সঠিক তথ্য দেখে আবার জমা দিন"
                maxLength={300}
              />
            </label>

            {(retrying.payment_reject_count ?? 0) + 1 >= retryMaxAttempts ? (
              <label className="mt-2.5 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] text-red-800">
                <input
                  type="checkbox"
                  checked={cancelOnStrike}
                  onChange={(e) => setCancelOnStrike(e.target.checked)}
                />
                <span>শেষ সুযোগ পূর্ণ হওয়ায় সাবস্ক্রিপশনটি বাতিলও করে দিন</span>
              </label>
            ) : (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                সাবস্ক্রিপশনটি <b>অপেক্ষমাণ</b>ই থাকবে। গ্রাহক নোটিফিকেশন ও পেমেন্ট পেজ থেকে নতুন করে নম্বর ও TrxID জমা
                দিতে পারবেন।
              </div>
            )}

            <div className="mt-4 flex gap-2">
              <button
                type="submit"
                disabled={busy === retrying.id || retryReason.trim().length < 2}
                className="btn-primary flex-1"
              >
                {busy === retrying.id ? "পাঠানো হচ্ছে…" : "রি-সাবমিট সুযোগ পাঠান"}
              </button>
              <button type="button" onClick={() => setRetrying(null)} className="btn-ghost">
                ফিরে যান
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* ── reopen cancelled/history subscription ────────────────────── */}
      {reopening ? (
        <div className="fixed inset-0 z-[70] grid place-items-end bg-black/45 p-0 backdrop-blur-sm sm:place-items-center sm:p-4">
          <form
            className="w-full max-w-md rounded-t-xl border border-white/80 bg-neu-surface p-4 shadow-neu animate-pop sm:rounded-xl"
            onSubmit={(e) => {
              e.preventDefault();
              void decide(reopening, {
                action: "reset_payment_attempts",
                max_attempts: reopenMaxAttempts,
              });
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-neu-ink">আবার পেমেন্ট সুযোগ দিন</h2>
                <p className="mt-0.5 font-mono text-[11px] text-neu-muted">{reopening.sub_no}</p>
              </div>
              <button type="button" onClick={() => setReopening(null)} className="neu-icon-btn" aria-label="বন্ধ">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-[12px] leading-relaxed text-neu-muted">
              এই সাবস্ক্রিপশনটি আবার <b>অপেক্ষমাণ</b> অবস্থায় খোলা হবে এবং ভুল চেষ্টার কাউন্ট <b>০</b> হয়ে যাবে — গ্রাহক
              নতুন করে সঠিক নম্বর ও TrxID জমা দিতে পারবেন।
            </p>

            <div className="mt-3">
              <span className="label">মোট কত বার সুযোগ দেবেন?</span>
              <div className="grid grid-cols-3 gap-2">
                {[3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setReopenMaxAttempts(n)}
                    className={`rounded-xl border px-3 py-2 text-[12.5px] font-semibold transition ${
                      reopenMaxAttempts === n
                        ? "border-leaf-700 bg-neu-accent-soft text-leaf-700"
                        : "border-neu-line bg-white text-neu-ink hover:border-leaf-700/40"
                    }`}
                  >
                    {toBn(n)} বার
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 flex gap-2">
              <button type="submit" disabled={busy === reopening.id} className="btn-primary flex-1">
                {busy === reopening.id ? "খোলা হচ্ছে…" : `হ্যাঁ, ${toBn(reopenMaxAttempts)} বার সুযোগ দিন`}
              </button>
              <button type="button" onClick={() => setReopening(null)} className="btn-ghost">
                ফিরে যান
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* ── permanent cancel dialog ────────────────────────────────── */}
      {rejecting ? (
        <div className="fixed inset-0 z-[70] grid place-items-end bg-black/45 p-0 backdrop-blur-sm sm:place-items-center sm:p-4">
          <form
            className="w-full max-w-md rounded-t-xl border border-white/80 bg-neu-surface p-4 shadow-neu animate-pop sm:rounded-xl"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim().length < 2) return;
              void decide(rejecting, { action: "reject", reason: reason.trim() });
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-neu-ink">পেমেন্ট বাতিল — কারণ লিখুন</h2>
                <p className="mt-0.5 font-mono text-[11px] text-neu-muted">{rejecting.sub_no}</p>
              </div>
              <button type="button" onClick={() => setRejecting(null)} className="neu-icon-btn" aria-label="বন্ধ">
                <X className="h-4 w-4" />
              </button>
            </div>

            {rejecting.payment_ref ? (
              <p className="mt-3 break-all rounded-lg bg-neu-inset-sm px-3 py-2 text-[11.5px] text-neu-muted">
                গ্রাহকের দেওয়া: <span className="font-mono text-neu-ink">{rejecting.payment_ref}</span>
              </p>
            ) : (
              <p className="mt-3 rounded-lg bg-neu-inset-sm px-3 py-2 text-[11.5px] text-neu-muted">
                গ্রাহক কোনো TrxID জমা দেননি।
              </p>
            )}

            <label className="mt-3 block">
              <span className="label">কারণ (গ্রাহক নিজের অ্যাকাউন্ট পেজে দেখবেন)</span>
              <textarea
                rows={3}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="input resize-none"
                placeholder="যেমন: এই TrxID-তে টাকা পাওয়া যায়নি"
                maxLength={300}
              />
            </label>

            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
              বাতিল করলে প্রিমিয়াম চালু হবে না। তবে পরে চাইলে ইতিহাস থেকে <b>আবার সুযোগ দিন</b> চেপে রি-সাবমিট খুলতে
              পারবেন অথবা <b>মুছুন</b> দিয়ে ডিলিট করতে পারবেন।
            </div>

            <div className="mt-4 flex gap-2">
              <button
                type="submit"
                disabled={busy === rejecting.id || reason.trim().length < 2}
                className="btn-danger flex-1"
              >
                {busy === rejecting.id ? "বাতিল হচ্ছে…" : "পেমেন্ট বাতিল করুন"}
              </button>
              <button type="button" onClick={() => setRejecting(null)} className="btn-ghost">
                ফিরে যান
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* ── delete confirm dialog ──────────────────────────────────── */}
      {deleting ? (
        <div className="fixed inset-0 z-[70] grid place-items-end bg-black/45 p-0 backdrop-blur-sm sm:place-items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-xl border border-white/80 bg-neu-surface p-4 shadow-neu animate-pop sm:rounded-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-red-700">সাবস্ক্রিপশন স্থায়ীভাবে মুছবেন?</h2>
                <p className="mt-0.5 font-mono text-[11px] text-neu-muted">
                  {deleting.sub_no} · {deleting.plan_name_bn}
                </p>
              </div>
              <button type="button" onClick={() => setDeleting(null)} className="neu-icon-btn" aria-label="বন্ধ">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] leading-relaxed text-red-800">
              এই সারিটি ও এর সাথে যুক্ত TrxID ক্লেইম স্থায়ীভাবে মুছে যাবে। (অডিট লগে সম্পূর্ণ ব্যাকআপ সংরক্ষিত থাকবে।)
            </p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={busy === deleting.id}
                onClick={() => void confirmDelete()}
                className="btn-danger flex-1"
              >
                {busy === deleting.id ? "মুছে ফেলা হচ্ছে…" : "হ্যাঁ, মুছে ফেলুন"}
              </button>
              <button type="button" onClick={() => setDeleting(null)} className="btn-ghost">
                ফিরে যান
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
