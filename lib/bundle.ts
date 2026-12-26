/* ==========================================================================
   lib/bundle.ts — the combo-builder's discount, computed (never trusted)
   --------------------------------------------------------------------------
   The builder at /combos/build promises a tier in plain Bangla:

       ৪টি আইটেমে ৫% · ৭টির বেশিতে ৮% · সর্বোচ্চ ৳৩০০

   That promise used to be a preview only: the cart received ordinary product
   lines, and `place_order()` priced them at full price, so the customer paid
   more than the builder had just shown. Two things were wrong with the old
   shape of it:

     • the amount existed only in the browser, and
     • a saved combo (reordered from /account/combos) went back through the
       cart as plain lines, so even a "preview" was gone.

   The rule now lives on the server, inside `place_order()`, and is derived
   from the cart itself — how many items, and what they cost. The browser can
   send any price it likes; the database ignores it. `lib/bundle.ts` is the
   mirror of `public.bundle_percent()` / `public.bundle_discount()` so the
   previews (cart, checkout, builder) agree with what the server will charge.
   `npm run test:pricing` asserts the two sides produce identical numbers.

   KEEP IN STEP WITH: supabase/sql/ALL_IN_ONE.sql → public.bundle_discount()
   ========================================================================== */

/** 4+ items → 5%, 7+ items → 8%. */
export const BUNDLE_TIERS = [
  { minItems: 7, percent: 8 },
  { minItems: 4, percent: 5 },
] as const;

/** The tier cap the builder prints: "সর্বোচ্চ ৳৩০০". */
export const BUNDLE_MAX_DISCOUNT = 300;

export function bundlePercent(totalQty: number): number {
  const qty = Number.isFinite(totalQty) ? totalQty : 0;
  for (const tier of BUNDLE_TIERS) {
    if (qty >= tier.minItems) return tier.percent;
  }
  return 0;
}

function round2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

/**
 * The discount for a cart. `subtotal` is the product value before delivery and
 * before coupon — exactly what the SQL function receives.
 */
export function computeBundleDiscount(totalQty: number, subtotal: number): number {
  const pct = bundlePercent(totalQty);
  if (pct <= 0) return 0;
  const base = Math.max(0, round2(subtotal));
  return round2(Math.min(BUNDLE_MAX_DISCOUNT, (base * pct) / 100));
}

/** How many items are in a cart of `{ quantity }` lines. */
export function bundleItemCount(lines: { quantity: number | string }[] | null | undefined): number {
  return (lines ?? []).reduce((n, l) => {
    const qty = Number(l?.quantity);
    return n + (Number.isFinite(qty) && qty > 0 ? Math.trunc(qty) : 0);
  }, 0);
}

/** 4 → 5%, 7 → 8%: the Bangla line the builder and checkout both show. */
export function bundleHintBn(percent: number): string {
  if (percent >= 8) return "৭+ আইটেমে ৮% ছাড় প্রয়োগ হয়েছে (সর্বোচ্চ ৳৩০০)";
  if (percent >= 5) return "৪+ আইটেমে ৫% ছাড় প্রয়োগ হয়েছে — ৭ হলে ৮%";
  return "৪টি আইটেমে ৫%, ৭টির বেশিতে ৮% (সর্বোচ্চ ৳৩০০)";
}
