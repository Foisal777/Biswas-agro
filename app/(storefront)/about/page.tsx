import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SectionHeader } from "@/components/ui";
import { PageIcon } from "@/components/shared/page-icon";
import { getAboutPageContent } from "@/lib/page-content";
import { alternatesFor } from "@/lib/seo";
import { withSeo } from "@/lib/seo-db";

/* Built-in copy is the fallback; admins can edit everything from /foisal/pages
   and the panel's SEO screen can still override metadata per route. */
export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const page = await getAboutPageContent();
  return withSeo("/about", {
    title: page.seo_title || "আমাদের সম্পর্কে",
    description:
      page.seo_description ||
      "বিশ্বাস এগ্রো — ২০২১ সাল থেকে বাংলাদেশের কৃষকদের কাছ থেকে সরাসরি তাজা ও নিরাপদ খাবার পরিবারের কাছে পৌঁছে দিচ্ছে। আমাদের গল্প, মিশন ও মূল্যবোধ।",
    alternates: alternatesFor("/about"),
    openGraph: { title: `${page.seo_title || "আমাদের সম্পর্কে"} | বিশ্বাস এগ্রো`, url: "/about" },
  });
}

export default async function AboutPage() {
  const page = await getAboutPageContent();

  const showValues = page.values_enabled && page.values.length > 0;
  const showSideImage = page.side_image_enabled && Boolean(page.side_image || page.quote_text);
  const showMiddle = showValues || showSideImage;
  const showTimeline = page.timeline_enabled && page.timeline.length > 0;
  const showStats = page.stats_enabled && page.stats.length > 0;
  const showCta = page.cta_enabled && page.cta_buttons.length > 0;

  return (
    <div>
      {page.hero_enabled ? (
        <section className="relative overflow-hidden border-b border-white/[0.06]">
          <div className="absolute inset-0 -z-10">
            {page.hero_image ? (
              <Image
                src={page.hero_image}
                alt=""
                fill
                priority
                sizes="100vw"
                className="object-cover opacity-20"
              />
            ) : null}
            <div className="absolute inset-0 bg-gradient-to-b from-scrim/70 to-scrim" />
          </div>
          <div className="container-x py-14 sm:py-20">
            {page.hero_eyebrow ? <span className="eyebrow mb-4">{page.hero_eyebrow}</span> : null}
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
          </div>
        </section>
      ) : null}

      {showMiddle ? (
        <section className="section container-x">
          <div className={`grid gap-8 ${showValues && showSideImage ? "lg:grid-cols-2 lg:items-center" : ""}`}>
            {showValues ? (
              <div>
                <SectionHeader
                  eyebrow={page.values_eyebrow || undefined}
                  title={page.values_title}
                />
                <div className="space-y-3.5">
                  {page.values.map((item) => (
                    <div key={item.id} className="card flex gap-3.5 p-4">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-leaf-600/15 text-leaf-300">
                        <PageIcon name={item.icon} className="h-5 w-5" />
                      </span>
                      <div>
                        <h3 className="text-[14px] font-semibold">{item.title}</h3>
                        {item.body ? (
                          <p className="mt-1 text-[12.5px] leading-relaxed text-sand-100/70">{item.body}</p>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {showSideImage ? (
              <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] border border-white/[0.08]">
                {page.side_image ? (
                  <Image
                    src={page.side_image}
                    alt={page.side_image_alt || "বিশ্বাস এগ্রোর খামার"}
                    fill
                    sizes="(max-width: 1024px) 100vw, 50vw"
                    className="object-cover"
                  />
                ) : null}
                <div className="absolute inset-0 bg-gradient-to-t from-ink-950/90 via-transparent to-transparent" />
                {page.quote_text || page.quote_author ? (
                  <div className="absolute inset-x-4 bottom-4 rounded-2xl border border-white/10 bg-ink-950/70 p-4 backdrop-blur">
                    {page.quote_text ? (
                      <p className="text-[12px] leading-relaxed text-white/85">{page.quote_text}</p>
                    ) : null}
                    {page.quote_author ? (
                      <p className="mt-2 text-[11px] font-semibold text-[#b7eed6]">{page.quote_author}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {showTimeline ? (
        <section className="section container-x">
          <SectionHeader
            eyebrow={page.timeline_eyebrow || undefined}
            title={page.timeline_title}
            align="center"
          />
          <ol className="relative mx-auto max-w-2xl">
            <span
              className="absolute left-3 top-2 h-[calc(100%-1rem)] w-px bg-gradient-to-b from-leaf-500/60 to-transparent"
              aria-hidden
            />
            {page.timeline.map((t) => (
              <li key={t.id} className="relative flex gap-4 pb-5 last:pb-0">
                <span className="relative z-10 mt-1 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-leaf-600 text-[9px] font-bold text-white">
                  ●
                </span>
                <div className="card flex-1 p-4">
                  {t.year ? (
                    <p className="text-[11px] font-bold uppercase tracking-wider text-leaf-300">{t.year}</p>
                  ) : null}
                  <h3 className="mt-0.5 text-[14px] font-semibold">{t.title}</h3>
                  {t.body ? (
                    <p className="mt-1 text-[12.5px] leading-relaxed text-sand-100/70">{t.body}</p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {showStats || showCta ? (
        <section className="container-x pb-14">
          {showStats ? (
            <div className="card grid gap-4 p-6 sm:grid-cols-2 sm:p-8 lg:grid-cols-4">
              {page.stats.map((s) => (
                <div key={s.id} className="text-center">
                  <p className="text-2xl font-bold text-leaf-200">{s.value}</p>
                  <p className="mt-0.5 text-[11px] text-sand-100/70">{s.label}</p>
                </div>
              ))}
            </div>
          ) : null}
          {showCta ? (
            <div className={`${showStats ? "mt-6" : ""} flex flex-wrap justify-center gap-3`}>
              {page.cta_buttons.map((btn) => (
                <Link
                  key={btn.id}
                  href={btn.href}
                  className={btn.style === "primary" ? "btn-primary" : "btn-ghost"}
                >
                  {btn.label}
                </Link>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
