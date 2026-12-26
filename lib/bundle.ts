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

   WHICH items count (second correction — the reason `bundleEligibility()`
   exists below): counting the whole cart meant any four packets of rice
   bought from the normal shop page also earned 5 %, which nobody promised and
   which came straight out of the shop's margin on every order. The tier is a
   promise of the COMBO BUILDER, so only builder lines count — and the only
   proof that a line came from the builder is a `combo_bundles` token the
   server itself issued when it priced the selection. `bundleEligibility()`
   replays `place_order()`'s exact walk over those tokens against the cart, so
   the cart badge, the checkout total and the charged amount are one number.

   KEEP IN STEP WITH: supabase/sql/ALL_IN_ONE.sql →
     public.bundle_discount(), public.bundle_percent(), place_order() (SECTION
     8) and public.bundle_issue() (SECTION 63).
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

/* ==========================================================================
   Which items are eligible — the ONE definition
   --------------------------------------------------------------------------
   A bundle token is a server-issued receipt for a selection made in the combo
   builder (or a saved combo reordered from the account page). It looks like

     { token: "9f2c…", lines: [{ product_id, qty }], itemCount, expiresAt }

   and it lives in the cart next to the lines it covers. Eligibility is:

     for each token (skip used-up / expired ones):
       for each of its lines:
         claim = min(qty in the token, cart qty of that product, not already
                     claimed by an earlier token)

   so a product can never be discounted twice, a token can never cover a
   product the customer did not actually add, and an ordinary product line
   (no token) is simply never reached. The server re-does the same walk inside
   `place_order()` under a row lock — this function cannot be used to invent a
   discount, only to preview one.
   ========================================================================== */

export type BundleTokenLine = { product_id: string; qty: number };

export type CartBundle = {
  token: string;
  lines: BundleTokenLine[];
  /** Items the builder selected — for display only. */
  itemCount: number;
  /** ISO timestamp; a past one makes the token worthless (server agrees). */
  expiresAt: string | null;
};

export type BundleEligibility = {
  /** Items covered by a live token — the ONLY number the tier may use. */
  itemCount: number;
  /** Product value of those items at cart prices (the server re-prices). */
  base: number;
  percent: number;
  discount: number;
  /** Tokens that actually contributed (the server marks exactly these used). */
  tokens: string[];
  /** Tokens skipped because their expiry has passed. */
  expired: string[];
};

export const EMPTY_ELIGIBILITY: BundleEligibility = {
  itemCount: 0,
  base: 0,
  percent: 0,
  discount: 0,
  tokens: [],
  expired: [],
};

export function bundleEligibility(
  lines:
    | { id: string; kind?: string; price: number; quantity: number | string }[]
    | null
    | undefined,
  bundles: CartBundle[] | null | undefined,
  now: number = Date.now()
): BundleEligibility {
  /* Cart quantities per product. Combo rows (`kind: "combo"`) are pre-priced
     packages — place_order() sends them with a NULL product_id, so they can
     never be covered by a builder token either. */
  const have = new Map<string, number>();
  const unit = new Map<string, number>();

  for (const line of lines ?? []) {
    if (!line || line.kind === "combo") continue;
    const id = String(line.id ?? "");
    const qty = Math.trunc(Number(line.quantity));
    if (!id || !Number.isFinite(qty) || qty <= 0) continue;
    have.set(id, (have.get(id) ?? 0) + qty);
    if (!unit.has(id)) {
      const price = Number(line.price);
      unit.set(id, Number.isFinite(price) && price > 0 ? price : 0);
    }
  }

  const claimed = new Map<string, number>();
  const tokens: string[] = [];
  const expired: string[] = [];
  let itemCount = 0;
  let base = 0;

  for (const bundle of bundles ?? []) {
    const token = String(bundle?.token ?? "");
    if (!token) continue;

    if (bundle?.expiresAt) {
      const at = Date.parse(bundle.expiresAt);
      if (Number.isFinite(at) && at <= now) {
        expired.push(token);
        continue;
      }
    }

    let taken = 0;
    for (const line of bundle?.lines ?? []) {
      const pid = String(line?.product_id ?? "");
      const allow = Math.trunc(Number(line?.qty));
      if (!pid || !Number.isFinite(allow) || allow <= 0) continue;

      const left = Math.max(0, (have.get(pid) ?? 0) - (claimed.get(pid) ?? 0));
      const take = Math.min(allow, left);
      if (take <= 0) continue;

      claimed.set(pid, (claimed.get(pid) ?? 0) + take);
      itemCount += take;
      taken += take;
      base += take * (unit.get(pid) ?? 0);
    }
    if (taken > 0) tokens.push(token);
  }

  const percent = bundlePercent(itemCount);
  return {
    itemCount,
    base: round2(base),
    percent,
    discount: computeBundleDiscount(itemCount, base),
    tokens,
    expired,
  };
}

/** Discount for a cart, given its builder tokens. Never trusts a client price. */
export function cartBundleDiscount(
  lines: { id: string; kind?: string; price: number; quantity: number | string }[] | null | undefined,
  bundles: CartBundle[] | null | undefined,
  now?: number
): number {
  return bundleEligibility(lines, bundles, now).discount;
}
