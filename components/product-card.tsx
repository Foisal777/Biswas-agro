"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Leaf, MapPin, Minus, Plus, ShoppingBag, Zap } from "lucide-react";
import { useCart } from "@/lib/cart";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { discountPercent, money } from "@/lib/format";
import { StockBadge, StarRating } from "./ui";
import { TiltCard } from "@/components/3d/tilt-card";
import type { CardProduct } from "@/lib/types";
import { DEFAULT_IMAGE } from "@/lib/remote-images";

export function ProductCard({ product, priority = false }: { product: CardProduct; priority?: boolean }) {
  const router = useRouter();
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

  function buyNow() {
    if (soldOut) return;
    if (qty === 0) {
      cart.add(line, 1);
    }
    router.push("/checkout");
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
            <span className="grid h-full place-items-center text-neu-accent/70" role="img" aria-label={t(product.name_bn, product.name_en)}>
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
          <p className="mt-1 flex items-center gap-1 text-[11.5px] text-neu-muted">
            <MapPin className="h-4 w-4 shrink-0 text-neu-accent" strokeWidth={1.75} aria-hidden />
            <span className="line-clamp-1">{product.farm_source_bn}</span>
          </p>
        ) : null}

        <div className="mt-2">
          <StockBadge stock={product.stock} />
        </div>

        <div className="mt-auto pt-3">
          <div className="min-w-0 whitespace-nowrap leading-tight">
            <p className="text-[15.5px] font-bold text-neu-accent-strong sm:text-[17px]">
              {money(product.price, isBn)}
              <span className="ml-1 whitespace-nowrap text-[11px] font-medium text-neu-faint">
                /{product.unit}
              </span>
            </p>
            {product.compare_price && product.compare_price > product.price ? (
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-neu-faint">
                <span className="line-through">{money(product.compare_price, isBn)}</span>
                <span className="badge-save">
                  {isBn
                    ? `সাশ্রয় ${money(product.compare_price - product.price, true)}`
                    : `Save ${money(product.compare_price - product.price, false)}`}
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
              <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden />
              <span>{t("স্টকে নেই", "Sold out")}</span>
            </button>
          ) : (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <div className="min-w-[112px] flex-1">
                {qty > 0 ? (
                  <div className="card-qty-stepper">
                    <button
                      type="button"
                      onClick={() => cart.setQty(product.id, qty - 1)}
                      className="card-qty-btn"
                      aria-label={t("কমান", "Decrease")}
                    >
                      <Minus className="h-3.5 w-3.5 stroke-[2.5]" />
                    </button>
                    <span className="min-w-6 text-center text-[14px] font-extrabold tabular-nums tracking-tight text-white">
                      {isBn ? qty.toLocaleString("bn-BD") : qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => cart.setQty(product.id, qty + 1)}
                      disabled={qty >= product.stock}
                      className="card-qty-btn"
                      aria-label={t("বাড়ান", "Increase")}
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={addToCart}
                    aria-disabled={adding}
                    className="btn-card-cart"
                  >
                    {adding ? (
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    ) : (
                      <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    )}
                    <span>{t("কার্টে যোগ", "Add to Cart")}</span>
                  </button>
                )}
              </div>
              <button type="button" onClick={buyNow} className="btn-card-buy">
                <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>{t("এখনই কিনুন", "Buy now")}</span>
              </button>
            </div>
          )}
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
