/* ==========================================================================
   Unified delivery pricing — ONE rule for cart, drawer, checkout & SQL
   --------------------------------------------------------------------------
   This module is pure TypeScript (safe for both Client and Server Components)
   and mirrors `public.place_order()` in `supabase/sql/ALL_IN_ONE.sql` line for
   line so what the customer sees at checkout ALWAYS equals what Postgres saves.

   Policy rules:
     1. If the cart has a combo and `combo_free_delivery` is enabled (default
        true), delivery is free (৳0, ETA "১ দিন").
     2. Free-delivery threshold (`freeOver`):
          • Store-wide policy `site_settings.delivery.free_over` (default ৳2,000)
            is authoritative so a stale seeded `delivery_charges.free_over` can
            NEVER charge delivery on an order that qualifies for free delivery.
          • If a district row has an explicitly LOWER `free_over`, we honour the
            customer-friendly lower threshold (`Math.min(globalFreeOver, zoneFreeOver)`).
     3. When `subtotal < freeOver`:
          • If the chosen district matches an active row in `delivery_charges`,
            use that district's exact `charge` and `eta_days`.
          • Otherwise fall back to `inside_dhaka` (৳60) / `outside_dhaka` (৳120).
   ========================================================================== */

export type DeliveryScope = "inside_dhaka" | "outside_dhaka";

export type DeliveryZoneRule = {
  district: string;
  division?: string | null;
  scope?: string | null;
  charge: number;
  free_over?: number | null;
  eta_days?: string | null;
  is_active?: boolean;
};

export type DeliveryConfig = {
  inside_dhaka: number;
  outside_dhaka: number;
  free_over: number;
  combo_free_delivery?: boolean;
  zones?: DeliveryZoneRule[];
};

export type DeliveryQuote = {
  charge: number;
  isFree: boolean;
  freeOver: number;
  isComboFree: boolean;
  etaDays: string;
  zoneMatched: boolean;
  scope: DeliveryScope;
};

export const DEFAULT_FREE_DELIVERY_OVER = 2000;

export const DEFAULT_DELIVERY_CONFIG: DeliveryConfig = {
  inside_dhaka: 60,
  outside_dhaka: 120,
  free_over: DEFAULT_FREE_DELIVERY_OVER,
  combo_free_delivery: true,
  zones: [],
};

function nonNegNumber(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Exact delivery calculation shared by checkout, cart, drawer and unit tests.
 * Must stay 100% in sync with `public.place_order()` in SQL.
 */
export function computeDeliveryQuote(
  input: {
    subtotal: number;
    hasCombo?: boolean;
    division?: string | null;
    district?: string | null;
    upazila?: string | null;
  },
  config?: Partial<DeliveryConfig> | null
): DeliveryQuote {
  const cfg = config ?? DEFAULT_DELIVERY_CONFIG;
  const insideDhaka = nonNegNumber(cfg.inside_dhaka, DEFAULT_DELIVERY_CONFIG.inside_dhaka);
  const outsideDhaka = nonNegNumber(cfg.outside_dhaka, DEFAULT_DELIVERY_CONFIG.outside_dhaka);
  const globalFreeOver = nonNegNumber(cfg.free_over, DEFAULT_FREE_DELIVERY_OVER);
  const comboFreeEnabled = cfg.combo_free_delivery !== false;
  const zones = Array.isArray(cfg.zones) ? cfg.zones : [];

  const subtotal = Math.max(0, Number.isFinite(Number(input.subtotal)) ? Number(input.subtotal) : 0);
  const cleanDistrict = (input.district ?? "").trim();
  const cleanDivision = (input.division ?? "").trim();

  const zone = cleanDistrict
    ? zones.find(
        (z) =>
          z &&
          z.is_active !== false &&
          typeof z.district === "string" &&
          z.district.trim() === cleanDistrict
      ) ?? null
    : null;

  const fallbackScope: DeliveryScope = cleanDivision === "ঢাকা" ? "inside_dhaka" : "outside_dhaka";
  const scope: DeliveryScope =
    zone && (zone.scope === "inside_dhaka" || zone.scope === "outside_dhaka")
      ? zone.scope
      : fallbackScope;

  if (input.hasCombo && comboFreeEnabled) {
    return {
      charge: 0,
      isFree: true,
      freeOver: globalFreeOver,
      isComboFree: true,
      etaDays: "১ দিন",
      zoneMatched: Boolean(zone),
      scope,
    };
  }

  const zoneFreeOver =
    zone && zone.free_over !== null && zone.free_over !== undefined && Number.isFinite(Number(zone.free_over)) && Number(zone.free_over) >= 0
      ? Number(zone.free_over)
      : null;

  const freeOver = zoneFreeOver !== null ? Math.min(globalFreeOver, zoneFreeOver) : globalFreeOver;
  const etaDays =
    zone?.eta_days?.trim() || (scope === "inside_dhaka" ? "আজকের মধ্যে" : "২–৩ দিন");

  if (subtotal >= freeOver) {
    return {
      charge: 0,
      isFree: true,
      freeOver,
      isComboFree: false,
      etaDays,
      zoneMatched: Boolean(zone),
      scope,
    };
  }

  const charge = zone
    ? nonNegNumber(zone.charge, scope === "inside_dhaka" ? insideDhaka : outsideDhaka)
    : scope === "inside_dhaka"
      ? insideDhaka
      : outsideDhaka;

  return {
    charge,
    isFree: charge === 0,
    freeOver,
    isComboFree: false,
    etaDays,
    zoneMatched: Boolean(zone),
    scope,
  };
}
