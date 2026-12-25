"use client";

import Image from "next/image";
import Link from "next/link";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  CalendarDays,
  Check,
  Leaf,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Undo2,
  Zap,
} from "lucide-react";
import { useCart } from "@/lib/cart";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { discountPercent, formatDateBn, money } from "@/lib/format";
import { Badge, StarRating } from "@/components/ui";
import { WishlistButton } from "@/components/shop/recently-viewed";
import { ShareLink } from "@/components/share-link";
import { ProductLiveViewers } from "@/components/presence/product-live-viewers";
import type { Product, PublicPaymentMethod } from "@/lib/types";
import type { PreOrderCustomerDefaults } from "@/components/shop/preorder-drawer";

const PreOrderModal = lazy(() =>
  import("@/components/shop/preorder-drawer").then((m) => ({ default: m.PreOrderModal }))
);

export function ProductDetail({
  product,
  categoryName,
  initialSaved = false,
  freeDeliveryOver = 2000,
  initialCustomer,
  paymentMethods,
}: {
  product: Product;
  categoryName: string;
  initialSaved?: boolean;
  freeDeliveryOver?: number;
  initialCustomer?: PreOrderCustomerDefaults;
  paymentMethods?: PublicPaymentMethod[];
}) {
  const { t, isBn } = useLocale();
  const cart = useCart();
  const toast = useToast();

  const gallery = [product.image, ...(product.images ?? [])].filter(Boolean) as string[];
  const images = gallery.length ? Array.from(new Set(gallery)) : [];
  const [active, setActive] = useState(0);
  const [qty, setQty] = useState(1);
  const [tab, setTab] = useState<"desc" | "source" | "delivery">("desc");
  const [preorderOpen, setPreorderOpen] = useState(false);

  /* Pre-order deep links use the `#preorder` fragment, not `?preorder=1`:
     a query-param variant is a separate crawlable duplicate of this page
     (Google evaluated `/products/<slug>?preorder=1` as its own Product
     snippets item), while a fragment never reaches the server. */
  useEffect(() => {
    if (window.location.hash === "#preorder") setPreorderOpen(true);
  }, []);

  const off = discountPercent(product.price, product.compare_price);
  const soldOut = product.stock <= 0;
  const isPreorderOnly = Boolean(product.is_preorder);
  const maxQty = isPreorderOnly ? (product.stock > 0 ? Math.min(product.stock, 999) : 999) : product.stock || 1;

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

  function add() {
    cart.add(line, qty);
    toast.success(
      t(`${qty}টি কার্টে যোগ হয়েছে`, `${qty} added to cart`),
      t(product.name_bn, product.name_en)
    );
  }

  function buyNow() {
    cart.add(line, qty);
    window.location.href = "/checkout";
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr] lg:gap-10">
      {/* gallery */}
      <div>
        <div className="pd-gallery">
          {images[active] ? (
            <Image
              src={images[active]}
              alt={
                isBn
                  ? `${product.name_bn} ${product.unit} — বিশ্বাস এগ্রো`
                  : `${product.name_en} ${product.unit_en} — Bishwas Agro`
              }
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-cover"
            />
          ) : (
                <div className="pc-empty-img">
                  <Leaf className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                </div>
          )}

          <div className="absolute left-3 top-3 flex flex-col gap-1.5">
            {product.badge_bn ? <Badge>{product.badge_bn}</Badge> : null}
            {off > 0 ? (
              <span className="badge bg-amber-400 text-ink-900">{off}% {t("ছাড়", "off")}</span>
            ) : null}
          </div>

          {/* Shares `<page>?ref=<my code>` — a friend who opens it and signs up
              becomes this customer's referral, and every one of their delivered
              orders pays commission. */}
          <ShareLink
            path={`/products/${product.slug}`}
            title={product.name_bn}
            variant="icon"
            className="pd-share"
          />
        </div>

        {images.length > 1 ? (
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {images.map((img, i) => (
              <button
                key={`${img}-${i}`}
                onClick={() => setActive(i)}
                className={`pd-thumb ${
                  i === active ? "border-leaf-400" : "border-white/10 opacity-60 hover:opacity-100"
                }`}
                aria-label={`ছবি ${i + 1}`}
              >
                <Image src={img} alt="" fill sizes="64px" className="object-cover" />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* info */}
      <div>
        <div className="flex items-center gap-2 text-[11.5px] text-sand-100/60">
          <Link href="/categories" className="hover:text-leaf-200">{categoryName}</Link>
          <span>/</span>
          <span className="truncate">{product.name_en}</span>
        </div>

        <h1 className="mt-2 text-[24px] font-bold leading-tight sm:text-[30px]">{product.name_bn}</h1>

        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5">
            <StarRating value={Number(product.rating)} size={14} />
            <span className="text-[12px] text-sand-100/70">
              {Number(product.rating).toFixed(1)} ({product.review_count} {t("রিভিউ", "reviews")})
            </span>
          </span>
          <span className="text-[11.5px] text-sand-100/60">SKU: {product.slug.slice(0, 12).toUpperCase()}</span>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <span className="text-[30px] font-bold leading-none text-leaf-200">
            {money(product.price, isBn)}
          </span>
          <span className="pb-1 text-[12.5px] text-sand-100/60">/ {product.unit}</span>
          {product.compare_price ? (
            <span className="pb-1.5 text-[13px] text-sand-100/60 line-through">
              {money(product.compare_price, isBn)}
            </span>
          ) : null}
        </div>

        <ProductLiveViewers productId={product.id} slug={product.slug} />

        {/* meta */}
        <dl className="pd-meta-grid">
          <div className="pd-meta-item">
            <MapPin className="pd-meta-ico" />
            <div>
              <dt className="pd-meta-dt">{t("খামার", "Farm source")}</dt>
              <dd className="text-[12.5px] font-medium">{product.farm_source_bn ?? "—"}</dd>
            </div>
          </div>
          <div className="pd-meta-item">
            <CalendarDays className="pd-meta-ico" />
            <div>
              <dt className="pd-meta-dt">{t("তোলার তারিখ", "Harvest date")}</dt>
              <dd className="text-[12.5px] font-medium">{formatDateBn(product.harvest_date, isBn)}</dd>
            </div>
          </div>
          <div className="pd-meta-item">
            <ShieldCheck className="pd-meta-ico" />
            <div>
              <dt className="pd-meta-dt">{t("স্টক", "Stock")}</dt>
              <dd className={`text-[12.5px] font-medium ${soldOut ? "text-red-300" : ""}`}>
                {soldOut ? t("স্টকে নেই", "Out of stock") : `${product.stock} ${product.unit} ${t("বাকি", "left")}`}
              </dd>
            </div>
          </div>
          <div className="pd-meta-item">
            <Leaf className="pd-meta-ico" />
            <div>
              <dt className="pd-meta-dt">{t("ইউনিট", "Unit")}</dt>
              <dd className="text-[12.5px] font-medium">{product.unit} ({product.unit_en})</dd>
            </div>
          </div>
        </dl>

        {/* quantity + actions — the two buttons share one shape and height;
            on phones they drop to their own full-width row so neither is
            squeezed into a blob by the stepper next to it. */}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="pd-stepper">
            <button
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              className="pd-qty-btn"
              aria-label={t("কমান", "Decrease")}
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-8 text-center text-sm font-bold">{qty}</span>
            <button
              onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
              className="pd-qty-btn"
              disabled={qty >= maxQty}
              aria-label={t("বাড়ান", "Increase")}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <WishlistButton productId={product.id} initial={initialSaved} />

          <div className="flex w-full gap-3 sm:w-auto sm:flex-1">
            {isPreorderOnly ? (
              <button
                type="button"
                onClick={() => setPreorderOpen(true)}
                className="btn-primary pd-action-btn"
              >
                <CalendarDays className="h-4 w-4 shrink-0" aria-hidden />
                <span>{t("প্রি-অর্ডার করুন (তারিখ ও দিন বেছে নিন)", "Pre-Order (pick delivery date & day)")}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={add}
                  disabled={soldOut}
                  className="btn-ghost pd-action-btn"
                >
                  <ShoppingBag className="h-4 w-4 shrink-0" />
                  {t("কার্টে যোগ করুন", "Add to cart")}
                </button>
                <button
                  type="button"
                  onClick={buyNow}
                  disabled={soldOut}
                  className="btn-primary pd-action-btn"
                >
                  <Zap className="h-4 w-4 shrink-0" />
                  {t("এখনই অর্ডার", "Buy now")}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Regular products also offer optional pre-order (even when sold out). */}
        {!isPreorderOnly ? (
          <button type="button" onClick={() => setPreorderOpen(true)} className="btn-preorder">
            <CalendarDays className="h-4 w-4 shrink-0" aria-hidden />
            <span>{t("প্রি-অর্ডার করুন (তারিখ ও দিন বেছে নিন)", "Pre-Order (pick delivery date & day)")}</span>
          </button>
        ) : null}

        {preorderOpen ? (
          <Suspense fallback={null}>
            <PreOrderModal
              product={product}
              initialQty={qty}
              initialCustomer={initialCustomer}
              paymentMethods={paymentMethods}
              onClose={() => setPreorderOpen(false)}
            />
          </Suspense>
        ) : null}

        {/* assurances */}
        <ul className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {[
            { Icon: Truck, t: t("ঢাকায় আজ ডেলিভারি", "Same-day in Dhaka") },
            { Icon: Undo2, t: t("২৪ ঘণ্টায় রিটার্ন", "24h easy returns") },
            { Icon: ShieldCheck, t: t("কেমিক্যাল মুক্ত", "Chemical-free") },
          ].map(({ Icon, t: label }) => (
            <li key={label} className="pd-assurance">
              <Icon className="h-4 w-4 shrink-0 text-leaf-400" />
              <span className="text-[11.5px] text-sand-100/65">{label}</span>
            </li>
          ))}
        </ul>

        {/* tabs */}
        <div className="mt-7">
          <div className="pd-tab-bar">
            {[
              { key: "desc", label: t("বিবরণ", "Description") },
              { key: "source", label: t("খামার", "Farm source") },
              { key: "delivery", label: t("ডেলিভারি", "Delivery") },
            ].map((tb) => (
              <button
                key={tb.key}
                onClick={() => setTab(tb.key as typeof tab)}
                className={`pd-tab-btn ${
                  tab === tb.key ? "bg-leaf-600 text-white" : "text-sand-100/60 hover:text-sand-100"
                }`}
              >
                {tb.label}
              </button>
            ))}
          </div>

          <div className="mt-4 text-[13.5px] leading-[1.9] text-sand-100/70">
            {tab === "desc" ? (
              <>
                <p>{product.description_bn}</p>
                <ul className="mt-3 space-y-1.5">
                  {[
                    "প্রতিদিন ভোরে সংগ্রহ করা হয় — ফ্রেশত্ব নিশ্চিত",
                    "কোনো ক্ষতিকর কীটনাশক বা রাসায়নিক ব্যবহার নেই",
                    "পরিষ্কার করে প্যাকিং, কোল্ড-চেইন ডেলিভারি",
                  ].map((b) => (
                    <li key={b} className="pd-check-row">
                      <Check className="pd-check-ico" />
                      {b}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            {tab === "source" ? (
              <p>
                এই পণ্যটি সংগ্রহ করা হয়েছে <strong className="text-leaf-200">{product.farm_source_bn ?? "নির্বাচিত খামার"}</strong>{" "}
                থেকে। তোলার তারিখ <strong className="text-leaf-200">{formatDateBn(product.harvest_date, isBn)}</strong>।
                খামারি পরিবারকে বাজার দরের চেয়ে বেশি দাম পরিশোধ করা হয়েছে।
              </p>
            ) : null}

            {tab === "delivery" ? (
              <ul className="space-y-2">
                <li className="pd-check-row"><Check className="pd-check-ico" /> ঢাকা সিটিতে: একই দিনে (সকাল ১০টার আগে অর্ডার করলে)।</li>
                <li className="pd-check-row"><Check className="pd-check-ico" /> ঢাকার বাইরে: ২–৩ কর্মদিবস।</li>
                <li className="pd-check-row"><Check className="pd-check-ico" /> {money(freeDeliveryOver, isBn)}+ অর্ডারে সারা দেশে ফ্রি ডেলিভারি।</li>
                <li className="pd-check-row"><Check className="pd-check-ico" /> পণ্য নষ্ট বা পছন্দ না হলে ২৪ ঘণ্টায় রিটার্ন করুন।</li>
              </ul>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
