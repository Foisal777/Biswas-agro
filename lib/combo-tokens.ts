"use client";

import { useEffect, useState } from "react";
import type { CartBundle } from "@/lib/bundle";

/* ==========================================================================
   lib/combo-tokens.ts — the combo builder's receipts, kept beside the cart
   --------------------------------------------------------------------------
   A `combo_bundles` token proves that some of the cart came from the combo
   builder, and it is the only thing that can earn the 5 % / 8 % tier (see
   lib/bundle.ts and SECTION 63 of ALL_IN_ONE.sql). The tokens are deliberately
   NOT part of lib/cart.tsx:

     • they are not cart lines — removing a product must not need to rewrite
       them, and adding one must not restate the cart;
     • every product page loads the cart context, and the bundle budget on
       /products/[slug] is tight. Token bookkeeping has no business in that
       chunk.

   So they live in their own localStorage key with a tiny in-module store, and
   only the three screens that need them (cart, checkout, combo flows) import
   this file.
   ========================================================================== */

const KEY = "ba_combo_tokens_v1";
const MAX_TOKENS = 12;

let current: CartBundle[] = [];
let loaded = false;
const listeners = new Set<(tokens: CartBundle[]) => void>();

function isUsable(value: unknown): value is CartBundle {
  const b = value as CartBundle | null;
  return Boolean(
    b && typeof b.token === "string" && b.token.length > 8 && Array.isArray(b.lines) && b.token.length <= 64
  );
}

function persist() {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(KEY, JSON.stringify(current));
    }
  } catch {
    /* a full quota must never break the cart */
  }
}

function emit() {
  for (const listener of listeners) listener(current);
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (typeof window === "undefined") return;
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) current = parsed.filter(isUsable).slice(-MAX_TOKENS);
  } catch {
    current = [];
  }
}

/** Every live receipt this browser holds (newest last). */
export function getComboTokens(): CartBundle[] {
  ensureLoaded();
  return current;
}

/** Add (or refresh) a receipt issued by POST /api/combos/custom. */
export function addComboToken(bundle: CartBundle): void {
  ensureLoaded();
  if (!isUsable(bundle)) return;
  current = [...current.filter((b) => b.token !== bundle.token), bundle].slice(-MAX_TOKENS);
  persist();
  emit();
}

/** Drop one receipt the customer no longer wants (e.g. a stale combo). */
export function removeComboToken(token: string): void {
  ensureLoaded();
  current = current.filter((b) => b.token !== token);
  persist();
  emit();
}

/** Forget them all — called when the cart is cleared or an order is placed. */
export function clearComboTokens(): void {
  ensureLoaded();
  current = [];
  persist();
  emit();
}

/** React view of the store: one value, shared by every mounted component. */
export function useComboTokens(): CartBundle[] {
  const [tokens, setTokens] = useState<CartBundle[]>([]);

  useEffect(() => {
    setTokens(getComboTokens());
    listeners.add(setTokens);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      loaded = false;
      current = [];
      setTokens(getComboTokens());
    };
    window.addEventListener("storage", onStorage);

    return () => {
      listeners.delete(setTokens);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return tokens;
}
