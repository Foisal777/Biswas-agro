"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, CalendarClock, ChevronLeft, ChevronRight, Leaf, MapPin } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { discountPercent, money, toBn } from "@/lib/format";
import { formatShortDate } from "@/lib/preorder-helpers";
import { StarRating } from "@/components/ui";
import type { CardProduct } from "@/lib/types";

const AUTO_MS = 3800;
const SLIDE_MS = 650;

export function PreOrderCarousel({
  products,
  isFlaggedSet,
}: {
  products: CardProduct[];
  isFlaggedSet: boolean;
}) {
  const { t, isBn } = useLocale();
  const [perView, setPerView] = useState(4);
  const [index, setIndex] = useState(0);
  const [instant, setInstant] = useState(false);
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0);
  const [rm, setRm] = useState(false);
  const touchX = useRef<number | null>(null);
  const wrapRef = useRef<number | null>(null);

  const count = products.length;
  const canRotate = count > 1;

  useEffect(() => {
    const sync = () => {
      const w = window.innerWidth;
      setPerView(w >= 1280 ? 4 : w >= 1024 ? 3 : 2);
    };
    sync();
    window.addEventListener("resize", sync);
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const onMq = (e: MediaQueryListEvent) => setRm(e.matches);
    if (mq) {
      setRm(mq.matches);
      mq.addEventListener?.("change", onMq);
    }
    return () => {
      window.removeEventListener("resize", sync);
      mq?.removeEventListener?.("change", onMq);
      if (wrapRef.current) window.clearTimeout(wrapRef.current);
    };
  }, []);

  const clearWrap = () => {
    if (wrapRef.current) {
      window.clearTimeout(wrapRef.current);
      wrapRef.current = null;
    }
  };

  const snapZero = () => {
    clearWrap();
    wrapRef.current = window.setTimeout(
      () => {
        setInstant(true);
        setIndex(0);
        requestAnimationFrame(() => requestAnimationFrame(() => setInstant(false)));
      },
      rm ? 30 : SLIDE_MS + 40
    );
  };

  const next = () => {
    if (!canRotate) return;
    setInstant(false);
    setIndex((p) => {
      if (p >= count) return 1;
      const n = p + 1;
      if (n === count) snapZero();
      return n;
    });
    setTick((n) => n + 1);
  };

  const prev = () => {
    if (!canRotate) return;
    clearWrap();
    if (index === 0) {
      setInstant(true);
      setIndex(count);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          setInstant(false);
          setIndex(count - 1);
        })
      );
    } else {
      setInstant(false);
      setIndex((p) => Math.max(0, p - 1));
    }
    setTick((n) => n + 1);
  };

  useEffect(() => {
    if (!canRotate || paused) return;
    const id = window.setInterval(() => {
      if (!document.hidden) next();
    }, AUTO_MS);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRotate, paused, count, rm, tick]);

  if (!count) return null;

  const track = canRotate ? [...products, ...products.slice(0, Math.min(perView, count))] : products;
  const slots = track.length;
  const visible = Math.min(perView, slots);
  const activeDot = index % count;

  return (
    <section className="section container-x" aria-labelledby="preorder-heading">
      <div className="pre-head">
        <div>
          <h2 id="preorder-heading" className="text-[20px] font-bold tracking-tight text-neu-ink sm:text-[24px]">
            {t("প্রি-অর্ডার পণ্য", "Pre-Order Products")}
          </h2>
          <div className="mt-2 h-[3px] w-14 rounded-full bg-[#c2410c]" aria-hidden />
        </div>
        <div className="flex items-center gap-3">
          {canRotate ? (
            <div className="hidden items-center gap-1.5 sm:flex">
              <button type="button" onClick={prev} aria-label={t("আগের পণ্য", "Previous")} className="pre-arrow">
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" onClick={next} aria-label={t("পরের পণ্য", "Next")} className="pre-arrow">
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ) : null}
          <Link
            href={isFlaggedSet ? "/products?preorder=1" : "/products"}
            className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-bold uppercase tracking-wider text-[#c2410c] hover:text-[#9a3412] sm:text-[12.5px]"
          >
            <span>{t("সব দেখুন", "VIEW ALL")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
      </div>

      <div
        className="-mx-1.5 overflow-x-clip py-2 sm:-mx-2"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
        onTouchStart={(e) => {
          setPaused(true);
          touchX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchX.current !== null && canRotate) {
            const dx = (e.changedTouches[0]?.clientX ?? touchX.current) - touchX.current;
            touchX.current = null;
            if (Math.abs(dx) > 40) (dx < 0 ? next : prev)();
          }
          setPaused(false);
        }}
      >
        <div
          className="flex will-change-transform"
          style={{
            width: `${(slots / visible) * 100}%`,
            transform: `translate3d(-${(index / slots) * 100}%, 0, 0)`,
            transition: instant || rm ? "none" : `transform ${SLIDE_MS}ms cubic-bezier(0.22,1,0.36,1)`,
          }}
        >
          {track.map((p, i) => {
            const off = discountPercent(p.price, p.compare_price);
            return (
              <div key={`${p.id}-${i}`} className="shrink-0 px-1.5 sm:px-2" style={{ width: `${100 / slots}%` }}>
                <article className="pc-article group">
                  <div className="pc-media">
                    {p.image ? (
                      <Image
                        src={p.image}
                        alt={t(p.name_bn, p.name_en)}
                        fill
                        quality={70}
                        decoding="async"
                        sizes="(max-width: 1024px) 46vw, (max-width: 1280px) 31vw, 24vw"
                        className="pc-img"
                      />
                    ) : (
                      <span className="pc-empty-img" role="img" aria-label={t(p.name_bn, p.name_en)}>
                        <Leaf className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                      </span>
                    )}
                    <div className="pc-badges">
                      <div className="flex flex-col items-start gap-1.5">
                        <span className="badge max-w-[150px] truncate bg-neu-accent text-white shadow-neu-xs">
                          {p.preorder_note_bn?.trim() || (isBn ? "প্রি-অর্ডার" : "Pre-Order")}
                        </span>
                        {off > 0 ? (
                          <span className="badge bg-amber-400 text-neu-ink shadow-neu-xs">
                            {isBn ? `${toBn(off)}% ছাড়` : `${off}% off`}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="pc-body">
                    <div className="mb-1.5 flex items-center gap-1.5">
                      <StarRating value={Number(p.rating)} size={11} />
                      <span className="text-[10.5px] text-neu-faint">({p.review_count})</span>
                    </div>
                    <div className="pc-head">
                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-neu-ink sm:text-[14.5px]">
                          <Link href={`/products/${p.slug}`} className="card-stretch-link">
                            {t(p.name_bn, p.name_en)}
                          </Link>
                        </h3>
                        {p.farm_source_bn ? (
                          <p className="mt-0.5 flex items-center gap-0.5 text-[10.5px] text-neu-muted sm:text-[11px]">
                            <MapPin className="h-3 w-3 shrink-0 text-neu-accent" strokeWidth={1.75} aria-hidden />
                            <span className="line-clamp-1">{p.farm_source_bn}</span>
                          </p>
                        ) : null}
                      </div>
                      <div className="pc-price-col">
                        <p className="pc-price">
                          {money(p.price, isBn)}
                          <span className="pc-unit">/{p.unit}</span>
                        </p>
                        {p.compare_price && p.compare_price > p.price ? (
                          <p className="pc-compare-row">
                            <span className="line-through">{money(p.compare_price, isBn)}</span>
                            <span className="badge-save">
                              {isBn
                                ? `সাশ্রয় ${money(p.compare_price - p.price, true)}`
                                : `Save ${money(p.compare_price - p.price, false)}`}
                            </span>
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-1.5">
                      <span className="badge-save inline-flex items-center gap-1">
                        <CalendarClock className="h-3 w-3 shrink-0" aria-hidden />
                        {p.preorder_available_from
                          ? formatShortDate(p.preorder_available_from, isBn)
                          : t("তারিখ বেছে প্রি-অর্ডার", "Pick date")}
                      </span>
                    </div>
                    <div className="mt-auto">
                      <Link href={`/products/${p.slug}?preorder=1`} className="btn-card-buy relative z-[2] mt-2.5 w-full">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span>{t("প্রি-অর্ডার করুন", "Pre-Order")}</span>
                      </Link>
                    </div>
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      </div>

      {canRotate ? (
        <div
          className="mt-2 flex flex-wrap items-center justify-center gap-0.5 sm:mt-3"
          role="tablist"
          aria-label={t("প্রি-অর্ডার স্লাইড", "Slides")}
        >
          {products.map((p, idx) => {
            const active = idx === activeDot;
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`${idx + 1}`}
                onClick={() => {
                  clearWrap();
                  setInstant(false);
                  setIndex(idx);
                  setTick((n) => n + 1);
                }}
                className="pre-dot"
              >
                <span
                  className={`pre-dot-pill ${active ? "w-6 bg-[#c2410c]/25" : "w-1.5 bg-[#c2410c]/40"}`}
                  aria-hidden
                >
                  {active ? (
                    <span
                      key={`${activeDot}-${tick}`}
                      className="preorder-dot-progress block h-full w-full origin-left rounded-full bg-[#c2410c]"
                      style={{ animationDuration: `${AUTO_MS}ms`, animationPlayState: paused ? "paused" : "running" }}
                    />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
