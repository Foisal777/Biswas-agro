import Image from "next/image";
import Link from "next/link";
import { Leaf, MapPin } from "lucide-react";
import { BiText } from "@/components/i18n/bi-text";
import { discountPercent, money } from "@/lib/format";
import type { CardProduct } from "@/lib/types";
import { ServerStarRating, ServerStockBadge } from "./server-ui";

/**
 * Pure Server-Component product card used on the homepage (FeaturedProducts,
 * FreshPicks, and CategoryRails). Zero client React fibers per card — cart
 * actions are handled by a single <HomeCartDelegator /> listener on `/`.
 *
 * Uses pure-CSS <BiText /> so switching `<html data-locale>` flips product
 * names, units, prices, badges, and button copy instantly with zero JS cost.
 */
export function StaticProductCard({ product }: { product: CardProduct }) {
  const soldOut = product.stock <= 0;
  const off = discountPercent(product.price, product.compare_price);
  const payload = JSON.stringify({
    i: product.id,
    s: product.slug,
    b: product.name_bn,
    e: product.name_en,
    p: product.price,
    u: product.unit,
    m: product.image,
    k: product.stock,
  });

  return (
    <article className="card card-hover group relative flex h-full flex-col overflow-hidden">
      <div className="relative aspect-[4/3] overflow-hidden rounded-t-3xl bg-neu-sunken">
        <Link href={`/products/${product.slug}`} className="relative block h-full w-full">
          {product.image ? (
            <Image
              src={product.image}
              alt={product.name_bn}
              fill
              quality={70}
              fetchPriority="low"
              decoding="async"
              sizes="(max-width: 640px) 46vw, (max-width: 1024px) 31vw, 24vw"
              className="object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <span className="grid h-full place-items-center text-neu-accent/70" role="img" aria-label={product.name_bn}>
              <Leaf className="h-6 w-6" strokeWidth={1.75} aria-hidden />
            </span>
          )}
        </Link>

        {/* Badges sit outside <Link> so the image link's accessible name stays the product name. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2.5">
          <div className="flex flex-col items-start gap-1.5">
            {product.badge_bn ? (
              <span className="badge bg-neu-accent text-white shadow-neu-xs">
                {product.badge_bn}
              </span>
            ) : null}
            {off > 0 ? (
              <span className="badge bg-amber-400 text-neu-ink shadow-neu-xs">
                <BiText bn={`${off}% ছাড়`} en={`${off}% off`} />
              </span>
            ) : null}
          </div>
          {soldOut ? (
            <span className="badge bg-ink-950/90 text-[#ffd4d0]">
              <BiText bn="শেষ" en="Sold out" />
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <div className="mb-1.5 flex items-center gap-1.5">
          <ServerStarRating value={Number(product.rating)} size={11} />
          <span className="text-[10.5px] text-neu-faint">({product.review_count})</span>
        </div>

        <h3 className="text-[14.5px] font-semibold leading-snug">
          <Link href={`/products/${product.slug}`} className="link-underline">
            <BiText bn={product.name_bn} en={product.name_en} />
          </Link>
        </h3>

        {product.farm_source_bn ? (
          <p className="mt-1 flex items-center gap-1 text-[11.5px] text-neu-muted">
            <MapPin className="h-4 w-4 shrink-0 text-neu-accent" strokeWidth={1.75} aria-hidden />
            <span className="line-clamp-1">{product.farm_source_bn}</span>
          </p>
        ) : null}

        <div className="mt-2">
          <ServerStockBadge stock={product.stock} />
        </div>

        <div className="mt-auto pt-3">
          <div className="min-w-0 whitespace-nowrap leading-tight">
            <p className="text-[15.5px] font-bold text-neu-accent-strong sm:text-[17px]">
              <BiText bn={money(product.price, true)} en={money(product.price, false)} />
              <span className="ml-1 whitespace-nowrap text-[11px] font-medium text-neu-faint">
                /<BiText bn={product.unit} en={product.unit_en ?? product.unit} />
              </span>
            </p>
            {product.compare_price && product.compare_price > product.price ? (
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-neu-faint">
                <span className="line-through">
                  <BiText
                    bn={money(product.compare_price, true)}
                    en={money(product.compare_price, false)}
                  />
                </span>
                <span className="badge-save">
                  <BiText
                    bn={`সাশ্রয় ${money(product.compare_price - product.price, true)}`}
                    en={`Save ${money(product.compare_price - product.price, false)}`}
                  />
                </span>
              </p>
            ) : null}
          </div>

          {soldOut ? (
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="btn-card-buy mt-2.5 w-full opacity-70"
            >
              <svg className="pointer-events-none h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <use href="#ba-bag" />
              </svg>
              <span>
                <BiText bn="স্টকে নেই" en="Sold out" />
              </span>
            </button>
          ) : (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <div data-qa-slot={product.id} data-qa-max={product.stock} className="min-w-[112px] flex-1">
                <button type="button" data-qa={payload} className="btn-card-cart">
                  <svg className="pointer-events-none h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <use href="#ba-bag" />
                  </svg>
                  <span data-qa-label="">
                    <BiText bn="কার্টে যোগ" en="Add to Cart" />
                  </span>
                </button>
              </div>
              <button type="button" data-buy-now={product.id} className="btn-card-buy">
                <svg className="pointer-events-none h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <use href="#ba-bolt" />
                </svg>
                <span>
                  <BiText bn="এখনই কিনুন" en="Buy now" />
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
