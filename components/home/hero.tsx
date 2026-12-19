"use client";

import Link from "next/link";
import { ArrowRight, BadgeCheck, Sprout, Star, Truck } from "lucide-react";
import { CategoryIcon } from "@/components/icons/category-icon";
import { useLocale } from "@/lib/locale";
import { HeroScene } from "@/components/3d/hero-scene";
import { Reveal } from "@/components/3d/reveal";

/**
 * Hero — the "Farm Paper" hero (2026 redesign).
 *
 * Distinct from the old dark neumorphic hero and from the admin slider:
 * warm cream paper, a giant two-tone headline with a terracotta underline
 * sweep, lime tick stats, and the CSS-3D produce ring (HeroScene) instead
 * of one flat photo. The admin HeroSlider remains the live homepage hero;
 * this is the editorial hero used wherever a static hero is needed.
 */
export function Hero({ categories }: { categories: { slug: string; name_bn: string; icon: string | null }[] }) {
  const { t, isBn } = useLocale();

  return (
    <section className="relative overflow-hidden">
      {/* paper backdrop: lime wash top-left, terracotta wash bottom-right */}
      <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden>
        <div className="absolute inset-0 bg-[radial-gradient(55%_55%_at_18%_0%,rgba(132,204,22,0.16),transparent_70%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(45%_45%_at_92%_90%,rgba(196,99,63,0.12),transparent_70%)]" />
      </div>

      <div className="container-x pb-12 pt-10 sm:pb-20 sm:pt-16">
        <div className="grid items-center gap-10 lg:grid-cols-[1.02fr_.98fr] lg:gap-8">
          <Reveal>
            <span className="eyebrow">
              <Sprout className="h-3.5 w-3.5" />
              {t("খামার থেকে সরাসরি", "Straight from the farm")}
            </span>

            <h1 className="mt-6 text-[34px] font-extrabold leading-[1.12] tracking-tight text-forest-900 sm:text-[48px] lg:text-[58px]">
              {t("বিশুদ্ধতার আস্থায়,", "Trust in purity,")}
              <br />
              <span className="relative inline-block text-forest-700">
                {t("খামার থেকে", "from our farm")}
                <span className="absolute -bottom-1 left-0 h-[6px] w-full rounded-full bg-terra/70" aria-hidden />
              </span>{" "}
              {t("আপনার ঘরে", "to your home")}
            </h1>

            <p className="mt-6 max-w-xl text-[15px] leading-[1.9] text-neu-muted sm:text-base">
              {t(
                "প্রতিদিন ভোরে বাংলাদেশের নির্বাচিত খামার থেকে তোলা তাজা শাকসবজি, ফল, দেশি ডিম, মাছ, মাংস ও দুধ — কোনো ক্ষতিকর কেমিক্যাল ছাড়াই আপনার পরিবারের টেবিলে।",
                "Farm-fresh vegetables, fruits, country eggs, fish, meat and dairy — harvested every dawn and delivered to your family's table, free of harmful chemicals."
              )}
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/products" className="btn-primary btn-sheen group">
                {t("পণ্য দেখুন", "Shop products")}
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </Link>
              <Link href="/subscription" className="btn-ghost">
                {t("মাসিক প্যাকেজ", "Monthly package")}
              </Link>
            </div>

            <dl className="mt-9 grid max-w-lg grid-cols-3 gap-3">
              {[
                { n: "৪.৯/৫", l: t("২,৪০০+ পরিবার", "2,400+ families"), icon: Star },
                { n: "৮ ঘণ্টা", l: t("ঢাকায় ডেলিভারি", "Dhaka delivery"), icon: Truck },
                { n: "১০০%", l: t("তাজা ও নিরাপদ", "Fresh & safe"), icon: BadgeCheck },
              ].map(({ n, l, icon: Icon }) => (
                <div key={l} className="rounded-2xl border border-neu-line/70 bg-white/70 px-3 py-3 shadow-sm">
                  <Icon className="h-4 w-4 text-terra" aria-hidden />
                  <dt className="mt-1.5 text-[15px] font-extrabold text-forest-900">{n}</dt>
                  <dd className="text-[11px] leading-snug text-neu-muted">{l}</dd>
                </div>
              ))}
            </dl>
          </Reveal>

          <Reveal delay={120}>
            <HeroScene />
          </Reveal>
        </div>

        {/* category quick chips */}
        <div className="no-scrollbar mt-10 flex gap-2 overflow-x-auto pb-1">
          {categories.map((c) => (
            <Link
              key={c.slug}
              href={`/categories/${c.slug}`}
              className="chip shrink-0 !px-3.5 !py-2 text-[12px] !bg-white/80"
            >
              <CategoryIcon icon={c.icon} slug={c.slug} className="h-5 w-5 shrink-0 text-forest-700" />
              {c.name_bn}
            </Link>
          ))}
        </div>
        <p className="mt-3 text-[11.5px] text-neu-faint">
          {isBn ? "কার্ডগুলো ঘোরে — ক্লিক করলেই সেই ক্যাটাগরি খুলবে।" : "The cards rotate — click one to open that category."}
        </p>
      </div>
    </section>
  );
}
