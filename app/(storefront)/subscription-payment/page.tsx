import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck, CheckCircle2, Clock } from "lucide-react";
import { db } from "@/lib/db";
import { getMethodByCode } from "@/lib/payment-methods";
import { money } from "@/lib/format";
import { SubscriptionPaymentForm } from "@/components/subscription-payment-form";

export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

/* Payment step for a monthly food-subscription request. The customer pays
   the first month through the method they chose, then reports the TrxID.
   The subscription stays `pending` until an admin verifies it. */
export default async function SubscriptionPaymentPage({
  searchParams,
}: {
  searchParams: Promise<{ sub?: string; method?: string }>;
}) {
  const { sub: subNo, method: methodCode } = await searchParams;
  if (!subNo || !methodCode) notFound();

  const [method, sub] = await Promise.all([
    getMethodByCode(methodCode).catch(() => null),
    db()
      .from("subscriptions")
      .select("sub_no, package_name, price_monthly, status, payment_method, payment_ref, payment_sender, payment_submitted_at")
      .eq("sub_no", subNo.toUpperCase())
      .maybeSingle()
      .then((r) => r.data),
  ]);
  if (!method || !sub) notFound();

  const shell = "min-h-[75vh] bg-[#eef2f5]/70 px-3 py-8 sm:px-6 sm:py-12";

  if (sub.status === "active") {
    return (
      <div className={shell}>
        <div className="mx-auto max-w-[460px] overflow-hidden rounded-2xl bg-white text-center shadow-xl ring-1 ring-black/5">
          <div className="bg-gradient-to-br from-forest-700 to-forest-900 px-6 py-8 text-white">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white/20">
              <CheckCircle2 className="h-8 w-8" />
            </span>
            <h1 className="mt-4 text-xl font-bold">সাবস্ক্রিপশন চালু আছে</h1>
            <p className="mt-1.5 text-[13px] text-white/85">{sub.sub_no} · {sub.package_name}</p>
          </div>
          <div className="p-5">
            <Link href="/account/subscriptions" className="btn-primary flex w-full justify-center">
              <BadgeCheck className="h-4 w-4" /> আমার সাবস্ক্রিপশন
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (sub.payment_submitted_at) {
    return (
      <div className={shell}>
        <div className="mx-auto max-w-[460px] overflow-hidden rounded-2xl bg-white text-center shadow-xl ring-1 ring-black/5">
          <div className="bg-gradient-to-br from-forest-700 to-forest-900 px-6 py-8 text-white">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white/20">
              <Clock className="h-8 w-8" />
            </span>
            <h1 className="mt-4 text-xl font-bold">পেমেন্ট যাচাইয়ের অপেক্ষায়</h1>
            <p className="mt-1.5 text-[13px] text-white/85">
              {sub.sub_no} · {sub.package_name}
            </p>
          </div>
          <div className="space-y-2 p-5 text-left text-[13px]">
            <p className="flex justify-between border-b border-neutral-100 py-2">
              <span className="text-neutral-500">TrxID</span>
              <span className="font-mono font-bold">{sub.payment_ref}</span>
            </p>
            {sub.payment_sender ? (
              <p className="flex justify-between border-b border-neutral-100 py-2">
                <span className="text-neutral-500">পাঠানো নম্বর</span>
                <span className="font-bold">{sub.payment_sender}</span>
              </p>
            ) : null}
            <p className="pt-2 text-neutral-600">
              অ্যাডমিন TrxID যাচাইয়ের পর সাবস্ক্রিপশন চালু করবেন। ঠিক থাকলে আর কিছু করতে হবে না।
            </p>
            <Link href="/account/subscriptions" className="btn-primary flex w-full justify-center">
              আমার সাবস্ক্রিপশন
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={shell}>
      <div className="mx-auto max-w-[460px]">
        <p className="mb-4 flex items-center justify-between text-[12px]">
          <Link href="/subscription" className="font-medium text-neutral-600 transition hover:text-forest-900">
            ← ফিরে যান
          </Link>
          <span className="font-mono text-[11px] font-semibold text-neutral-500">
            পেমেন্ট · {sub.sub_no}
          </span>
        </p>
        <div className="mb-4 rounded-xl bg-white px-4 py-3 text-[13px] shadow-sm ring-1 ring-black/5">
          <p className="flex justify-between">
            <span className="text-neutral-500">প্যাকেজ</span>
            <span className="font-bold">{sub.package_name}</span>
          </p>
          <p className="mt-1 flex justify-between">
            <span className="text-neutral-500">প্রথম মাসের পেমেন্ট</span>
            <span className="font-extrabold text-forest-900">{money(Number(sub.price_monthly), true)}</span>
          </p>
        </div>
        <SubscriptionPaymentForm
          subNo={sub.sub_no}
          method={method}
          amount={Number(sub.price_monthly)}
        />
      </div>
    </div>
  );
}
