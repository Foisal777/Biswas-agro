"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  MessageCircle,
  Phone,
  ShieldCheck,
  ShoppingBag,
  XCircle,
} from "lucide-react";
import { money, toBn } from "@/lib/format";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import type { PaymentMethodRow } from "@/lib/types";

/* ==========================================================================
   PaymentGateway — official bKash / Nagad / Rocket / Upay / SSLCommerz style
   --------------------------------------------------------------------------
   Sub-step 1: Our receiving number (copyable) + Sender Number + Amount Sent
   Sub-step 2: Summary strip + Transaction ID (TrxID) → Submit
   Processing: Animated verification screen + live 10s polling against
               /api/payments/status + freedom to leave anytime
   Success / Failed: Switches immediately when admin verifies in /foisal/orders
   ========================================================================== */

type BrandTheme = {
  primary: string;
  gradient: string;
  accentText: string;
  badgeBg: string;
  shortLabel: string;
};

function getBrandTheme(code: string): BrandTheme {
  const key = code.toLowerCase();
  if (key.includes("bkash")) {
    return {
      primary: "#E2136E",
      gradient: "linear-gradient(145deg, #E2136E 0%, #C70E5E 55%, #A30A4D 100%)",
      accentText: "#E2136E",
      badgeBg: "bg-[#E2136E]",
      shortLabel: "bKash Payment",
    };
  }
  if (key.includes("nagad")) {
    return {
      primary: "#ED1C24",
      gradient: "linear-gradient(145deg, #F26722 0%, #E04B1B 55%, #C43218 100%)",
      accentText: "#E04B1B",
      badgeBg: "bg-[#F26722]",
      shortLabel: "Nagad Payment",
    };
  }
  if (key.includes("rocket")) {
    return {
      primary: "#8C3494",
      gradient: "linear-gradient(145deg, #9C3BA6 0%, #8C3494 55%, #6A2171 100%)",
      accentText: "#8C3494",
      badgeBg: "bg-[#8C3494]",
      shortLabel: "Rocket Payment",
    };
  }
  if (key.includes("upay")) {
    return {
      primary: "#0066B2",
      gradient: "linear-gradient(145deg, #0077CC 0%, #0066B2 55%, #004C8C 100%)",
      accentText: "#0066B2",
      badgeBg: "bg-[#0066B2]",
      shortLabel: "Upay Payment",
    };
  }
  if (key.includes("bank") || key.includes("ssl")) {
    return {
      primary: "#1C1917",
      gradient: "linear-gradient(145deg, #292524 0%, #1C1917 65%, #141210 100%)",
      accentText: "#1C1917",
      badgeBg: "bg-forest-900",
      shortLabel: "Secure Payment",
    };
  }
  return {
    primary: "#C2410C",
    gradient: "linear-gradient(145deg, #C2410C 0%, #9A3412 58%, #1C1917 100%)",
    accentText: "#C2410C",
    badgeBg: "bg-forest-700",
    shortLabel: "Mobile Payment",
  };
}

function parsePaymentRef(ref: string | null | undefined): { trx: string; sender: string } {
  if (!ref) return { trx: "", sender: "" };
  const parts = ref.split("|").map((p) => p.trim());
  return { trx: parts[0] ?? "", sender: parts[1] ?? "" };
}

type Props = {
  method: PaymentMethodRow;
  orderNo?: string;
  subNo?: string;
  preorderNo?: string;
  amount: number | null;
  grossAmount?: number | null;
  paidByWallet: number;
  discountAmount?: number;
  couponCode?: string | null;
  initialPhone?: string;
  initialPaymentStatus: string;
  initialPaymentRef?: string | null;
  canPoll: boolean;
  trackHref: string;
  helpline?: string | null;
  whatsapp?: string | null;
  initialRejectCount?: number;
  initialMaxAttempts?: number;
  initialRejectReason?: string | null;
  helpNoteBn?: string;
  helpNoteEn?: string;
};

export function PaymentGateway({
  method,
  orderNo,
  subNo,
  preorderNo,
  amount,
  grossAmount = null,
  paidByWallet,
  discountAmount = 0,
  couponCode = null,
  initialPhone = "",
  initialPaymentStatus,
  initialPaymentRef,
  canPoll,
  trackHref,
  helpline,
  whatsapp,
  initialRejectCount = 0,
  initialMaxAttempts = 3,
  initialRejectReason = null,
  helpNoteBn,
  helpNoteEn,
}: Props) {
  const { t, isBn } = useLocale();
  const toast = useToast();
  const theme = getBrandTheme(method.code);

  const parsedRef = parsePaymentRef(initialPaymentRef);
  const [rejectCount, setRejectCount] = useState(initialRejectCount);
  const [maxAttempts, setMaxAttempts] = useState(Math.max(1, initialMaxAttempts));
  const [rejectReason, setRejectReason] = useState<string | null>(initialRejectReason);
  const [wasRejected, setWasRejected] = useState(initialPaymentStatus === "failed");

  const [phase, setPhase] = useState<"step1" | "step2" | "processing" | "paid" | "failed">(() => {
    if (initialPaymentStatus === "paid" || initialPaymentStatus === "active") return "paid";
    if (initialPaymentStatus === "failed" || initialPaymentStatus === "cancelled") {
      return initialRejectCount >= Math.max(1, initialMaxAttempts) || initialPaymentStatus === "cancelled"
        ? "failed"
        : "step1";
    }
    if (initialPaymentRef) return "processing";
    return "step1";
  });

  const remainingAttempts = Math.max(0, maxAttempts - rejectCount);
  const helplineDigits = (helpline || "").replace(/[^\d+]/g, "");
  const waDigits = (whatsapp || helpline || "").replace(/[^\d]/g, "");
  const helpNote = isBn
    ? helpNoteBn || "সঠিক Sender Number ও TrxID দেখে আবার জমা দিন। কোনো সমস্যা হলে আমাদের হেল্পলাইনে কল বা মেসেজ করুন।"
    : helpNoteEn || "Double-check your Sender Number and TrxID before resubmitting. Contact our helpline if you need assistance.";

  const [sender, setSender] = useState(parsedRef.sender || initialPhone);
  const [sentAmount, setSentAmount] = useState(amount != null ? String(Math.round(amount * 100) / 100) : "");
  const [trxId, setTrxId] = useState(parsedRef.trx);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  const refLabel = orderNo
    ? `${orderNo}`
    : preorderNo
      ? `${preorderNo}`
      : subNo
        ? `${subNo}`
        : "—";
  const number = method.account_number ?? "";
  const accountLabel =
    method.account_type || method.account_name || method.bank_name || (isBn ? method.name_bn : method.name_en || method.name_bn);

  /* Live poll while in Processing so approval flips automatically to Successful */
  useEffect(() => {
    if (phase !== "processing" || !canPoll || (!orderNo && !subNo && !preorderNo)) return;
    let alive = true;
    const poll = async () => {
      try {
        const params = new URLSearchParams();
        if (orderNo) params.set("order", orderNo);
        if (subNo) params.set("sub", subNo);
        if (preorderNo) params.set("preorder", preorderNo);
        if (sender.trim()) params.set("phone", sender.trim());
        const res = await fetch(`/api/payments/status?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as {
          data?: {
            payment_status?: string;
            order_status?: string;
            reject_count?: number;
            max_attempts?: number;
            reject_reason?: string | null;
            locked?: boolean;
          };
        };
        const st = json.data?.payment_status;
        if (!alive || !st) return;
        if (typeof json.data?.reject_count === "number") setRejectCount(json.data.reject_count);
        if (typeof json.data?.max_attempts === "number" && json.data.max_attempts > 0) {
          setMaxAttempts(json.data.max_attempts);
        }
        if (json.data?.reject_reason !== undefined) setRejectReason(json.data.reject_reason);

        if (st === "paid" || st === "active") {
          setPhase("paid");
          setWasRejected(false);
          toast.success(t("পেমেন্ট সফল হয়েছে!", "Payment successful!"));
        } else if (st === "failed" || st === "cancelled" || json.data?.order_status === "cancelled") {
          setWasRejected(true);
          if (json.data?.locked || st === "cancelled" || json.data?.order_status === "cancelled") {
            setPhase("failed");
          } else {
            setPhase("step1");
            toast.error(
              t("পেমেন্ট তথ্য মেলেনি — আবার চেষ্টা করুন", "Payment details didn't match — retry"),
              json.data?.reject_reason || undefined
            );
          }
        }
      } catch {
        /* transient network blip — retry on next tick */
      }
    };
    const timer = window.setInterval(poll, 10_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [phase, canPoll, orderNo, subNo, preorderNo, sender, t, toast]);

  async function copyNumber() {
    if (!number) return;
    try {
      await navigator.clipboard.writeText(number);
      setCopied(true);
      toast.success(t("নম্বর কপি হয়েছে", "Number copied"), number);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(t("কপি করা যায়নি", "Could not copy"));
    }
  }

  function goToStep2(e: React.FormEvent) {
    e.preventDefault();
    const cleanedSender = sender.replace(/[^\d+]/g, "");
    if (cleanedSender.length < 10) {
      toast.error(
        t("সঠিক মোবাইল নম্বর দিন", "Enter a valid mobile number"),
        t("যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন (যেমন 01XXXXXXXXX)", "Enter the account number you sent money from")
      );
      return;
    }
    const numAmount = Number(sentAmount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      toast.error(t("সঠিক টাকার পরিমাণ দিন", "Enter a valid amount"));
      return;
    }
    setPhase("step2");
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    const cleanedTrx = trxId.trim().toUpperCase();
    if (method.requires_trx && cleanedTrx.length < 4) {
      toast.error(t("সঠিক TrxID দিন", "Enter a valid TrxID"));
      return;
    }
    setSubmitting(true);
    try {
      const numAmount = Number(sentAmount);
      const res = await fetch("/api/payments/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_no: orderNo ?? undefined,
          sub_no: subNo ?? undefined,
          preorder_no: preorderNo ?? undefined,
          trx_id: cleanedTrx || "MANUAL",
          sender_number: sender.trim() || undefined,
          amount: Number.isFinite(numAmount) && numAmount > 0 ? numAmount : undefined,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok) {
        if (res.status === 423) {
          setRejectCount(maxAttempts);
          setWasRejected(true);
          setPhase("failed");
        }
        throw new Error(json.message ?? t("জমা দেওয়া যায়নি", "Submission failed"));
      }
      setTrxId(cleanedTrx);
      setWasRejected(false);
      setPhase("processing");
      toast.success(
        t("পেমেন্ট তথ্য জমা হয়েছে", "Payment submitted"),
        t("অ্যাডমিন যাচাই করে অনুমোদন দেবেন", "Admin will verify and approve shortly")
      );
    } catch (err) {
      toast.error(t("জমা দেওয়া যায়নি", "Could not submit"), (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[440px]">
      {/* Authentic Gateway Modal Shell */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-15px_rgba(15,23,42,0.28)] ring-1 ring-black/10">
        {/* Top White Logo Bar (official bKash/SSLCommerz vibe) */}
        <div
          className="flex flex-col items-center justify-center px-6 py-4"
          style={{ borderBottom: `3px solid ${theme.primary}` }}
        >
          <div className="flex items-center justify-center gap-2.5 rounded-xl border px-4 py-2" style={{ borderColor: `${theme.primary}45` }}>
            {method.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={method.logo_url} alt={method.name_en || method.name_bn} className="h-8 w-8 object-contain" />
            ) : (
              <span
                className="grid h-8 w-8 place-items-center rounded-lg text-[13px] font-black text-white"
                style={{ backgroundColor: theme.primary }}
              >
                {(method.name_en || method.name_bn).slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="text-[19px] font-extrabold tracking-tight" style={{ color: theme.accentText }}>
              {isBn ? method.name_bn : theme.shortLabel}
            </span>
          </div>
        </div>

        {/* Merchant + Invoice + Amount strip */}
        <div className="flex items-center justify-between gap-3 bg-white px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-neutral-200 bg-neutral-50">
              <ShoppingBag className="h-4.5 w-4.5 text-amber-700" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-bold text-neutral-900">
                {t("বিশ্বাস এগ্রো", "Bishwas Agro")}
              </p>
              <p className="truncate font-mono text-[11px] text-neutral-500">
                {t("ইনভয়েস:", "Invoice:")} {refLabel}
              </p>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[10.5px] font-semibold text-neutral-500">
              {paidByWallet > 0 || discountAmount > 0
                ? t("পরিশোধযোগ্য (কর্তনের পর)", "Payable after deductions")
                : t("পরিশোধযোগ্য", "Amount due")}
            </p>
            <p className="mt-0.5 text-[20px] font-extrabold leading-none text-neutral-900">
              {amount != null ? money(amount, isBn) : "—"}
            </p>
            {grossAmount != null && (paidByWallet > 0 || discountAmount > 0) ? (
              <p className="mt-1 text-[10px] font-medium text-neutral-500">
                {t(`মোট ${money(grossAmount, true)}`, `Total ${money(grossAmount, false)}`)}
                {discountAmount > 0
                  ? t(
                      ` · ছাড়${couponCode ? ` (${couponCode})` : ""} −${money(discountAmount, true)}`,
                      ` · Discount${couponCode ? ` (${couponCode})` : ""} −${money(discountAmount, false)}`
                    )
                  : ""}
                {paidByWallet > 0
                  ? t(` · ওয়ালেট −${money(paidByWallet, true)}`, ` · Wallet −${money(paidByWallet, false)}`)
                  : ""}
              </p>
            ) : null}
          </div>
        </div>

        {/* ── PHASE: PAID / SUCCESSFUL ─────────────────────────────────────── */}
        {phase === "paid" ? (
          <div className="px-6 py-8 text-center" style={{ background: "linear-gradient(155deg, #292524 0%, #1C1917 100%)" }}>
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white text-[#c2410c] shadow-lg">
              <CheckCircle2 className="h-9 w-9" />
            </span>
            <h2 className="mt-4 text-[20px] font-extrabold text-white">
              {t("পেমেন্ট সফল হয়েছে!", "Payment Successful!")}
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#faf7f2]">
              {t(
                "অ্যাডমিন আপনার পেমেন্ট যাচাই করে অনুমোদন দিয়েছেন। আপনার অর্ডার প্রসেস করা হচ্ছে।",
                "Your payment has been verified and approved. Your order is now being processed."
              )}
            </p>
            <div className="mt-5 space-y-1.5 rounded-xl bg-white/15 p-3.5 text-left text-[12px] text-white backdrop-blur-sm">
              <div className="flex justify-between gap-2">
                <span className="text-[#e7dfd3]">{t("ইনভয়েস", "Invoice")}</span>
                <span className="font-mono font-bold">{refLabel}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#e7dfd3]">{t("পরিমাণ", "Amount")}</span>
                <span className="font-bold">{amount != null ? money(amount, isBn) : "—"}</span>
              </div>
              {trxId ? (
                <div className="flex justify-between gap-2">
                  <span className="text-[#e7dfd3]">TrxID</span>
                  <span className="font-mono font-bold">{trxId}</span>
                </div>
              ) : null}
            </div>
            <div className="mt-5 flex flex-col gap-2">
              <Link
                href={trackHref}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-3 text-[13px] font-bold text-[#1c1917] shadow transition hover:bg-[#fceee6]"
              >
                <BadgeCheck className="h-4 w-4" />
                {t("অর্ডার ট্র্যাক করুন", "Track Order")}
              </Link>
              <Link
                href="/products"
                className="w-full rounded-xl border border-white/35 px-4 py-2.5 text-[12.5px] font-semibold text-white transition hover:bg-white/10"
              >
                {t("আরও কেনাকাটা করুন", "Continue Shopping")}
              </Link>
            </div>
          </div>
        ) : phase === "failed" ? (
          /* ── PHASE: LOCKED / MAX RETRIES REACHED ────────────────────────── */
          <div className="px-6 py-8 text-center" style={{ background: "linear-gradient(155deg, #DC2626 0%, #991B1B 100%)" }}>
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white text-red-600 shadow-lg">
              <XCircle className="h-9 w-9" />
            </span>
            <h2 className="mt-4 text-[19px] font-extrabold text-white">
              {rejectCount >= maxAttempts
                ? t(
                    `সর্বোচ্চ ভুল চেষ্টা শেষ (${toBn(rejectCount)}/${toBn(maxAttempts)})`,
                    `Maximum attempts reached (${rejectCount}/${maxAttempts})`
                  )
                : t("পেমেন্ট যাচাই হয়নি", "Payment Verification Failed")}
            </h2>
            {rejectReason ? (
              <p className="mt-2 rounded-lg bg-white/15 px-3 py-2 text-[12px] font-medium text-white">
                {t(`কারণ: ${rejectReason}`, `Reason: ${rejectReason}`)}
              </p>
            ) : null}
            <p className="mt-2 text-[12px] leading-relaxed text-red-50">{helpNote}</p>
            <div className="mt-5 flex flex-col gap-2">
              {helplineDigits ? (
                <a
                  href={`tel:${helplineDigits}`}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-[13px] font-bold text-red-800 shadow transition hover:bg-red-50"
                >
                  <Phone className="h-4 w-4" />
                  {t(`হেল্পলাইনে কল করুন (${helpline})`, `Call Helpline (${helpline})`)}
                </a>
              ) : null}
              {waDigits ? (
                <a
                  href={`https://wa.me/${waDigits}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#c2410c] px-4 py-2.5 text-[12.5px] font-bold text-white shadow transition hover:bg-[#9a3412]"
                >
                  <MessageCircle className="h-4 w-4" />
                  {t("WhatsApp-এ কথা বলুন", "Chat on WhatsApp")}
                </a>
              ) : null}
              <Link
                href="/contact"
                className="w-full rounded-xl border border-white/35 px-4 py-2.5 text-[12.5px] font-semibold text-white transition hover:bg-white/10"
              >
                {t("সাপোর্টে মেসেজ করুন", "Contact Support")}
              </Link>
              <Link
                href={trackHref}
                className="w-full rounded-xl px-4 py-2 text-[12px] font-medium text-white/90 underline underline-offset-2 hover:text-white"
              >
                {t("অর্ডার দেখুন", "View Order")}
              </Link>
            </div>
          </div>
        ) : phase === "processing" ? (
          /* ── PHASE: PROCESSING (Awaiting Admin Verification) ─────────────── */
          <div className="px-6 py-7 text-center text-white" style={{ background: theme.gradient }}>
            <span className="relative mx-auto grid h-16 w-16 place-items-center rounded-full bg-white/20 ring-4 ring-white/25">
              <Clock className="h-8 w-8 animate-pulse text-white" />
            </span>
            <h2 className="mt-4 text-[19px] font-extrabold">
              {t("পেমেন্ট যাচাই চলছে (Processing)…", "Payment Processing…")}
            </h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-white/90">
              {t(
                "আপনার পেমেন্ট তথ্য জমা হয়েছে। অ্যাডমিন যাচাই করে অনুমোদন দিলে এখানে সাথে সাথে Successful দেখাবে এবং আপনি নোটিফিকেশন পাবেন।",
                "Your payment details have been submitted. Once our admin approves it, this page updates to Successful and you'll receive a notification."
              )}
            </p>

            <div className="mt-5 space-y-2 rounded-xl bg-white/15 p-3.5 text-left text-[12px] backdrop-blur-sm">
              <div className="flex justify-between gap-2">
                <span className="text-white/80">{t("মাধ্যম", "Method")}</span>
                <span className="font-bold">{isBn ? method.name_bn : method.name_en || method.name_bn}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-white/80">{t("আপনার নম্বর", "Your Number")}</span>
                <span className="font-mono font-bold">{sender || "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-white/80">{t("পাঠানো পরিমাণ", "Amount")}</span>
                <span className="font-bold">{money(Number(sentAmount) || amount || 0, isBn)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-white/80">TrxID</span>
                <span className="font-mono font-bold">{trxId || "—"}</span>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2">
              <Link
                href={orderNo ? "/account/orders" : preorderNo ? trackHref : "/account"}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-3 text-[13px] font-extrabold shadow transition hover:opacity-95"
                style={{ color: theme.primary }}
              >
                {t("এখান থেকে বের হয়ে যান · অর্ডার দেখুন", "Leave & View Orders")}
              </Link>
              <Link
                href={trackHref}
                className="w-full rounded-xl border border-white/35 px-4 py-2.5 text-[12px] font-semibold text-white transition hover:bg-white/10"
              >
                {t("অর্ডার ট্র্যাক করুন", "Track This Order")}
              </Link>
            </div>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[10.5px] text-white/80">
              <Loader2 className="h-3 w-3 animate-spin" />
              {t("চাইলে এই পেজ থেকে বের হয়ে যেতে পারেন — অনুমোদন হলে নোটিফিকেশন পাবেন", "Safe to leave anytime — we'll notify you on approval")}
            </p>
          </div>
        ) : (
          /* ── PHASES: STEP 1 & STEP 2 (Boxed SSLCommerz / bKash Flow) ────── */
          <form onSubmit={phase === "step1" ? goToStep2 : submitPayment}>
            <div className="space-y-4 px-5 py-5 text-white sm:px-6" style={{ background: theme.gradient }}>
              {/* Wrong-details retry banner */}
              {wasRejected && rejectCount > 0 && rejectCount < maxAttempts ? (
                <div className="rounded-xl border border-amber-200/70 bg-amber-50 p-3.5 text-left text-amber-950 shadow-md">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed">
                      <p className="font-extrabold">
                        {t(
                          `আগের পেমেন্ট তথ্য মেলেনি — আবার জমা দিন (চেষ্টা ${toBn(rejectCount)}/${toBn(maxAttempts)} · বাকি ${toBn(remainingAttempts)} বার)`,
                          `Previous details didn't match — retry (${rejectCount}/${maxAttempts} · ${remainingAttempts} left)`
                        )}
                      </p>
                      {rejectReason ? (
                        <p className="mt-0.5 font-semibold text-amber-900">
                          {t(`কারণ: ${rejectReason}`, `Reason: ${rejectReason}`)}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[11px] text-amber-800">{helpNote}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {helplineDigits ? (
                          <a
                            href={`tel:${helplineDigits}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1 text-[10.5px] font-bold text-white"
                          >
                            <Phone className="h-3 w-3" /> {t("হেল্পলাইন", "Helpline")}
                          </a>
                        ) : null}
                        {waDigits ? (
                          <a
                            href={`https://wa.me/${waDigits}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-[#c2410c] px-2.5 py-1 text-[10.5px] font-bold text-white"
                          >
                            <MessageCircle className="h-3 w-3" /> WhatsApp
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Step progress indicator */}
              <div className="flex items-center justify-center gap-2 text-[11px] font-semibold text-white/90">
                <span className={`rounded-full px-2.5 py-0.5 ${phase === "step1" ? "bg-white text-neutral-900" : "bg-white/25 text-white"}`}>
                  {t("১. নম্বর ও পরিমাণ", "1. Number & Amount")}
                </span>
                <span className="h-px w-4 bg-white/40" />
                <span className={`rounded-full px-2.5 py-0.5 ${phase === "step2" ? "bg-white text-neutral-900" : "bg-white/25 text-white"}`}>
                  {t("২. TrxID জমা", "2. TrxID")}
                </span>
              </div>

              {/* Our Payment Number Box (always visible at top!) */}
              {number ? (
                <div className="rounded-xl border border-white/25 bg-black/15 p-3.5 text-center backdrop-blur-sm">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider text-white/85">
                    {t("আমাদের পেমেন্ট নম্বর", "Our Payment Number")} · {accountLabel}
                  </p>
                  <div className="mt-1.5 flex items-center justify-center gap-2">
                    <span className="font-mono text-[20px] font-extrabold tracking-wider text-white sm:text-[22px]">
                      {number}
                    </span>
                    <button
                      type="button"
                      onClick={copyNumber}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold shadow transition hover:bg-neutral-100 active:scale-95"
                      style={{ color: theme.primary }}
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? t("কপি!", "Copied!") : t("কপি", "Copy")}
                    </button>
                  </div>
                  {method.instruction_bn ? (
                    <button
                      type="button"
                      onClick={() => setShowInstructions((v) => !v)}
                      className="mt-2 text-[11px] font-semibold underline underline-offset-2 text-white/90 hover:text-white"
                    >
                      {showInstructions
                        ? t("নির্দেশনা লুকান", "Hide instructions")
                        : t("কীভাবে টাকা পাঠাবেন? দেখুন", "How to send money?")}
                    </button>
                  ) : null}
                  {showInstructions && method.instruction_bn ? (
                    <ol className="mt-2 space-y-1 rounded-lg bg-black/20 p-2.5 text-left text-[11px] leading-relaxed text-white/95">
                      {method.instruction_bn
                        .split(/(?:\n|；|;)\s*/)
                        .filter((s) => s.trim())
                        .map((line, i) => (
                          <li key={i}>
                            {i + 1}. {line.replace(/^\d+[.、]\s*/, "")}
                          </li>
                        ))}
                    </ol>
                  ) : null}
                </div>
              ) : null}

              {phase === "step1" ? (
                /* ── SUB-STEP 1: Sender Number + Amount ──────────────────── */
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="gw-sender"
                      className="mb-1.5 block text-center text-[12.5px] font-bold text-white"
                    >
                      {t(
                        `আপনি যে ${method.name_bn} নম্বর থেকে টাকা পাঠিয়েছেন`,
                        `Your ${method.name_en || method.name_bn} Account Number`
                      )}
                    </label>
                    <input
                      id="gw-sender"
                      type="tel"
                      value={sender}
                      onChange={(e) => setSender(e.target.value)}
                      placeholder="e.g 01XXXXXXXXX"
                      autoComplete="tel"
                      required
                      className="w-full rounded-lg border-0 bg-white px-4 py-3 text-center font-mono text-[15px] font-semibold text-neutral-900 placeholder:text-neutral-400 shadow-inner focus:outline-none focus:ring-2 focus:ring-white/70"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="gw-amount"
                      className="mb-1.5 block text-center text-[12.5px] font-bold text-white"
                    >
                      {t("পাঠানো টাকার পরিমাণ (৳)", "Amount Sent (৳)")}
                    </label>
                    <input
                      id="gw-amount"
                      type="number"
                      step="any"
                      min="1"
                      value={sentAmount}
                      onChange={(e) => setSentAmount(e.target.value)}
                      placeholder="e.g 1085"
                      required
                      className="w-full rounded-lg border-0 bg-white px-4 py-3 text-center font-mono text-[16px] font-extrabold text-neutral-900 placeholder:text-neutral-400 shadow-inner focus:outline-none focus:ring-2 focus:ring-white/70"
                    />
                  </div>

                  <p className="pt-1 text-center text-[10.5px] text-white/85">
                    {t(
                      "পরবর্তী ধাপে ক্লিক করে ট্রানজেকশন আইডি (TrxID) জমা দিন।",
                      "Continue to the next step to submit your Transaction ID (TrxID)."
                    )}
                  </p>
                </div>
              ) : (
                /* ── SUB-STEP 2: TrxID Entry ─────────────────────────────── */
                <div className="space-y-3">
                  <div className="rounded-lg bg-white/15 px-3 py-2 text-[11.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-white/80">{t("আপনার নম্বর:", "From:")}</span>
                      <span className="font-mono font-bold">{sender}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-white/80">{t("পাঠানো পরিমাণ:", "Amount:")}</span>
                      <span className="font-bold">{money(Number(sentAmount) || 0, isBn)}</span>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="gw-trx"
                      className="mb-1.5 block text-center text-[12.5px] font-bold text-white"
                    >
                      {t("ট্রানজেকশন আইডি (TrxID) লিখুন", "Enter Transaction ID (TrxID)")}
                    </label>
                    <input
                      id="gw-trx"
                      type="text"
                      value={trxId}
                      onChange={(e) => setTrxId(e.target.value)}
                      placeholder="e.g Q8X2MNP47L"
                      autoComplete="off"
                      autoFocus
                      required={method.requires_trx}
                      className="w-full rounded-lg border-0 bg-white px-4 py-3 text-center font-mono text-[15px] font-bold uppercase tracking-wider text-neutral-900 placeholder:normal-case placeholder:font-normal placeholder:tracking-normal placeholder:text-neutral-400 shadow-inner focus:outline-none focus:ring-2 focus:ring-white/70"
                    />
                    <p className="mt-1.5 text-center text-[10.5px] text-white/85">
                      {t(
                        "টাকা পাঠানোর পর SMS/অ্যাপে প্রাপ্ত TrxID বসিয়ে Confirm করুন।",
                        "Copy the TrxID from your payment SMS/app and click Confirm."
                      )}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Split Bar — exact bKash/SSLCommerz CLOSE | CONFIRM look */}
            <div className="grid grid-cols-2 divide-x divide-neutral-300 border-t border-neutral-200 bg-neutral-200/90 text-[13px] font-bold uppercase tracking-wide">
              {phase === "step1" ? (
                <Link
                  href={trackHref}
                  className="flex items-center justify-center py-3.5 text-neutral-600 transition hover:bg-neutral-300/70"
                >
                  {t("CLOSE / পরে দেব", "CLOSE")}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => setPhase("step1")}
                  className="flex items-center justify-center gap-1 py-3.5 text-neutral-600 transition hover:bg-neutral-300/70"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {t("পেছনে", "BACK")}
                </button>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex items-center justify-center gap-1.5 bg-neutral-100 py-3.5 transition hover:bg-white disabled:opacity-60"
                style={{ color: theme.primary }}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("যাচাই…", "Sending…")}
                  </>
                ) : phase === "step1" ? (
                  t("NEXT →", "NEXT →")
                ) : (
                  t("CONFIRM", "CONFIRM")
                )}
              </button>
            </div>
          </form>
        )}

        {/* Helpline Footer Strip */}
        <div className="flex items-center justify-between gap-2 border-t border-neutral-100 bg-white px-5 py-2.5 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1 text-neutral-500">
            <ShieldCheck className="h-3.5 w-3.5 text-[#c2410c]" />
            {t("নিরাপদ পেমেন্ট", "Verified Checkout")}
          </span>
          <a
            href={`tel:${(helpline || "16247").replace(/[^\d+]/g, "")}`}
            className="inline-flex items-center gap-1.5 hover:underline"
            style={{ color: theme.primary }}
          >
            <span
              className="grid h-5 w-5 place-items-center rounded-full text-white"
              style={{ backgroundColor: theme.primary }}
            >
              <Phone className="h-3 w-3" />
            </span>
            {helpline || "16247"}
          </a>
        </div>
      </div>
    </div>
  );
}
