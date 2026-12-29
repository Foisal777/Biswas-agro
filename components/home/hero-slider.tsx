"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { heroImageSrcSets } from "@/lib/remote-images";
import type { HeroSlide } from "@/lib/types";

/* Lazy-load the decorative desktop-only 3D ring so it stays off the mobile
   bundle and never competes with the LCP hero image. */
const HeroScene = dynamic(() => import("@/components/3d/hero-scene").then((m) => m.HeroScene), {
  ssr: false,
});

/* ==========================================================================
   HeroSlider — the admin-managed carousel below the header
   --------------------------------------------------------------------------
   Performance choices that matter for the LCP element:

     • slide 1 is rendered with `priority` and is NOT lazy → it is the LCP
     • slides 2..n use `loading="lazy"` and are only mounted once the carousel
       has been idle for a moment, so a 3-slide hero costs one image on the
       first paint
     • a mobile image is used when the viewport is narrow (art direction) via
       `<picture>`-style selection at render time — no extra request
     • `sizes` is honest, so the CDN never sends a 1920px file to a phone

   Interaction:
     • autoplay, paused on hover, on focus, when the tab is hidden, and when
       the visitor has `prefers-reduced-motion: reduce`
     • swipe with pointer events (works for touch and trackpad)
     • arrows, dots, keyboard (← →), and a visible pause control
   ========================================================================== */

type Props = {
  slides: HeroSlide[];
  autoplayMs?: number;
  showArrows?: boolean;
  showDots?: boolean;
};

export function HeroSlider({ slides, autoplayMs = 6000, showArrows = true, showDots = true }: Props) {
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  /** Slides beyond the first mount only after the first transition. */
  const [hydratedAll, setHydratedAll] = useState(false);
  /** Decorative desktop 3D ring mounts only on wide viewports after hydration. */
  const [showRing, setShowRing] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduceMotion(query.matches);
    const onChange = () => setReduceMotion(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    if (!mq.matches) return;
    let mounted = false;
    const mount = () => {
      if (mounted) return;
      mounted = true;
      setShowRing(mq.matches);
      cleanupWake();
    };
    const cleanupWake = () => {
      window.removeEventListener("pointerdown", mount);
      window.removeEventListener("scroll", mount);
      window.removeEventListener("keydown", mount);
    };
    // Keep the decorative 3D ring out of the initial desktop load / TBT window:
    // mount on intentional interaction, or after 8 s once the page has settled.
    // Avoid pointermove, which fires immediately on synthetic desktop mouse events.
    const timer = setTimeout(mount, 8000);
    window.addEventListener("pointerdown", mount, { passive: true, once: true });
    window.addEventListener("scroll", mount, { passive: true, once: true });
    window.addEventListener("keydown", mount, { passive: true, once: true });
    const onChange = () => {
      if (mounted) setShowRing(mq.matches);
    };
    mq.addEventListener("change", onChange);
    return () => {
      clearTimeout(timer);
      cleanupWake();
      mq.removeEventListener("change", onChange);
    };
  }, []);

  /* The other slides mount on the FIRST transition, not on a timer. Mounting
     them ~1.2 s in put five more hero images on the wire exactly while the
     browser was still painting the first one — on a throttled phone that
     alone pushed LCP out by more than a second. */
  useEffect(() => {
    if (index !== 0) setHydratedAll(true);
  }, [index]);

  const go = useCallback(
    (next: number) => setIndex(((next % count) + count) % count),
    [count]
  );
  const next = useCallback(() => go(index + 1), [go, index]);
  const prev = useCallback(() => go(index - 1), [go, index]);

  /* ---- autoplay ---------------------------------------------------------- */
  useEffect(() => {
    if (count < 2 || paused || reduceMotion) return;

    const delay = Math.max(2500, autoplayMs);
    let timer: ReturnType<typeof setInterval> | undefined;
    const startAutoplay = () => {
      if (timer) return;
      timer = setInterval(() => {
        // A hidden tab should not burn through slides while nobody is watching.
        if (document.visibilityState === "visible") next();
      }, delay);
    };

    // Never advance slides (and download slide 2) before the page finishes loading.
    if (document.readyState === "complete") {
      startAutoplay();
    } else {
      window.addEventListener("load", startAutoplay, { once: true });
    }

    return () => {
      window.removeEventListener("load", startAutoplay);
      if (timer) clearInterval(timer);
    };
  }, [count, paused, reduceMotion, autoplayMs, next]);

  /* ---- keyboard ---------------------------------------------------------- */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!container.current?.contains(document.activeElement)) return;
      if (event.key === "ArrowRight") next();
      if (event.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev]);

  if (!count) return null;

  const slide = slides[index];
  const position =
    slide.text_position === "center"
      ? "items-center text-center"
      : slide.text_position === "right"
        ? "items-end text-right"
        : "items-start text-left";
  const tone = slide.text_tone === "dark" ? "text-ink-950" : "text-white";

  return (
    <section
      ref={container}
      aria-roledescription="carousel"
      aria-label="হোমপেজ স্লাইডার"
      className="relative isolate w-full overflow-hidden bg-forest-950"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onPointerDown={(e) => {
        touchStart.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        if (!touchStart.current) return;
        const dx = e.clientX - touchStart.current.x;
        const dy = e.clientY - touchStart.current.y;
        touchStart.current = null;
        // Only a mostly-horizontal drag counts, so a vertical scroll is never
        // mistaken for a swipe.
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          if (dx < 0) next();
          else prev();
        }
      }}
      tabIndex={0}
    >
      {/* Full-bleed edge-to-edge banner with a compact responsive height */}
      <div className="relative h-[250px] w-full overflow-hidden bg-forest-950 sm:h-[300px] lg:h-[360px] xl:h-[390px]">
        {slides.map((item, i) => {
          const active = i === index;
          const shouldMount = i === 0 || hydratedAll || active;
          if (!shouldMount) return null;

          const mobile = item.image_mobile_url || item.image_url;

          return (
            <div
              key={item.id}
              aria-hidden={!active}
              className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                active ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
              style={{ zIndex: active ? 1 : 0 }}
            >
              {item.video_url ? (
                /* The raw <video> used to render here, which made Googlebot
                   find the clip on the homepage carousel — a non-watch page —
                   and GSC then flagged "Video isn't on a watch page". The
                   dedicated /watch/[id] page (with the VideoObject + a
                   prominent <video>) is the only place the file should live, so
                   the homepage now shows the poster + a play affordance that
                   links to it. Crawlers never see a <video> element here. */
                <Link
                  href={`/watch/${item.id}`}
                  aria-label={`${item.title_bn} — ভিডিওটি বড় করে দেখুন`}
                  className="group relative block h-full w-full"
                >
                  {mobile ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={mobile}
                      alt={item.alt_bn ?? item.title_bn}
                      className="h-full w-full object-cover"
                      loading={i === 0 ? "eager" : "lazy"}
                    />
                  ) : null}
                  <span className="pointer-events-none absolute inset-0 grid place-items-center">
                    <span className="grid h-16 w-16 place-items-center rounded-full bg-black/55 text-white ring-2 ring-white/70 backdrop-blur-sm transition group-hover:scale-110">
                      <Play className="h-7 w-7 translate-x-0.5" aria-hidden />
                    </span>
                  </span>
                </Link>
              ) : mobile ? (
                (() => {
                  const sets = heroImageSrcSets(item.image_mobile_url, item.image_url);

                  // Serve Unsplash hero photos straight from their edge CDN at exact
                  // banner crops in WebP (bypasses cold /_next/image AVIF encode).
                  if (sets) {
                    return (
                      <picture className="block h-full w-full">
                        <source
                          media="(max-width: 480px)"
                          type="image/webp"
                          srcSet={sets.mobile}
                        />
                        <source
                          media="(max-width: 768px)"
                          type="image/webp"
                          srcSet={sets.tablet}
                        />
                        <source type="image/webp" srcSet={sets.desktop} />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={sets.fallback}
                          alt={item.alt_bn ?? item.title_bn}
                          width={1440}
                          height={390}
                          fetchPriority={i === 0 ? "high" : undefined}
                          loading={i === 0 ? "eager" : "lazy"}
                          decoding="async"
                          className="h-full w-full object-cover object-center"
                        />
                      </picture>
                    );
                  }

                  return (
                    <Image
                      src={mobile}
                      alt={item.alt_bn ?? item.title_bn}
                      fill
                      priority={i === 0}
                      fetchPriority={i === 0 ? "high" : undefined}
                      quality={70}
                      loading={i === 0 ? undefined : "lazy"}
                      sizes="(max-width: 480px) 420px, (max-width: 768px) 768px, (max-width: 1280px) 1280px, 1920px"
                      className="object-cover object-center"
                    />
                  );
                })()
              ) : (
                <div className="h-full w-full bg-leaf-radial" />
              )}
            </div>
          );
        })}

        {/* overlay — opacity is per-slide, from the admin panel */}
        <div
          className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-r from-ink-950 via-ink-950/70 to-transparent"
          style={{ opacity: (slide.overlay_opacity ?? 45) / 100 }}
          aria-hidden
        />
        <div
          className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-ink-950/85 via-transparent to-transparent"
          aria-hidden
        />

        {/* ---- copy ---- */}
        <div className="absolute inset-0 z-[3] flex">
          <div className={`container-x flex flex-col justify-center pb-10 pt-4 sm:py-6 ${position} ${tone}`}>
            {/* Skip fade-up animation on the initial slide so the heading and
                CTAs paint at opacity: 1 immediately (no LCP/FCP/Speed Index
                delay). Slide headings are <h2>: the homepage owns ONE fixed
                <h1> (in app/(storefront)/page.tsx), so a rotating banner
                never changes the page's primary heading. */}
            <div
              key={slide.id}
              className={`max-w-xl ${hydratedAll || index !== 0 ? "animate-[fade-up_.45s_cubic-bezier(.22,1,.36,1)_both]" : ""}`}
            >
              <h2 className="text-[clamp(1.3rem,3.6vw,2.65rem)] font-extrabold leading-[1.15] tracking-tight drop-shadow-[0_2px_14px_rgba(0,0,0,.45)]">
                {slide.title_bn}
              </h2>

              {slide.subtitle_bn ? (
                <p className="mt-1.5 line-clamp-2 max-w-md text-[clamp(.78rem,1.6vw,.98rem)] leading-relaxed text-white/95 sm:mt-2">
                  {slide.subtitle_bn}
                </p>
              ) : null}

              <div className={`mt-3 flex flex-wrap gap-2 sm:mt-4 ${slide.text_position === "center" ? "justify-center" : slide.text_position === "right" ? "justify-end" : ""}`}>
                {slide.cta_label_bn && slide.cta_href ? (
                  <Link href={slide.cta_href} className="btn-primary min-h-[44px] px-5 text-[13.5px] !shadow-none">
                    {slide.cta_label_bn}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                ) : null}
                {slide.secondary_label_bn && slide.secondary_href ? (
                  <Link
                    href={slide.secondary_href}
                    className="btn min-h-[44px] border border-white/60 bg-black/45 px-5 text-[13.5px] text-white !shadow-none hover:bg-black/65"
                  >
                    {slide.secondary_label_bn}
                  </Link>
                ) : null}
                {/* A banner video has its own watch page (/watch/[id]) — the
                    homepage carousel is not a watch page, so link out to it
                    instead of letting Google only ever see the clip here. */}
                {slide.video_url ? (
                  <Link
                    href={`/watch/${slide.id}`}
                    className="btn min-h-[44px] border border-white/60 bg-black/45 px-5 text-[13.5px] text-white !shadow-none hover:bg-black/65"
                    aria-label="ভিডিওটি বড় করে দেখুন"
                  >
                    <Play className="h-4 w-4" aria-hidden />
                    ভিডিও বড় দেখুন
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* 3D produce ring - the redesign signature layer (desktop only, idle-mounted) */}
        {showRing && !reduceMotion ? <HeroScene compact /> : null}

        {/* ---- arrows ---- */}
        {showArrows && count > 1 ? (
          <>
            <button
              type="button"
              onClick={prev}
              aria-label="আগের স্লাইড"
              className="absolute left-3 top-1/2 z-[4] hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-white/30 bg-black/45 text-white transition hover:bg-black/65 sm:grid"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={next}
              aria-label="পরের স্লাইড"
              className="absolute right-3 top-1/2 z-[4] hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-white/30 bg-black/45 text-white transition hover:bg-black/65 sm:grid"
            >
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          </>
        ) : null}

        {/* ---- controls ---- */}
        {count > 1 ? (
          <div className="absolute bottom-2 left-0 right-0 z-[4]">
            <div className="container-x flex items-center justify-between gap-3">
              {showDots ? (
                <div className="flex items-center" role="group" aria-label="স্লাইড বাছাই">
                  {slides.map((item, i) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={i === index ? "true" : undefined}
                      aria-label={`${i + 1} নম্বর স্লাইড`}
                      onClick={() => go(i)}
                      className="grid min-h-[28px] min-w-[28px] place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <span
                        className={`block h-1.5 rounded-full transition-all ${
                          i === index ? "w-6 bg-limeleaf" : "w-1.5 bg-white/55 hover:bg-white/80"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              ) : (
                <span />
              )}

              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? "চালু করুন" : "বিরতি"}
                className="grid h-8 w-8 place-items-center rounded-full border border-white/35 bg-black/45 text-white transition hover:bg-black/65"
              >
                {paused ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
