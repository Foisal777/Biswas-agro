"use client";

import { useState } from "react";
import { CheckCircle2, Copy, Loader2, Send, ShieldCheck } from "lucide-react";
import { useToast } from "@/lib/toast";
import { money } from "@/lib/format";
import type { PaymentMethodRow } from "@/lib/types";

/* TrxID entry for a monthly food-subscription request. The customer sends the
   first month's payment to the receiving number shown here, then reports the
   TrxID. Nothing activates the plan — an admin verifies the TrxID from the
   /foisal/subscriptions queue first. */
export function SubscriptionPaymentForm({
  subNo,
  method,
  amount,
}: {
  subNo: string;
  method: PaymentMethodRow;
  amount: number;
}) {
  const toast = useToast();
  const [trxId, setTrxId] = useState("");
  const [sender, setSender] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const accountLabel =
    method.kind === "bank"
      ? method.bank_name
        ? `${method.bank_name}${method.branch_name ? ` · ${method.branch_name}` : ""}`
        : "ব্যাংক অ্যাকাউন্ট"
      : method.account_type === "personal"
        ? "পার্সোনাল নম্বর"
        : method.account_type === "merchant"
          ? "মার্চেন্ট নম্বর"
          : "নম্বর";

  async function copyNumber() {
    if (!method.account_number) return;
    try {
      await navigator.clipboard.writeText(method.account_number);
      toast.success("নম্বর কপি হয়েছে");
    } catch {
      toast.error("কপি করা যায়নি");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (method.requires_trx && trxId.trim().length < 4) {
      toast.error("সঠিক TrxID দিন");
      return;
    }
    if (method.requires_sender && !/^0\d{9,10}$/.test(sender.trim())) {
      toast.error("পাঠানো নম্বর ০ দিয়ে শুরু, ১০-১১ ডিজিট");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/subscriptions/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sub_no: subNo,
          trx_id: trxId.trim(),
          sender_number: sender.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "জমা দেওয়া যায়নি");
      setDone(true);
      toast.success("পেমেন্ট তথ্য জমা হয়েছে", "অ্যাডমিন যাচাই করে চালু করবেন");
    } catch (err) {
      toast.error("জমা দেওয়া যায়নি", (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-black/5">
        <div className="bg-gradient-to-br from-forest-700 to-forest-900 px-6 py-8 text-center text-white">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white/20">
            <CheckCircle2 className="h-8 w-8" />
          </span>
          <h2 className="mt-4 text-xl font-bold">পেমেন্ট তথ্য জমা হয়েছে</h2>
          <p className="mt-1.5 text-[13px] text-white/85">
            {subNo} · {money(amount, true)} · {method.name_bn}
          </p>
        </div>
        <div className="p-5">
          <p className="flex items-center justify-center gap-1.5 text-[12.5px] text-neutral-600">
            <ShieldCheck className="h-4 w-4 text-forest-700" />
            অ্যাডমিন TrxID যাচাইয়ের পর সাবস্ক্রিপশন চালু করবেন।
          </p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-black/5">
      <div className="bg-gradient-to-br from-forest-700 to-forest-900 px-6 py-6 text-white">
        <h2 className="text-lg font-bold">{method.name_bn} দিয়ে পেমেন্ট করুন</h2>
        <p className="mt-1 text-[13px] text-white/85">
          নিচের নম্বরে {money(amount, true)} পাঠান, তারপর TrxID দিন।
        </p>
        <div className="mt-4 flex items-center justify-between rounded-xl bg-white/10 px-4 py-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-white/70">{accountLabel}</p>
            <p className="font-mono text-lg font-bold">{method.account_number ?? "—"}</p>
            {method.account_name ? <p className="text-[12px] text-white/80">{method.account_name}</p> : null}
          </div>
          {method.account_number ? (
            <button
              type="button"
              onClick={() => void copyNumber()}
              className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-[12px] font-semibold transition hover:bg-white/25"
            >
              <Copy className="h-3.5 w-3.5" /> কপি
            </button>
          ) : null}
        </div>
      </div>

      <div className="space-y-4 p-5">
        {method.instruction_bn ? (
          <p className="rounded-xl bg-amber-50 px-3.5 py-3 text-[12.5px] leading-relaxed text-amber-900">
            {method.instruction_bn}
          </p>
        ) : null}

        <label className="block">
          <span className="mb-1.5 block text-[12.5px] font-semibold text-neutral-700">
            TrxID / রেফারেন্স নম্বর *
          </span>
          <input
            value={trxId}
            onChange={(e) => setTrxId(e.target.value.toUpperCase())}
            placeholder="যেমন: 9K3X8ABCD"
            autoCapitalize="characters"
            className="w-full rounded-xl border border-neutral-200 px-3.5 py-2.5 font-mono text-[13.5px] outline-none transition focus:border-forest-700 focus:ring-2 focus:ring-forest-700/20"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[12.5px] font-semibold text-neutral-700">
            পাঠানো নম্বর {method.requires_sender ? "*" : ""}
          </span>
          <input
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            placeholder="01712345678"
            inputMode="tel"
            className="w-full rounded-xl border border-neutral-200 px-3.5 py-2.5 text-[13.5px] outline-none transition focus:border-forest-700 focus:ring-2 focus:ring-forest-700/20"
          />
        </label>

        <button
          type="submit"
          disabled={submitting}
          className="btn-primary flex w-full justify-center"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          TrxID জমা দিন
        </button>
        <p className="text-center text-[11.5px] leading-relaxed text-neutral-500">
          TrxID জমা দিলেই সাবস্ক্রিপশন চালু হবে না — অ্যাডমিন যাচাইয়ের পর চালু করবেন।
        </p>
      </div>
    </form>
  );
}
