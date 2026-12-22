import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ShieldCheck, Tractor } from "lucide-react";
import { getFarmers } from "@/lib/data";
import { FarmerCard } from "@/components/farm/farmer-card";
import { SectionHeader } from "@/components/ui";
import { PageIcon } from "@/components/shared/page-icon";
import { getFarmPageContent } from "@/lib/page-content";
import { getStoreSettings } from "@/lib/site-settings";
import { alternatesFor } from "@/lib/seo";
import { withSeo } from "@/lib/seo-db";

export const revalidate = 600;

export async function generateMetadata(): Promise<Metadata> {
  const page = await getFarmPageContent();
  return withSeo("/farm", {
    title: page.seo_title || "আমাদের খামার ও কৃষক",
    description:
      page.seo_description ||
      "বিশ্বাস এগ্রো ২৩০+ কৃষক পরিবারের সাথে সরাসরি কাজ করে। জানুন আমাদের খামার, সংগ্রহ প্রক্রিয়া, গুণমান পরীক্ষা ও সার্টিফিকেশন সম্পর্কে।",
    alternates: alternatesFor("/farm"),
    openGraph: { title: `${page.seo_title || "খামার থেকে টেবিল"} | বিশ্বাস এগ্রো`, url: "/farm" },
  });
}

export default async function FarmPage() {
  const [page, farmers, store] = await Promise.all([
    getFarmPageContent(),
    getFarmers(),
    getStoreSettings(),
  ]);

  const hasHeroBlock = page.hero_enabled || (page.stats_enabled && page.stats.length > 0);
  const showJourney = page.journey_enabled && page.journey.length > 0;
  const showPromises = page.promises_enabled && page.promises.length > 0;
  const showFarmers = page.farmers_enabled;
  const showCert = page.cert_enabled && (page.cert_title || page.cert_points.length > 0 || page.cert_badges.length > 0);
  const showCta = page.cta_enabled && (page.cta_title || page.cta_subtitle || page.cta_primary_label || page.cta_show_phone);

  return (
    <div>
      {/* hero + stats */}
      {hasHeroBlock ? (
        <section className="relative overflow-hidden">
          <div className="absolute inset-0 -z-10">
            {page.hero_image ? (
              <Image
                src={page.hero_image}
                alt=""
                fill
                priority
                sizes="100vw"
                className="object-cover opacity-30"
              />
            ) : null}
            <div className="absolute inset-0 bg-gradient-to-b from-scrim/60 via-scrim/85 to-scrim" />
          </div>

          <div className="container-x py-14 sm:py-20">
            {page.hero_enabled ? (
              <>
                {page.hero_eyebrow ? (
                  <span className="eyebrow mb-4">
                    <Tractor className="h-3.5 w-3.5" /> {page.hero_eyebrow}
                  </span>
                ) : null}
                {page.hero_title ? (
                  <h1 className="max-w-3xl text-[28px] font-bold leading-tight text-white sm:text-[42px]">
                    {page.hero_title}
                  </h1>
                ) : null}
                {page.hero_subtitle ? (
                  <p className="mt-4 max-w-2xl text-[14.5px] leading-relaxed text-white/70">
                    {page.hero_subtitle}
                  </p>
                ) : null}
              </>
            ) : null}

            {page.stats_enabled && page.stats.length > 0 ? (
              <div className={`${page.hero_enabled ? "mt-8" : ""} grid gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
                {page.stats.map((s) => (
                  <div key={s.id} className="card p-4 text-center">
                    <p className="text-2xl font-bold text-leaf-200">{s.value}</p>
                    <p className="mt-0.5 text-[11px] text-sand-100/70">{s.label}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* journey */}
      {showJourney ? (
        <section className="section container-x">
          <SectionHeader
            eyebrow={page.journey_eyebrow || undefined}
            title={page.journey_title}
            subtitle={page.journey_subtitle || undefined}
          />

          <div className="relative">
            <div className="absolute left-[19px] top-2 hidden h-[calc(100%-1rem)] w-px bg-gradient-to-b from-leaf-500/60 via-leaf-600/30 to-transparent sm:block" />
            <ol className="space-y-3">
              {page.journey.map((step) => (
                <li key={step.id} className="card relative flex gap-4 p-4 sm:ml-0">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-leaf-600/15 text-leaf-300">
                    <PageIcon name={step.icon} className="h-5 w-5" />
                  </span>
                  <div>
                    {step.time ? (
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-leaf-300/80">
                        {step.time}
                      </p>
                    ) : null}
                    <h3 className="mt-0.5 text-[14.5px] font-semibold">{step.title}</h3>
                    {step.body ? (
                      <p className="mt-1 text-[12.5px] leading-relaxed text-sand-100/70">{step.body}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      ) : null}

      {/* promises */}
      {showPromises ? (
        <section className="section container-x">
          <SectionHeader
            eyebrow={page.promises_eyebrow || undefined}
            title={page.promises_title}
            align="center"
          />
          <div className="grid gap-3.5 sm:grid-cols-2">
            {page.promises.map((item) => (
              <article key={item.id} className="card p-5">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-leaf-600/15 text-leaf-300">
                  <PageIcon name={item.icon} className="h-5 w-5" />
                </span>
                <h3 className="mt-3 text-[14.5px] font-semibold">{item.title}</h3>
                {item.body ? (
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-sand-100/70">{item.body}</p>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* farmers */}
      {showFarmers ? (
        <section className="section container-x">
          <SectionHeader
            eyebrow={page.farmers_eyebrow || undefined}
            title={page.farmers_title}
            subtitle={page.farmers_subtitle || undefined}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            {farmers.map((f) => (
              <FarmerCard key={f.id} f={f} />
            ))}
          </div>
        </section>
      ) : null}

      {/* certifications */}
      {showCert ? (
        <section className="container-x pb-12">
          <div className="card grid gap-5 p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
            <div>
              {page.cert_eyebrow ? (
                <span className="eyebrow mb-3">
                  <ShieldCheck className="h-3.5 w-3.5" /> {page.cert_eyebrow}
                </span>
              ) : null}
              {page.cert_title ? (
                <h2 className="text-xl font-bold sm:text-2xl">{page.cert_title}</h2>
              ) : null}
              {page.cert_points.length > 0 ? (
                <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-sand-100/60">
                  {page.cert_points.map((point, idx) => (
                    <li key={`${idx}-${point}`}>• {point}</li>
                  ))}
                </ul>
              ) : null}
            </div>
            {page.cert_badges.length > 0 ? (
              <div className="flex flex-wrap gap-2 lg:flex-col">
                {page.cert_badges.map((badge, idx) => (
                  <span key={`${idx}-${badge}`} className="badge bg-leaf-600/15 text-leaf-700">
                    {badge}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* cta */}
      {showCta ? (
        <section className="container-x pb-14">
          <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-neu-accent/25 bg-gradient-to-r from-neu-accent-soft to-neu-raised p-6 text-center sm:flex-row sm:text-left">
            <div>
              {page.cta_title ? <h2 className="text-lg font-bold">{page.cta_title}</h2> : null}
              {page.cta_subtitle ? (
                <p className="mt-1 text-[12.5px] text-sand-100/60">{page.cta_subtitle}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {page.cta_primary_label && page.cta_primary_href ? (
                <Link href={page.cta_primary_href} className="btn-mint">
                  {page.cta_primary_label}
                </Link>
              ) : null}
              {page.cta_show_phone && page.cta_secondary_label ? (
                <a href={`tel:${store.phone}`} className="btn-ghost">
                  {page.cta_secondary_label}
                </a>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
