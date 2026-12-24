import type { Metadata } from "next";
import Link from "next/link";
import { Repeat } from "lucide-react";
import { currentUser } from "@/lib/api";
import { DbUnavailable } from "@/components/account/db-unavailable";
import { db, isDbConfigured } from "@/lib/db";
import { formatDateBn, money } from "@/lib/format";
import { EmptyState } from "@/components/ui";
import { SubscriptionControls } from "@/components/subscription-controls";
import type { Subscription } from "@/lib/types";

export const dynamic = "force-dynamic";

/* Private surface — keep it out of the index and out of snippets. */
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};


const freqLabels: Record<string, string> = {
  weekly: "সাপ্তাহিক",
  biweekly: "পাক্ষিক",
  monthly: "মাসিক",
};

export default async function SubscriptionsPage() {
  /* No database → do not crash; the panel explains why. */
  if (!isDbConfigured()) return <DbUnavailable />;

  const user = await currentUser();
  if (!user) return null;

  const { data } = await db()
    .from("subscriptions")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const subs = (data ?? []) as unknown as Subscription[];

  if (!subs.length) {
    return (
      <EmptyState
          icon={<Repeat className="h-6 w-6" strokeWidth={1.75} aria-hidden />}
        title="কোনো সাবস্ক্রিপশন নেই"
        body="ফ্যামিলি প্যাকেজ নিলে প্রতি সপ্তাহে তাজা বাজার স্বয়ংক্রিয়ভাবে পৌঁছে যাবে।"
        action={<Link href="/subscription" className="btn-primary">প্যাকেজ দেখুন</Link>}
      />
    );
  }

  return (
    <div className="space-y-3">
      {subs.map((sub) => (
        <article key={sub.id} className="card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[14px] font-bold">{sub.package_name}</p>
              <p className="font-mono text-[10.5px] text-sand-100/60">{sub.sub_no}</p>
            </div>
            <span
              className={`badge ${
                sub.status === "pending"
                  ? "bg-sky-500/15 text-sky-300"
                  : sub.status === "active"
                  ? "bg-leaf-600/20 text-leaf-700"
                  : sub.status === "paused"
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-red-500/15 text-red-300"
              }`}
            >
              {sub.status === "pending"
                ? "পেমেন্টের অপেক্ষায়"
                : sub.status === "active"
                ? "সক্রিয়"
                : sub.status === "paused"
                ? "পজ করা"
                : "বাতিল"}
            </span>
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-4">
            <div>
              <dt className="text-[10.5px] uppercase tracking-wider text-sand-100/60">সদস্য</dt>
              <dd className="font-medium">{sub.members} জন</dd>
            </div>
            <div>
              <dt className="text-[10.5px] uppercase tracking-wider text-sand-100/60">ফ্রিকোয়েন্সি</dt>
              <dd className="font-medium">{freqLabels[sub.frequency]}</dd>
            </div>
            <div>
              <dt className="text-[10.5px] uppercase tracking-wider text-sand-100/60">শুরু</dt>
              <dd className="font-medium">{formatDateBn(sub.start_date)}</dd>
            </div>
            <div>
              <dt className="text-[10.5px] uppercase tracking-wider text-sand-100/60">মাসিক পেমেন্ট</dt>
              <dd className="font-bold text-leaf-200">{money(Number(sub.price_monthly), true)}</dd>
            </div>
          </dl>

          <p className="mt-2.5 text-[11.5px] text-sand-100/60">
            {sub.address}, {sub.upazila}, {sub.district}
          </p>

          {sub.status === "pending" ? (
            sub.payment_ref ? (
              <p className="mt-3 border-t border-white/[0.06] pt-3 text-[12px] text-sand-100/60">
                পেমেন্ট তথ্য পাঠানো হয়েছে (TrxID: <span className="font-mono">{sub.payment_ref}</span>) —
                অ্যাডমিন যাচাইয়ের পর সাবস্ক্রিপশন চালু হবে।
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                <p className="text-[12px] text-sand-100/60">
                  পেমেন্ট ছাড়া সাবস্ক্রিপশন চালু হবে না — এখনই পেমেন্ট করুন, অ্যাডমিন যাচাইয়ের পর চালু হবে।
                </p>
                {sub.payment_method ? (
                  <Link
                    href={`/subscription-payment?sub=${encodeURIComponent(sub.sub_no)}&method=${encodeURIComponent(sub.payment_method)}`}
                    className="btn-primary shrink-0"
                  >
                    পেমেন্ট করতে যান
                  </Link>
                ) : (
                  <Link href="/subscription" className="btn-primary shrink-0">
                    পেমেন্ট মাধ্যম বেছে নিন
                  </Link>
                )}
              </div>
            )
          ) : sub.status !== "cancelled" ? (
            <SubscriptionControls subNo={sub.sub_no} status={sub.status} />
          ) : null}
        </article>
      ))}
    </div>
  );
}
