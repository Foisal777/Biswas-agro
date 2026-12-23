"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { CategoryIcon } from "@/components/icons/category-icon";
import { useLocale } from "@/lib/locale";
import { unsplashCropUrl } from "@/lib/remote-images";

/**
 * components/home/category-strip.tsx
 * --------------------------------------------------------------------------
 * Right below the hero banner, the category strip continuously glides in a
 * seamless infinite marquee across the full width on both desktop and mobile
 * (GPU-composited CSS `translate3d`, zero JS rAF loop, zero layout reflow).
 *
 * - Hover, keyboard focus, or touch-hold pauses cleanly so tapping is easy.
 * - Arrow buttons switch glide direction (← left-to-right, → right-to-left).
 * - Pause/Play toggle gives full manual control.
 * - `prefers-reduced-motion: reduce` stops motion and restores native scroll.
 */
type StripCategory = {
  slug: string;
  name_bn: string;
  name_en: string | null;
  icon: string | null;
  image: string | null;
};

type MarqueeDirection = "normal" | "reverse";

function CategoryTile({
  category,
  hidden,
  label,
}: {
  category: StripCategory;
  hidden: boolean;
  label: string;
}) {
  return (
    <div
      aria-hidden={hidden || undefined}
      className={`shrink-0 pr-2.5 sm:pr-3${hidden ? " cat-marquee-dup" : ""}`}
    >
      <Link
        href={`/categories/${category.slug}`}
        tabIndex={hidden ? -1 : undefined}
        className="group flex w-[92px] flex-col items-center gap-1.5 rounded-2xl border border-white/[0.07] bg-white/[0.04] px-2 py-2.5 text-center transition duration-200 hover:-translate-y-0.5 hover:border-leaf-500/40 hover:bg-white/[0.08] sm:w-[116px] sm:gap-2 sm:px-3 sm:py-3"
      >
        <span className="grid h-11 w-11 place-items-center overflow-hidden rounded-full bg-ink-800 text-lg ring-1 ring-white/10 transition duration-200 group-hover:ring-leaf-500/40 sm:h-12 sm:w-12">
          {category.image && unsplashCropUrl(category.image, 96, 96, 60) ? (
            /* Through the optimiser: same-origin, edge-cached AVIF/WebP instead
               of a second direct images.unsplash.com connection per thumb. */
            <Image
              src={unsplashCropUrl(category.image, 96, 96, 60)!}
              alt=""
              width={96}
              height={96}
              sizes="48px"
              loading="lazy"
              fetchPriority="low"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
            />
          ) : category.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- non-Unsplash admin upload; arbitrary host
            <img
              src={category.image}
              alt=""
              width={48}
              height={48}
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
            />
          ) : (
            <CategoryIcon icon={category.icon} slug={category.slug} className="h-5 w-5 text-neu-accent" />
          )}
        </span>
        <span className="line-clamp-2 text-[11px] font-semibold leading-tight text-sand-100/85 sm:text-xs">
          {label}
        </span>
      </Link>
    </div>
  );
}

export function CategoryStrip({ categories }: { categories: StripCategory[] }) {
  const { t } = useLocale();
  const [direction, setDirection] = useState<MarqueeDirection>("normal");
  const [paused, setPaused] = useState(false);
  const [touchHold, setTouchHold] = useState(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    };
  }, []);

  if (!categories.length) return null;

  /* Repeat short category lists inside each half-track so even ultrawide
     desktop monitors never expose a blank gap before the loop wraps. */
  const copiesPerHalf = Math.max(1, Math.ceil(14 / categories.length));
  const halfItems = Array.from({ length: copiesPerHalf }, (_, copy) =>
    categories.map((category) => ({
      category,
      copy,
      key: `${copy}-${category.slug}`,
    }))
  ).flat();

  /* Steady, comfortable reading pace (~48px/sec on desktop). */
  const durationSec = Math.max(24, Math.round(halfItems.length * 2.4));

  const onPointerDown = () => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    setTouchHold(true);
  };

  const onPointerRelease = () => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => setTouchHold(false), 1200);
  };

  const btnBase =
    "grid h-11 w-11 place-items-center rounded-full border transition sm:h-8 sm:w-8";
  const btnIdle = "border-white/10 bg-white/[0.06] text-sand-100/80 hover:bg-white/10";
  const btnActive = "border-leaf-500/40 bg-leaf-500/15 text-neu-accent-strong";

  return (
    <section aria-label={t("ক্যাটাগরি শর্টকাট", "Category shortcuts")} className="container-x pt-4 sm:pt-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sand-100/60">
          {t("ক্যাটাগরি ধরে দেখুন", "Browse by category")}
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setDirection("normal");
              setPaused(false);
            }}
            aria-label={t("ডান থেকে বামে চালান", "Scroll right to left")}
            aria-pressed={!paused && direction === "normal"}
            className={`${btnBase} ${!paused && direction === "normal" ? btnActive : btnIdle}`}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? t("অটো স্ক্রল চালু করুন", "Resume auto scroll") : t("অটো স্ক্রল থামান", "Pause auto scroll")}
            aria-pressed={paused}
            className={`${btnBase} ${paused ? btnActive : btnIdle}`}
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setDirection("reverse");
              setPaused(false);
            }}
            aria-label={t("বাম থেকে ডানে চালান", "Scroll left to right")}
            aria-pressed={!paused && direction === "reverse"}
            className={`${btnBase} ${!paused && direction === "reverse" ? btnActive : btnIdle}`}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        className="cat-marquee-viewport mt-2.5 py-1.5"
        data-paused={paused || touchHold ? "true" : "false"}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerRelease}
        onPointerCancel={onPointerRelease}
      >
        <div
          className="cat-marquee-track"
          style={{
            animationDuration: `${durationSec}s`,
            animationDirection: direction,
          }}
        >
          {halfItems.map(({ category, copy, key }) => (
            <CategoryTile
              key={`a-${key}`}
              category={category}
              hidden={copy > 0}
              label={t(category.name_bn, category.name_en ?? undefined)}
            />
          ))}
          {halfItems.map(({ category, key }) => (
            <CategoryTile
              key={`b-${key}`}
              category={category}
              hidden
              label={t(category.name_bn, category.name_en ?? undefined)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
