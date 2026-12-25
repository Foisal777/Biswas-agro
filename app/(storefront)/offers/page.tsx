import type { Metadata } from "next";
import Link from "next/link";
import { Copy, Tag, Truck } from "lucide-react";
import { currentUser } from "@/lib/api";
import { db } from "@/lib/db";
import { money } from "@/lib/format";
import { defaultDeliverySettings, getDeliverySettings } from "@/lib/site-settings";
import type { Coupon } from "@/lib/types";
import { alternatesFor } from "@/lib/seo";

/* Dynamic so each signed-in account immediately stops seeing coupons they
   have already redeemed, while other accounts and guests still see them. */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "অফার ও কুপন কোড",
  description: "বিশ্বাস এগ্রোর চলমান অফার ও কুপন কোড — প্রথম অর্ডারে ছাড়, ফ্রি ডেলিভারি ও সাপ্তাহিক ডিল।",
  alternates: alternatesFor("/offers"),
};

async function loadCoupons(): Promise<Coupon[]> {
  try {
    const { data } = await db()
      .from("coupons")
      .select("*")
      .eq("is_active", true)
      /* `assigned` / `influencer` codes are handed to named accounts.
         Publishing them on the public offers page would defeat the restriction. */
      .eq("audience", "all")
      .order("value", { ascending: false });
    return (data ?? []) as Coupon[];
  } catch {
    return [];
  }
}

async function loadUserRedemptionCounts(userId: string, couponIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!couponIds.length) return counts;
  try {
    const { data } = await db()
      .from("coupon_redemptions")
      .select("coupon_id")
      .eq("user_id", userId)
      .in("coupon_id", couponIds);
    for (const row of data ?? []) {
      counts.set(row.coupon_id, (counts.get(row.coupon_id) ?? 0) + 1);
    }
  } catch {
    /* On transient error, fall back to showing active public coupons; checkout
       still enforces coupon_allows_user() server-side. */
  }
  return counts;
}

export default async function OffersPage() {
  /* An expired, globally exhausted, or already-used (by this account) code
     must not look available. The real gate remains coupon_allows_user() at
     checkout. */
  const now = Date.now();
  const [user, rawCoupons, delivery] = await Promise.all([
    currentUser().catch(() => null),
    loadCoupons(),
    getDeliverySettings().catch(() => defaultDeliverySettings),
  ]);

  const activeCoupons = rawCoupons.filter((c) => {
    if (c.starts_at && new Date(c.starts_at).getTime() > now) return false;
    if (c.expires_at && new Date(c.expires_at).getTime() < now) return false;
    if (c.usage_limit != null && Number(c.used_count ?? 0) >= Number(c.usage_limit)) return false;
    return true;
  });

  const usedByMe = user?.id
    ? await loadUserRedemptionCounts(
        user.id,
        activeCoupons.map((c) => c.id)
      )
    : new Map<string, number>();

  const coupons = activeCoupons.filter((c) => {
    const used = usedByMe.get(c.id) ?? 0;
    const perUserLimit = Math.max(1, Number(c.per_user_limit ?? 1));
    return used < perUserLimit;
  });

  return (
    <div className="container-x py-8 sm:py-12">
      <header className="max-w-2xl">
        <span className="eyebrow mb-3">
          <Tag className="h-3.5 w-3.5" aria-hidden /> চলমান অফার
        </span>
        <h1 className="text-[26px] font-bold sm:text-4xl">কুপন ও অফার</h1>
        <p className="mt-2.5 text-[14px] leading-relaxed text-sand-100/70">
          চেকআউটে কুপন কোডটি লিখে ছাড় নিন। একবারে একটি কুপন প্রযোজ্য।
        </p>
      </header>

      <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {coupons.map((c) => {
          const perUserLimit = Math.max(1, Number(c.per_user_limit ?? 1));
          return (
            <article key={c.id} className="card relative overflow-hidden p-5">
              <div className="flex items-start justify-between gap-2">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-leaf-600/15 text-leaf-300">
                  <Tag className="h-5 w-5" />
                </span>
                <span className="badge bg-leaf-600/20 text-leaf-700">
                  {c.type === "percent" ? `${Number(c.value)}% ছাড়` : `${money(Number(c.value), true)} ছাড়`}
                </span>
              </div>

              <p className="mt-3 font-mono text-lg font-bold tracking-wider text-leaf-200">{c.code}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-sand-100/70">
                ন্যূনতম অর্ডার {money(Number(c.min_order), true)}
                {c.max_discount ? ` · সর্বোচ্চ ছাড় ${money(Number(c.max_discount), true)}` : ""}
              </p>
              <p className="mt-1 text-[11px] text-sand-100/60">
                {c.usage_limit ? `মোট ${c.usage_limit} জন ব্যবহার করতে পারবেন · ` : ""}
                {perUserLimit === 1
                  ? "প্রতি অ্যাকাউন্টে একবার"
                  : `প্রতি অ্যাকাউন্টে ${perUserLimit} বার`}
              </p>

              <CopyCode code={c.code} />
            </article>
          );
        })}

        {coupons.length === 0 ? (
          <article className="card flex flex-col justify-center p-5 sm:col-span-2 lg:col-span-2">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-leaf-600/10 text-leaf-300">
              <Tag className="h-5 w-5" />
            </span>
            <p className="mt-3 text-[14.5px] font-bold">এই মুহূর্তে আপনার জন্য নতুন কোনো কুপন নেই</p>
            <p className="mt-1 text-[12px] leading-relaxed text-sand-100/70">
              {user?.id
                ? "আপনি চলমান সব কুপন ইতিমধ্যে ব্যবহার করেছেন। নতুন অফার এলে এখানে দেখা যাবে।"
                : "নতুন অফার এলে এখানে দেখা যাবে।"}
            </p>
          </article>
        ) : null}

        <article className="card flex flex-col justify-center border-neu-accent/25 bg-gradient-to-br from-neu-accent-soft to-neu-raised p-5">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-leaf-500/25 text-leaf-200">
            <Truck className="h-5 w-5" />
          </span>
          <p className="mt-3 text-[14.5px] font-bold">{money(delivery.free_over, true)}+ অর্ডারে ফ্রি ডেলিভারি</p>
          <p className="mt-1 text-[12px] leading-relaxed text-sand-100/60">
            কোনো কুপন লাগবে না — সারা বাংলাদেশে স্বয়ংক্রিয়ভাবে প্রযোজ্য।
          </p>
        </article>
      </div>

      <div className="mt-8 text-center">
        <Link href="/products" className="btn-primary">কেনাকাটা শুরু করুন</Link>
      </div>
    </div>
  );
}

function CopyCode({ code }: { code: string }) {
  return (
    <div className="mt-3 flex items-center gap-2 rounded-xl border border-dashed border-leaf-500/40 bg-leaf-600/5 px-3 py-2">
      <span className="font-mono text-[13px] font-bold text-leaf-200">{code}</span>
      <span className="ml-auto flex items-center gap-1 text-[10.5px] text-sand-100/60">
        <Copy className="h-3 w-3" /> চেকআউটে লিখুন
      </span>
    </div>
  );
}
