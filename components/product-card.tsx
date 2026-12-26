"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarDays, Check, Leaf, MapPin, Minus, Plus, ShoppingBag, Zap } from "lucide-react";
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
    <article className="pc-article group">
      <div className="pc-media">
        {imgSrc ? (
          <Image
            src={imgSrc}
            onError={() => {
              if (imgSrc !== DEFAULT_IMAGE) setImgSrc(DEFAULT_IMAGE);
            }}
            alt={
              isBn
                ? `${product.name_bn} ${product.unit} — বিশ্বাস এগ্রো`
                : `${product.name_en} ${product.unit_en} — Bishwas Agro`
            }
            fill
            quality={70}
            sizes="(max-width: 640px) 46vw, (max-width: 1024px) 31vw, 24vw"
            priority={priority}
            loading={priority ? undefined : "lazy"}
            className="pc-img"
          />
        ) : (
          <span
            className="pc-empty-img"
            role="img"
            aria-label={
              isBn
                ? `${product.name_bn} ${product.unit} — বিশ্বাস এগ্রো`
                : `${product.name_en} ${product.unit_en} — Bishwas Agro`
            }
          >
            <Leaf className="h-6 w-6" strokeWidth={1.75} aria-hidden />
          </span>
        )}

        {/* Badges sit outside <Link> so the image link's accessible name stays the product name. */}
        <div className="pc-badges">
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

      <div className="pc-body">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5">
          <div className="flex items-center gap-1">
            <StarRating value={Number(product.rating)} size={10} />
            <span className="text-[9.5px] leading-none text-neu-faint">
              ({product.review_count})
            </span>
          </div>
          <span className="pc-stock shrink-0">
            <StockBadge stock={product.stock} />
          </span>
        </div>

        <div className="pc-head">
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-[12.5px] font-semibold leading-snug sm:text-[14px]">
              {/* prefetch={true}: the product page is dynamic, so Next's
                  default only warms the loading boundary. Full-route prefetch
                  fetches the RSC payload (data included) while the finger is
                  still travelling, and `experimental.staleTimes` keeps it for
                  30 s — the tap opens the page instead of waiting for it. */}
              <Link
                href={`/products/${product.slug}`}
                className="card-stretch-link"
                prefetch={true}
                title={t(product.name_bn, product.name_en)}
              >
                {t(product.name_bn, product.name_en)}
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
              {money(product.price, isBn)}
              <span className="pc-unit">/{product.unit}</span>
            </p>
            {product.compare_price && product.compare_price > product.price ? (
              <p className="pc-compare-row">
                <span className="line-through">{money(product.compare_price, isBn)}</span>
                <span className="badge-save">
                  {isBn
                    ? `সাশ্রয় ${money(product.compare_price - product.price, true)}`
                    : `Save ${money(product.compare_price - product.price, false)}`}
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
              <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{t("প্রি-অর্ডার করুন", "Pre-Order")}</span>
            </Link>
          ) : soldOut ? (
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="btn-card-buy relative z-[2] mt-2.5 w-full opacity-70"
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{t("স্টকে নেই", "Sold out")}</span>
            </button>
          ) : (
            <div className="card-actions">
              <div className="pc-qa-slot">
                {qty > 0 ? (
                  <div className="card-qty-stepper">
                    <button
                      type="button"
                      onClick={() => cart.setQty(product.id, qty - 1)}
                      className="card-qty-btn"
                      aria-label={t("কমান", "Decrease")}
                    >
                      <Minus className="h-3 w-3 stroke-[2.5]" />
                    </button>
                    <span className="min-w-5 text-center text-[12.5px] font-extrabold tabular-nums tracking-tight text-white">
                      {isBn ? qty.toLocaleString("bn-BD") : qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => cart.setQty(product.id, qty + 1)}
                      disabled={qty >= product.stock}
                      className="card-qty-btn"
                      aria-label={t("বাড়ান", "Increase")}
                    >
                      <Plus className="h-3 w-3 stroke-[2.5]" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={addToCart}
                    aria-disabled={adding}
                    title={t("কার্টে যোগ", "Add to Cart")}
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
