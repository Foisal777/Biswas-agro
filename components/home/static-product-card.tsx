import Image from "next/image";
import Link from "next/link";
import { discountPercent, money } from "@/lib/format";
import type { CardProduct } from "@/lib/types";
import { QuickAddButton } from "./quick-add-button";
import { ServerStarRating, ServerStockBadge } from "./server-ui";

/**
 * Pure Server-Component product card used on the homepage (FeaturedProducts,
 * FreshPicks, and CategoryRails). Removes 40x TiltCard, useState, and context
 * subscriptions from initial hydration — cutting both mobile and desktop TBT.
 */
export function StaticProductCard({ product }: { product: CardProduct }) {
  const soldOut = product.stock <= 0;
  const off = discountPercent(product.price, product.compare_price);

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
              sizes="(max-width: 640px) 46vw, (max-width: 1024px) 31vw, 24vw"
              className="object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <span className="grid h-full place-items-center text-4xl" role="img" aria-label={product.name_bn}>
              🌿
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
                {off}% ছাড়
              </span>
            ) : null}
          </div>
          {soldOut ? (
            <span className="badge bg-ink-950/90 text-[#ffd4d0]">শেষ</span>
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
            {product.name_bn}
          </Link>
        </h3>

        {product.farm_source_bn ? (
          <p className="mt-1 line-clamp-1 text-[11.5px] text-neu-muted">
            📍 {product.farm_source_bn}
          </p>
        ) : null}

        <div className="mt-2">
          <ServerStockBadge stock={product.stock} />
        </div>

        <div className="mt-auto pt-3">
          <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1.5">
            <div className="min-w-0 flex-1 whitespace-nowrap leading-tight">
              <p className="text-[15px] font-bold text-neu-accent-strong sm:text-[17px]">
                {money(product.price, true)}
                <span className="ml-1 whitespace-nowrap text-[11px] font-medium text-neu-faint">
                  /{product.unit}
                </span>
              </p>
              {product.compare_price && product.compare_price > product.price ? (
                <p className="text-[11px] text-neu-faint line-through">
                  {money(product.compare_price, true)}
                </p>
              ) : null}
            </div>

            <QuickAddButton
              item={{
                id: product.id,
                slug: product.slug,
                nameBn: product.name_bn,
                nameEn: product.name_en,
                price: product.price,
                unit: product.unit,
                image: product.image,
                stock: product.stock,
              }}
            />
          </div>
        </div>
      </div>
    </article>
  );
}
