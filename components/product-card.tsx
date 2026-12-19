"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Check, Minus, Plus, ShoppingBag } from "lucide-react";
import { useCart } from "@/lib/cart";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { discountPercent, money } from "@/lib/format";
import { StockBadge, StarRating } from "./ui";
import { TiltCard } from "@/components/3d/tilt-card";
import type { CardProduct } from "@/lib/types";
import { DEFAULT_IMAGE } from "@/lib/remote-images";

export function ProductCard({ product, priority = false }: { product: CardProduct; priority?: boolean }) {
  const { isBn, t } = useLocale();
  const cart = useCart();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [imgSrc, setImgSrc] = useState(product.image);

  const qty = cart.qtyOf(product.id);
  const soldOut = product.stock <= 0;
  const off = discountPercent(product.price, product.compare_price);

  const line = {
    id: product.id,
    kind: "product" as const,
    slug: product.slug,
    nameBn: product.name_bn,
    nameEn: product.name_en,
    price: product.price,
    unit: product.unit,
    image: product.image,
    stock: product.stock,
  };

  function addToCart() {
    if (soldOut) return;
    setAdding(true);
    cart.add(line, 1);
    toast.success(
      t("কার্টে যোগ হয়েছে", "Added to cart"),
      t(product.name_bn, product.name_en)
    );
    window.setTimeout(() => setAdding(false), 700);
  }

  return (
    <TiltCard className="h-full" maxTilt={6}>
    <article className="card card-hover group relative flex h-full flex-col overflow-hidden">
      <div className="relative aspect-[4/3] overflow-hidden rounded-t-3xl bg-neu-sunken">
        <Link
          href={`/products/${product.slug}`}
          className="relative block h-full w-full"
        >
          {imgSrc ? (
            <Image
              src={imgSrc}
              onError={() => {
                if (imgSrc !== DEFAULT_IMAGE) setImgSrc(DEFAULT_IMAGE);
              }}
              alt={t(product.name_bn, product.name_en)}
              fill
              quality={70}
              sizes="(max-width: 640px) 46vw, (max-width: 1024px) 31vw, 24vw"
              priority={priority}
              className="object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <span className="grid h-full place-items-center text-4xl" role="img" aria-label={t(product.name_bn, product.name_en)}>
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
                {isBn ? `${off}% ছাড়` : `${off}% off`}
              </span>
            ) : null}
          </div>
          {soldOut ? (
            <span className="badge bg-ink-950/90 text-[#ffd4d0]">
              {t("শেষ", "Sold out")}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <div className="mb-1.5 flex items-center gap-1.5">
          <StarRating value={Number(product.rating)} size={11} />
          <span className="text-[10.5px] text-neu-faint">
            ({product.review_count})
          </span>
        </div>

        <h3 className="text-[14.5px] font-semibold leading-snug">
          <Link href={`/products/${product.slug}`} className="link-underline">
            {t(product.name_bn, product.name_en)}
          </Link>
        </h3>

        {product.farm_source_bn ? (
          <p className="mt-1 line-clamp-1 text-[11.5px] text-neu-muted">
            📍 {product.farm_source_bn}
          </p>
        ) : null}

        <div className="mt-2">
          <StockBadge stock={product.stock} />
        </div>

        <div className="mt-auto pt-3">
          {/* On a two-up phone grid the stepper used to squeeze this column
              until the price broke one character per line. Price keeps its width
              (`min-w-0` + `nowrap`) and the stepper is `shrink-0`, so at worst
              the row wraps — the text never collapses vertically again. */}
          <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1.5">
            <div className="min-w-0 flex-1 whitespace-nowrap leading-tight">
              <p className="text-[15px] font-bold text-neu-accent-strong sm:text-[17px]">
                {money(product.price, isBn)}
                <span className="ml-1 whitespace-nowrap text-[11px] font-medium text-neu-faint">
                  /{product.unit}
                </span>
              </p>
              {product.compare_price && product.compare_price > product.price ? (
                <p className="text-[11px] text-neu-faint line-through">
                  {money(product.compare_price, isBn)}
                </p>
              ) : null}
            </div>

            {qty > 0 ? (
              <div className="neu-inset-xs mt-1.5 flex w-full shrink-0 items-center justify-between gap-1 rounded-full p-0.5 sm:mt-0 sm:w-auto sm:justify-start">
                {/* full-width on phones: − on the left, qty in the middle, + on the
                    right. The minus used to be clipped by the card edge, so the
                    owner could not tell the stepper existed at all. */}
                <button
                  type="button"
                  onClick={() => cart.setQty(product.id, qty - 1)}
                  className="grid h-9 w-9 min-h-[44px] min-w-[44px] place-items-center rounded-full text-neu-accent-strong transition hover:bg-white/80 sm:min-h-9 sm:min-w-9"
                  aria-label={t("কমান", "Decrease")}
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-5 text-center text-xs font-bold text-neu-ink">{qty}</span>
                <button
                  type="button"
                  onClick={() => cart.setQty(product.id, qty + 1)}
                  disabled={qty >= product.stock}
                  className="grid h-9 w-9 min-h-[44px] min-w-[44px] place-items-center rounded-full text-neu-accent-strong transition hover:bg-white/80 disabled:opacity-30 sm:min-h-9 sm:min-w-9"
                  aria-label={t("বাড়ান", "Increase")}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={addToCart}
                disabled={soldOut}
                aria-disabled={soldOut || adding}
                className="btn-primary btn-sm !px-3.5 !py-2.5 whitespace-nowrap aria-disabled:opacity-80"
              >
                {adding ? (
                  <Check className="h-4 w-4" aria-hidden />
                ) : (
                  <ShoppingBag className="h-4 w-4" aria-hidden />
                )}
                <span className="sr-only sm:not-sr-only">{t("কার্টে যোগ", "Add")}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
    </TiltCard>
  );
}

export function ProductGrid({
  products,
  priorityCount = 0,
}: {
  products: CardProduct[];
  priorityCount?: number;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
      {products.map((p, i) => (
        <ProductCard key={p.id} product={p} priority={i < priorityCount} />
      ))}
    </div>
  );
}
