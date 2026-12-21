"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CalendarClock, ChevronLeft, ChevronRight, Leaf } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { discountPercent, money, toBn } from "@/lib/format";
import { formatShortDate } from "@/lib/preorder-helpers";
import type { CardProduct } from "@/lib/types";

const AUTO_INTERVAL_MS = 4500;

/**
 * Homepage "Pre-Order Products" carousel placed between Featured Products and
 * Shop by Category — styled as a crisp 5-column horizontal strip with auto-slide
 * rotation, warm Espresso & Terracotta accents, and pagination dots.
 */
export function PreOrderCarousel({
  products,
  isFlaggedSet,
}: {
  products: CardProduct[];
  /** True when products come directly from admin/seller `is_preorder = true` flags. */
  isFlaggedSet: boolean;
}) {
  const { t, isBn } = useLocale();
  const [page, setPage] = useState(0);
  const [perView, setPerView] = useState(5);
  const [paused, setPaused] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const syncPerView = () => {
      const w = window.innerWidth;
      if (w >= 1024) setPerView(5);
      else if (w >= 640) setPerView(3);
      else setPerView(2);
    };
    syncPerView();
    window.addEventListener("resize", syncPerView);

    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq) {
      setReduceMotion(mq.matches);
      const onChange = (e: MediaQueryListEvent) => setReduceMotion(e.matches);
      mq.addEventListener?.("change", onChange);
      return () => {
        window.removeEventListener("resize", syncPerView);
        mq.removeEventListener?.("change", onChange);
      };
    }
    return () => window.removeEventListener("resize", syncPerView);
  }, []);

  const slides = useMemo(() => {
    if (!products.length) return [];
    const totalPositions = Math.max(1, Math.ceil(products.length / perView));
    const chunks: CardProduct[][] = [];
    for (let i = 0; i < totalPositions; i += 1) {
      const start = i * perView;
      const slice = products.slice(start, start + perView);
      if (slice.length < perView && products.length > perView) {
        // Fill the last desktop row cleanly by wrapping from the start so there are no blank slots.
        chunks.push([...slice, ...products.slice(0, perView - slice.length)]);
      } else {
        chunks.push(slice);
      }
    }
    return chunks;
  }, [products, perView]);

  const pageCount = slides.length;
  const safePage = pageCount > 0 ? page % pageCount : 0;

  useEffect(() => {
    if (page >= pageCount && pageCount > 0) setPage(0);
  }, [page, pageCount]);

  useEffect(() => {
    if (paused || reduceMotion || pageCount <= 1) return;
    const id = window.setInterval(() => {
      setPage((prev) => (prev + 1) % pageCount);
    }, AUTO_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [paused, reduceMotion, pageCount]);

  if (!products.length) return null;

  const viewAllHref = isFlaggedSet ? "/products?preorder=1" : "/products";
  const currentItems = slides[safePage] ?? products.slice(0, perView);

  const prev = () => setPage((p) => (p - 1 + pageCount) % pageCount);
  const next = () => setPage((p) => (p + 1) % pageCount);

  return (
    <section
      className="section container-x"
      aria-labelledby="preorder-heading"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null || pageCount <= 1) return;
        const dx = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
        touchStartX.current = null;
        if (Math.abs(dx) > 40) {
          if (dx < 0) next();
          else prev();
        }
      }}
    >
      {/* Header matching the crisp underline bar + right VIEW ALL ITEMS link */}
      <div className="mb-5 flex items-end justify-between gap-4 border-b border-neu-line/80 pb-3">
        <div>
          <h2
            id="preorder-heading"
            className="text-[20px] font-bold tracking-tight text-neu-ink sm:text-[24px]"
          >
            {t("প্রি-অর্ডার পণ্য", "Pre-Order Products")}
          </h2>
          <div className="mt-2 h-[3px] w-14 rounded-full bg-[#c2410c]" aria-hidden />
        </div>

        <div className="flex items-center gap-3">
          {pageCount > 1 ? (
            <div className="hidden items-center gap-1.5 sm:flex">
              <button
                type="button"
                onClick={prev}
                aria-label={t("আগের পণ্য", "Previous")}
                className="grid h-8 w-8 place-items-center rounded-full border border-neu-line bg-neu-surface text-neu-ink transition hover:border-[#c2410c] hover:text-[#c2410c]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={next}
                aria-label={t("পরের পণ্য", "Next")}
                className="grid h-8 w-8 place-items-center rounded-full border border-neu-line bg-neu-surface text-neu-ink transition hover:border-[#c2410c] hover:text-[#c2410c]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ) : null}

          <Link
            href={viewAllHref}
            className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-bold uppercase tracking-wider text-[#c2410c] transition hover:text-[#9a3412] sm:text-[12.5px]"
          >
            <span>{t("সব দেখুন", "VIEW ALL ITEMS")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
      </div>

      {/* 5-column desktop / 3 tablet / 2 mobile bordered product strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
        {currentItems.map((product, idx) => {
          const off = discountPercent(product.price, product.compare_price);
          const saveAmount =
            product.compare_price && product.compare_price > product.price
              ? Math.round(product.compare_price - product.price)
              : 0;
          const badgeLabel =
            product.preorder_note_bn?.trim() ||
            (isBn ? "প্রি-অর্ডার" : "Pre-Order");

          return (
            <article
              key={`${product.id}-${safePage}-${idx}`}
              className="group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-lg border border-neu-line bg-neu-surface p-2.5 transition duration-300 hover:border-[#c2410c]/55 hover:shadow-[0_10px_28px_-14px_rgba(28,25,23,0.22)] sm:p-3"
            >
              {/* Square image area */}
              <div className="relative aspect-square w-full overflow-hidden rounded-md bg-neu-sunken/70">
                {product.image ? (
                  <Image
                    src={product.image}
                    alt={t(product.name_bn, product.name_en)}
                    fill
                    quality={70}
                    decoding="async"
                    sizes="(max-width: 640px) 46vw, (max-width: 1024px) 31vw, 19vw"
                    className="object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <span
                    className="grid h-full place-items-center text-neu-accent/70"
                    role="img"
                    aria-label={t(product.name_bn, product.name_en)}
                  >
                    <Leaf className="h-7 w-7" strokeWidth={1.75} aria-hidden />
                  </span>
                )}

                {/* Top-left Pre-Order badge */}
                <span className="pointer-events-none absolute left-2 top-2 max-w-[68%] truncate rounded bg-[#c2410c] px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                  {badgeLabel}
                </span>

                {/* Top-right discount stamp (Amber/Espresso, no green) */}
                {off > 0 ? (
                  <div className="pointer-events-none absolute right-2 top-2 flex flex-col items-end gap-1">
                    <span className="rounded bg-[#1c1917] px-1.5 py-0.5 text-[9.5px] font-bold text-[#fbbf24]">
                      {isBn ? `${toBn(off)}% ছাড়` : `Save ${off}%`}
                    </span>
                    {saveAmount > 0 ? (
                      <span className="grid h-10 w-10 place-items-center whitespace-pre-line rounded-full bg-[#9a3412] text-center text-[8.5px] font-bold leading-tight text-white shadow-sm">
                        {isBn ? `৳${toBn(saveAmount)}\nছাড়` : `${saveAmount}tk\nOFF`}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Body */}
              <div className="mt-3 flex flex-1 flex-col">
                <h3 className="line-clamp-2 min-h-[2.6em] text-[13.5px] font-semibold leading-snug text-neu-ink sm:text-[14px]">
                  <Link href={`/products/${product.slug}`} className="card-stretch-link">
                    {t(product.name_bn, product.name_en)}
                  </Link>
                </h3>

                {product.preorder_available_from ? (
                  <p className="mt-1 text-[10.5px] font-medium text-neu-muted">
                    {t("পাওয়া যাবে: ", "Available: ")}
                    {formatShortDate(product.preorder_available_from, isBn)}
                  </p>
                ) : null}

                <div className="mt-auto pt-2">
                  <div className="flex flex-wrap items-baseline gap-1.5">
                    <span className="text-[15px] font-extrabold text-[#c2410c] sm:text-[16px]">
                      {money(product.price, isBn)}
                    </span>
                    {product.compare_price && product.compare_price > product.price ? (
                      <span className="text-[11.5px] text-neu-faint line-through">
                        {money(product.compare_price, isBn)}
                      </span>
                    ) : null}
                  </div>

                  <Link
                    href={`/products/${product.slug}?preorder=1`}
                    className="relative z-[2] mt-2.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded border border-[#c2410c]/70 bg-transparent px-2 text-[12px] font-bold text-[#c2410c] transition hover:bg-[#c2410c] hover:text-white active:scale-[0.98]"
                  >
                    <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{t("প্রি-অর্ডার করুন", "Pre-Order")}</span>
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Pagination dots below matching Screenshot 2 */}
      {pageCount > 1 ? (
        <div
          className="mt-5 flex items-center justify-center gap-2"
          role="tablist"
          aria-label={t("প্রি-অর্ডার পাতা", "Pre-order slides")}
        >
          {Array.from({ length: pageCount }).map((_, idx) => {
            const active = idx === safePage;
            return (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={t(`স্লাইড ${toBn(idx + 1)}`, `Slide ${idx + 1}`)}
                onClick={() => setPage(idx)}
                className={`h-2.5 rounded-full transition-all duration-300 ${
                  active
                    ? "w-7 bg-[#c2410c]"
                    : "w-2.5 border border-[#c2410c]/60 bg-transparent hover:bg-[#c2410c]/20"
                }`}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
