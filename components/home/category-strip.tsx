"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CategoryIcon } from "@/components/icons/category-icon";
import { useLocale } from "@/lib/locale";
import { unsplashCropUrl } from "@/lib/remote-images";

/**
 * components/home/category-strip.tsx
 * --------------------------------------------------------------------------
 * The owner asked for the categories to be visible right under the hero banner,
 * every logo at once, and swipeable both ways. This is that strip: a single row
 * of category tiles that scrolls by finger, trackpad, or the two arrows, with
 * scroll-snap so a tile always lands square under the thumb.
 *
 * It is deliberately NOT the big "আপনার রান্নাঘরের সব কিছু" block — that one now
 * lives further down the page. This is the shortcut row: logo, name, tap.
 */
type StripCategory = {
  slug: string;
  name_bn: string;
  name_en: string | null;
  icon: string | null;
  image: string | null;
};

export function CategoryStrip({ categories }: { categories: StripCategory[] }) {
  const { t } = useLocale();
  const rail = useRef<HTMLDivElement>(null);

  /* Gentle self-scroll: the strip drifts left→right on its own so a visitor
     who never touches it still sees the whole catalogue. It pauses the moment a
     finger or pointer lands (so it never fights a drag), resumes a few seconds
     after release, loops at the end, and stays completely still for anyone who
     asked for reduced motion. */
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let paused = false;
    let inView = false;
    let readyToScroll = false;
    // Defer scrollWidth/clientWidth measurement until ResizeObserver/startDelay
    // so mounting the strip never triggers a synchronous forced layout reflow.
    let maxScroll = 0;
    let resume: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    let last = 0;

    const schedule = () => {
      if (
        !frame &&
        readyToScroll &&
        inView &&
        !paused &&
        maxScroll > 0 &&
        document.visibilityState === "visible"
      ) {
        frame = requestAnimationFrame(tick);
      }
    };

    const measure = () => {
      maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      schedule();
    };

    let ro: ResizeObserver | null = null;
    let io: IntersectionObserver | null = null;

    /* Wait until the initial load settles before creating observers or
       measuring scrollWidth/clientWidth — ResizeObserver fires synchronously on
       observe, so attaching it at mount forced layout during the TBT window. */
    const startDelay = setTimeout(() => {
      readyToScroll = true;
      ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
      ro?.observe(el);
      io =
        typeof IntersectionObserver !== "undefined"
          ? new IntersectionObserver(([entry]) => {
              inView = entry.isIntersecting;
              schedule();
            })
          : null;
      io?.observe(el);
      measure();
    }, 8000);

    const onVis = () => schedule();
    document.addEventListener("visibilitychange", onVis);

    const hold = () => {
      paused = true;
      if (resume) clearTimeout(resume);
    };
    const release = () => {
      if (resume) clearTimeout(resume);
      resume = setTimeout(() => {
        paused = false;
        schedule();
      }, 2500);
    };

    const tick = (now: number) => {
      frame = 0;
      if (!readyToScroll || paused || !inView || maxScroll <= 0 || document.visibilityState !== "visible") return;
      if (now - last > 32) {
        last = now;
        el.scrollLeft += 0.6;
        if (el.scrollLeft >= maxScroll - 1) el.scrollLeft = 0;
      }
      frame = requestAnimationFrame(tick);
    };

    el.addEventListener("pointerdown", hold, { passive: true });
    el.addEventListener("pointerup", release, { passive: true });
    el.addEventListener("pointercancel", release, { passive: true });
    el.addEventListener("pointerleave", release, { passive: true });
    el.addEventListener("focusin", hold);
    el.addEventListener("focusout", release);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(startDelay);
      if (resume) clearTimeout(resume);
      ro?.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      el.removeEventListener("pointerdown", hold);
      el.removeEventListener("pointerup", release);
      el.removeEventListener("pointercancel", release);
      el.removeEventListener("pointerleave", release);
      el.removeEventListener("focusin", hold);
      el.removeEventListener("focusout", release);
    };
  }, []);

  if (!categories.length) return null;

  const nudge = (direction: 1 | -1) => {
    const el = rail.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(240, el.clientWidth * 0.8), behavior: "smooth" });
  };

  return (
    <section aria-label={t("ক্যাটাগরি শর্টকাট", "Category shortcuts")} className="container-x pt-4 sm:pt-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sand-100/60">
          {t("ক্যাটাগরি ধরে দেখুন", "Browse by category")}
        </p>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => nudge(-1)}
            aria-label={t("বামে সরান", "Scroll left")}
            className="grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-sand-100/80 transition hover:bg-white/10"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => nudge(1)}
            aria-label={t("ডানে সরান", "Scroll right")}
            className="grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-sand-100/80 transition hover:bg-white/10"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref={rail}
        className="mt-2.5 flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {categories.map((c) => (
          <Link
            key={c.slug}
            href={`/categories/${c.slug}`}
            className="group flex w-[92px] shrink-0 snap-start flex-col items-center gap-1.5 rounded-2xl border border-white/[0.07] bg-white/[0.04] px-2 py-2.5 text-center transition hover:border-leaf-500/40 hover:bg-white/[0.07]"
          >
            <span className="grid h-11 w-11 place-items-center overflow-hidden rounded-full bg-ink-800 text-lg ring-1 ring-white/10">
              {c.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={unsplashCropUrl(c.image, 96, 96, 60) ?? c.image}
                  alt=""
                  width={44}
                  height={44}
                  loading="lazy"
                  decoding="async"
                  fetchPriority="low"
                  className="h-full w-full object-cover"
                />
              ) : (
                <CategoryIcon icon={c.icon} slug={c.slug} className="h-5 w-5 text-neu-accent" />
              )}
            </span>
            <span className="line-clamp-2 text-[11px] font-semibold leading-tight text-sand-100/85">
              {t(c.name_bn, c.name_en ?? undefined)}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
