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
    <article className="pc-article group">
      <div className="pc-media">
        {product.image ? (
          <Image
            src={product.image}
            alt={product.name_bn}
            fill
            quality={70}
            loading="lazy"
            fetchPriority="low"
            decoding="async"
            sizes="(max-width: 640px) 46vw, (max-width: 1024px) 31vw, 24vw"
            className="pc-img"
          />
        ) : (
          <span className="pc-empty-img" role="img" aria-label={product.name_bn}>
            <Leaf className="h-6 w-6" strokeWidth={1.75} aria-hidden />
          </span>
        )}

        {/* Badges sit outside <Link> so the image link's accessible name stays the product name. */}
        <div className="pc-badges">
          <div className="flex flex-col items-start gap-1">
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

      <div className="pc-body">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5">
          <div className="flex items-center gap-1">
            <ServerStarRating value={Number(product.rating)} size={10} />
            <span className="text-[9.5px] leading-none text-neu-faint">({product.review_count})</span>
          </div>
          <span className="pc-stock shrink-0">
            <ServerStockBadge stock={product.stock} />
          </span>
        </div>

        <div className="pc-head">
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-[12.5px] font-semibold leading-snug sm:text-[14px]">
              {/* prefetch: full-route prefetch so the product page (dynamic)
                  is already in the client router cache when the tap lands —
                  see `experimental.staleTimes` in next.config.ts. */}
              <Link
                href={`/products/${product.slug}`}
                className="card-stretch-link"
                prefetch={true}
                title={product.name_bn}
              >
                <BiText bn={product.name_bn} en={product.name_en} />
              </Link>
            </h3>

            {product.farm_source_bn ? (
              <p className="mt-0.5 flex items-center gap-0.5 text-[10px] leading-tight text-neu-muted sm:text-[11px]">
                <MapPin className="h-3 w-3 shrink-0 text-neu-accent" strokeWidth={1.75} aria-hidden />
                <span className="line-clamp-1">{product.farm_source_bn}</span>
              </p>
            ) : null}
          </div>

          <div className="pc-price-col">
            <p className="pc-price">
              <BiText bn={money(product.price, true)} en={money(product.price, false)} />
              <span className="pc-unit">
                /<BiText bn={product.unit} en={product.unit_en ?? product.unit} />
              </span>
            </p>
            {product.compare_price && product.compare_price > product.price ? (
              <p className="pc-compare-row">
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
        </div>

        <div className="mt-auto">
          {product.is_preorder ? (
            <Link
              href={`/products/${product.slug}#preorder`}
              className="btn-card-buy relative z-[2] mt-2.5 w-full"
            >
              <svg className="pointer-events-none h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
              <span>
                <BiText bn="প্রি-অর্ডার করুন" en="Pre-Order" />
              </span>
            </Link>
          ) : soldOut ? (
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="btn-card-buy relative z-[2] mt-2.5 w-full opacity-70"
            >
              <svg className="pointer-events-none h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <use href="#ba-bag" />
              </svg>
              <span>
                <BiText bn="স্টকে নেই" en="Sold out" />
              </span>
            </button>
          ) : (
            <div className="card-actions">
              <div data-qa-slot={product.id} data-qa-max={product.stock} className="pc-qa-slot">
                <button type="button" data-qa={payload} title="কার্টে যোগ" className="btn-card-cart">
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
