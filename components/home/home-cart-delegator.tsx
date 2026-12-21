"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useCart } from "@/lib/cart";
import { toBn } from "@/lib/format";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";

type CompactProductPayload = {
  i: string; // id
  s: string; // slug
  b: string; // name_bn
  e: string; // name_en
  p: number; // price
  u: string; // unit
  m: string | null; // image
  k: number; // stock
};

/**
 * Single delegated listener powering Add-to-Cart, Buy-now, and quantity
 * controls on all ~44 server-rendered StaticProductCards on `/`. Eliminates
 * ~44 client React fibers (~176 hook/context subscriptions) from initial
 * hydration while keeping full interactive parity (add, quick checkout, toast,
 * live qty badge, decrement/increment).
 */
export function HomeCartDelegator() {
  const router = useRouter();
  const cart = useCart();
  const { t, locale } = useLocale();
  const toast = useToast();
  const routerRef = useRef(router);
  const cartRef = useRef(cart);
  const tRef = useRef(t);
  const toastRef = useRef(toast);
  routerRef.current = router;
  cartRef.current = cart;
  tRef.current = t;
  toastRef.current = toast;

  useEffect(() => {
    const parsePayload = (btn: HTMLButtonElement | null): CompactProductPayload | null => {
      const raw = btn?.getAttribute("data-qa");
      if (!raw) return null;
      try {
        return JSON.parse(raw) as CompactProductPayload;
      } catch {
        return null;
      }
    };

    const onClick = (ev: MouseEvent) => {
      const rawTarget = ev.target;
      const target =
        rawTarget instanceof Element
          ? rawTarget
          : (rawTarget as Node | null)?.parentElement ?? null;
      if (!target) return;

      const decBtn = target.closest<HTMLButtonElement>("button[data-qa-dec]");
      if (decBtn) {
        const id = decBtn.getAttribute("data-qa-dec");
        if (!id) return;
        const current = cartRef.current.qtyOf(id);
        cartRef.current.setQty(id, Math.max(0, current - 1));
        return;
      }

      const incBtn = target.closest<HTMLButtonElement>("button[data-qa-inc]");
      if (incBtn) {
        const id = incBtn.getAttribute("data-qa-inc");
        const max = Number(incBtn.getAttribute("data-qa-max") ?? 0);
        if (!id) return;
        const current = cartRef.current.qtyOf(id);
        if (max <= 0 || current < max) {
          cartRef.current.setQty(id, current + 1);
        }
        return;
      }

      const buyBtn = target.closest<HTMLButtonElement>("button[data-buy-now]");
      if (buyBtn && !buyBtn.disabled) {
        const card = buyBtn.closest("article");
        const siblingAdd = card?.querySelector<HTMLButtonElement>("button[data-qa]") ?? null;
        const p = parsePayload(siblingAdd);
        if (!p || p.k <= 0) return;
        if (cartRef.current.qtyOf(p.i) === 0) {
          cartRef.current.add(
            {
              id: p.i,
              kind: "product",
              slug: p.s,
              nameBn: p.b,
              nameEn: p.e,
              price: p.p,
              unit: p.u,
              image: p.m,
              stock: p.k,
            },
            1
          );
        }
        routerRef.current.push("/checkout");
        return;
      }

      const addBtn = target.closest<HTMLButtonElement>("button[data-qa]");
      if (!addBtn || addBtn.disabled) return;
      const p = parsePayload(addBtn);
      if (!p || p.k <= 0) return;

      cartRef.current.add(
        {
          id: p.i,
          kind: "product",
          slug: p.s,
          nameBn: p.b,
          nameEn: p.e,
          price: p.p,
          unit: p.u,
          image: p.m,
          stock: p.k,
        },
        1
      );
      toastRef.current.success(
        tRef.current("কার্টে যোগ হয়েছে", "Added to cart"),
        tRef.current(p.b, p.e)
      );
    };

    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // Keep button labels/steppers in sync with the cart. Anonymous first load has
  // zero items in the cart, so this effect performs no DOM mutations on mount.
  const prevHasItemsRef = useRef(false);
  useEffect(() => {
    const hasItems = cart.items.length > 0;
    if (!hasItems && !prevHasItemsRef.current && locale === "bn") return;
    prevHasItemsRef.current = hasItems;

    const addLabel = locale === "bn" ? "কার্টে যোগ" : "Add to Cart";
    const decLabel = locale === "bn" ? "কমান" : "Decrease";
    const incLabel = locale === "bn" ? "বাড়ান" : "Increase";

    const slots = document.querySelectorAll<HTMLElement>("[data-qa-slot]");
    slots.forEach((slot) => {
      const id = slot.getAttribute("data-qa-slot");
      if (!id) return;
      const qty = cart.qtyOf(id);
      const addBtn = slot.querySelector<HTMLButtonElement>("button[data-qa]");
      let stepper = slot.querySelector<HTMLElement>("[data-qa-stepper]");

      if (qty > 0 && addBtn) {
        const max = Number(slot.getAttribute("data-qa-max") ?? 0);
        // `.btn` + `flex` overrides the UA `[hidden]` rule, so hide via
        // class + inline style too — never render Add to Cart beside the stepper.
        addBtn.hidden = true;
        addBtn.classList.add("hidden");
        addBtn.style.display = "none";
        if (!stepper) {
          stepper = document.createElement("div");
          stepper.setAttribute("data-qa-stepper", "1");
          stepper.className = "card-qty-stepper";

          const dec = document.createElement("button");
          dec.type = "button";
          dec.setAttribute("data-qa-dec", id);
          dec.className = "card-qty-btn text-[18px] font-bold leading-none";
          dec.textContent = "−";

          const count = document.createElement("span");
          count.setAttribute("data-qa-count", "1");
          count.className =
            "min-w-6 text-center text-[14px] font-extrabold tabular-nums tracking-tight text-white";

          const inc = document.createElement("button");
          inc.type = "button";
          inc.setAttribute("data-qa-inc", id);
          inc.setAttribute("data-qa-max", String(max));
          inc.className = "card-qty-btn text-[18px] font-bold leading-none";
          inc.textContent = "+";

          stepper.append(dec, count, inc);
          slot.appendChild(stepper);
        }
        const dec = stepper.querySelector<HTMLButtonElement>("button[data-qa-dec]");
        const inc = stepper.querySelector<HTMLButtonElement>("button[data-qa-inc]");
        const count = stepper.querySelector<HTMLElement>("[data-qa-count]");
        if (dec) dec.setAttribute("aria-label", decLabel);
        if (inc) {
          inc.setAttribute("aria-label", incLabel);
          inc.disabled = max > 0 && qty >= max;
        }
        if (count) count.textContent = locale === "bn" ? toBn(qty) : String(qty);
      } else {
        if (stepper) stepper.remove();
        if (addBtn) {
          addBtn.hidden = false;
          addBtn.classList.remove("hidden");
          addBtn.style.display = "";
          const labelSpan = addBtn.querySelector<HTMLElement>("[data-qa-label]");
          if (labelSpan && !labelSpan.querySelector(".loc-bn")) {
            labelSpan.textContent = addLabel;
          }
        }
      }
    });
  }, [cart, cart.items, locale]);

  return null;
}
