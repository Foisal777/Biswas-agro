import type { Metadata } from "next";
import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, MapPin, Package, Store } from "lucide-react";
import { getApprovedSellers } from "@/lib/sellers";
import { SectionHeader } from "@/components/ui";
import { alternatesFor } from "@/lib/seo";
import { withSeo } from "@/lib/seo-db";

export const dynamic = "force-dynamic";

/* Built-in copy is the fallback; the panel’s SEO screen can override it per route
   without a deploy (migration 0006). */
export async function generateMetadata(): Promise<Metadata> {
  return withSeo("/market", {
    title: "মার্কেটপ্লেস — স্থানীয় খামার ও বিক্রেতা",
    description:
      "বিশ্বাস এগ্রো মার্কেটপ্লেসে যুক্ত দেশের বিভিন্ন প্রান্তের খামার ও বিক্রেতাদের পণ্য — সরাসরি কৃষকের কাছ থেকে।",
    alternates: alternatesFor("/market"),
  });
}

const TYPES_BN: Record<string, string> = {
  vegetables: "শাকসবজি",
  dairy: "দুধ ও দুগ্ধ",
  poultry: "মুরগি ও ডিম",
  fish: "মাছ",
  fruits: "ফল",
  rice: "চাল ও ডাল",
  honey: "মধু",
  spices: "মসলা",
  agri: "কৃষি উপকরণ",
};

export default async function MarketPage() {
  /* The heading and the CTA need nothing from the database, so they are
     rendered now; the seller grid streams behind a Suspense boundary with the
     same shape. Previously the whole route awaited getApprovedSellers() and the
     visitor saw `(storefront)/loading.tsx` — heading included. */
  return (
    <div className="container-x py-10 sm:py-14">
      <SectionHeader
        as="h1"
        eyebrow="মাল্টি-ভেন্ডর"
        title="মার্কেটপ্লেস"
        subtitle="একই ছাদের নিচে দেশের নানা প্রান্তের খামার ও বিক্রেতা। প্রত্যেককে আমরা যাচাই করি — তারপরই পণ্য তালিকায় আসে।"
        action={
          <Link href="/seller/apply" className="btn-primary btn-sm">
            <Store className="h-3.5 w-3.5" /> বিক্রেতা হোন
          </Link>
        }
      />

      <Suspense fallback={<SellersFallback />}>
        <MarketSellers />
      </Suspense>

      <div className="mt-10 rounded-2xl border border-neu-accent/20 bg-neu-accent-soft/60 p-6 text-center">
        <p className="text-[14px] font-bold text-neu-ink">আপনার খামারের পণ্য অনলাইনে বিক্রি করতে চান?</p>
        <p className="mx-auto mt-1.5 max-w-md text-[12.5px] leading-relaxed text-sand-100/70">
          লাইভ ক্যামেরা + QR ট্রেসেবিলিটি সহ আপনার নিজের স্টোর — কমিশন মাত্র ১০%।
        </p>
        <Link href="/seller/apply" className="btn-primary btn-sm mt-4">
          সেলার হোন
        </Link>
      </div>
    </div>
  );
}

async function MarketSellers() {
  const sellers = await getApprovedSellers();

  return (
    <>
        {sellers.length === 0 ? (
          <div className="card border-dashed p-12 text-center">
            <Store className="mx-auto h-8 w-8 text-sand-100/25" />
            <p className="mt-3 text-[14px] font-semibold text-neu-ink">এখনো কোনো বিক্রেতা অনুমোদিত হয়নি</p>
            <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] leading-relaxed text-sand-100/70">
              আপনি কি খামারি বা ক্ষুদ্র ব্যবসায়ী? প্রথম ব্যাচের সেলার হিসেবে যোগ দিন — ০% কমিশনে প্রথম ৩ মাস।
            </p>
            <Link href="/seller/apply" className="btn-mint btn-sm mt-5">
              আবেদন করুন
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sellers.map((seller) => (
              <article key={seller.id} className="card overflow-hidden transition hover:border-leaf-600/40">
                <div className="relative aspect-[16/9] overflow-hidden bg-ink-800">
                  {seller.banner || seller.farm_photos?.[0] ? (
                    <Image
                      src={seller.banner || seller.farm_photos![0]}
                      alt={seller.name_bn}
                      fill
                      sizes="(max-width:768px) 100vw, 33vw"
                      className="object-cover"
                    />
                  ) : (
                    <div className="grid h-full place-items-center text-neu-accent/70">
                      <Store className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-scrim via-transparent to-transparent" />
                  {seller.logo ? (
                    <span className="absolute bottom-3 left-3 h-11 w-11 overflow-hidden rounded-xl bg-white shadow-md ring-2 ring-white/80">
                      <Image src={seller.logo} alt={`${seller.name_bn} লোগো`} fill sizes="44px" className="object-contain p-0.5" />
                    </span>
                  ) : null}
                </div>

                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-[14.5px] font-bold text-neu-ink">{seller.name_bn}</h2>
                    <BadgeCheck className="h-4 w-4 shrink-0 text-leaf-400" />
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-[11.5px] text-sand-100/60">
                    <MapPin className="h-3 w-3" /> {seller.district}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {(seller.product_types ?? []).slice(0, 3).map((t) => (
                      <span key={t} className="rounded-full bg-white/6 px-2 py-0.5 text-[10.5px] text-sand-100/60">
                        {TYPES_BN[t] ?? t}
                      </span>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-3 text-[11.5px]">
                    <span className="flex items-center gap-1 text-sand-100/60">
                      <Package className="h-3 w-3" /> {seller.product_count} পণ্য
                    </span>
                    <Link href={`/market/${seller.slug}`} className="font-semibold text-mint hover:underline">
                      দেখুন →
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
    </>
  );
}

/** Same 3-up card shape as the real grid, so nothing jumps when it arrives. */
function SellersFallback() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-xl border border-neu-line/60 bg-neu-surface">
          <div className="skeleton aspect-[16/9] w-full" />
          <div className="space-y-2 p-4">
            <div className="skeleton h-4 w-2/3" />
            <div className="skeleton h-3 w-1/3" />
            <div className="skeleton h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}
