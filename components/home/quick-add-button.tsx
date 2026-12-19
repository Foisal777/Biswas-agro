"use client";

import { useState } from "react";
import { Check, Minus, Plus, ShoppingBag } from "lucide-react";
import { useCart } from "@/lib/cart";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";

export type QuickAddItem = {
  id: string;
  slug: string;
  nameBn: string;
  nameEn: string;
  price: number;
  unit: string;
  image: string | null;
  stock: number;
};

/**
 * Tiny client island for homepage product cards — only the Add/Stepper button
 * hydrates, keeping the card image, badges, title, rating, and price pure SSR.
 */
export function QuickAddButton({ item }: { item: QuickAddItem }) {
  const { t } = useLocale();
  const cart = useCart();
  const toast = useToast();
  const [adding, setAdding] = useState(false);

  const qty = cart.qtyOf(item.id);
  const soldOut = item.stock <= 0;

  function addToCart() {
    if (soldOut) return;
    setAdding(true);
    cart.add(
      {
        id: item.id,
        kind: "product",
        slug: item.slug,
        nameBn: item.nameBn,
        nameEn: item.nameEn,
        price: item.price,
        unit: item.unit,
        image: item.image,
        stock: item.stock,
      },
      1
    );
    toast.success(t("কার্টে যোগ হয়েছে", "Added to cart"), t(item.nameBn, item.nameEn));
    window.setTimeout(() => setAdding(false), 700);
  }

  if (qty > 0) {
    return (
      <div className="neu-inset-xs mt-1.5 flex w-full shrink-0 items-center justify-between gap-1 rounded-full p-0.5 sm:mt-0 sm:w-auto sm:justify-start">
        <button
          type="button"
          onClick={() => cart.setQty(item.id, qty - 1)}
          className="grid h-9 w-9 min-h-[44px] min-w-[44px] place-items-center rounded-full text-neu-accent-strong transition hover:bg-white/80 sm:min-h-9 sm:min-w-9"
          aria-label={t("কমান", "Decrease")}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="min-w-5 text-center text-xs font-bold text-neu-ink">{qty}</span>
        <button
          type="button"
          onClick={() => cart.setQty(item.id, qty + 1)}
          disabled={qty >= item.stock}
          className="grid h-9 w-9 min-h-[44px] min-w-[44px] place-items-center rounded-full text-neu-accent-strong transition hover:bg-white/80 disabled:opacity-30 sm:min-h-9 sm:min-w-9"
          aria-label={t("বাড়ান", "Increase")}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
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
  );
}
