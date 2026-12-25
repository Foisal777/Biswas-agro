"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  DEFAULT_DELIVERY_CONFIG,
  type DeliveryConfig,
  type DeliveryZoneRule,
} from "./delivery";

/* ==========================================================================
   lib/delivery-settings.tsx — the delivery numbers, on the client
   --------------------------------------------------------------------------
   The cart, the drawer and the checkout all read the exact same delivery rules
   (including per-district zones and the ৳2,000+ free delivery policy) that
   `public.place_order()` enforces in SQL. Values are loaded on the server in
   the root layout and handed down here so the storefront never contradicts the
   database.
   ========================================================================== */

export type { DeliveryConfig, DeliveryZoneRule };
export { computeDeliveryQuote, DEFAULT_FREE_DELIVERY_OVER } from "./delivery";

export const defaultDeliveryConfig: DeliveryConfig = DEFAULT_DELIVERY_CONFIG;

const DeliveryContext = createContext<DeliveryConfig>(defaultDeliveryConfig);

export function DeliveryProvider({
  value,
  children,
}: {
  value?: Partial<DeliveryConfig> | null;
  children: ReactNode;
}) {
  /* Merge over the defaults instead of replacing them: a settings row missing
     one field must not make that field `undefined` and render "৳undefined". */
  const merged: DeliveryConfig = {
    ...defaultDeliveryConfig,
    ...(value ?? {}),
    zones: Array.isArray(value?.zones) ? value.zones : defaultDeliveryConfig.zones,
  };
  return <DeliveryContext.Provider value={merged}>{children}</DeliveryContext.Provider>;
}

export function useDeliveryConfig(): DeliveryConfig {
  return useContext(DeliveryContext);
}
