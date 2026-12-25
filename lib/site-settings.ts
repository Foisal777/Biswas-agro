import { cache } from "react";
import { db } from "./db";
import { readWithOutcome } from "./read-deadline";
import {
  DEFAULT_DELIVERY_CONFIG,
  DEFAULT_FREE_DELIVERY_OVER,
  type DeliveryConfig,
  type DeliveryZoneRule,
} from "./delivery";
import {
  defaultStoreSettings,
  normalizePhone,
  normalizeWhatsapp,
  prettyPhoneBn,
  str,
  type StoreSettings,
} from "./store-info-model";

/* ==========================================================================
   lib/site-settings.ts — the runtime side of /foisal/settings
   --------------------------------------------------------------------------
   `settings` rows are small JSON objects. Each reader below owns one row, merges
   it over a hard-coded default, and caches the result for the duration of a
   request. A missing row, an unreachable database or a half-typed value all
   fall back to the default rather than throwing — a settings screen must never
   be able to take the storefront down.

   Cached with React's `cache()` (per request, not per process) so a page that
   reads delivery rules in three places still issues one query, and an owner
   who saves a change sees it on the next render rather than after a restart.
   ========================================================================== */

/** Anything that arrives from JSON might be a string — coerce, don't trust. */
function num(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/**
 * One settings row, or `{}`.
 *
 * `dbUsable()` first: this file backs the root layout (delivery + store
 * settings) and the storefront shell (announcement), so it runs on EVERY
 * request. It used to call `db()` unconditionally, which means that after the
 * breaker had opened everywhere else, these three reads still paid the full
 * socket timeout — measured as the last 8 s block in a 39 s homepage render.
 */
/* 60 s process-level memo + in-flight dedup for site_settings rows.
   Prevents RootLayout + StorefrontLayout from issuing 3–4 live Supabase RTTs
   on every single request; admin writes call revalidateSiteSettings(). */
const SETTINGS_TTL_MS = 60_000;
const settingsCache = new Map<string, { value: Record<string, unknown>; at: number }>();
const settingsInflight = new Map<string, Promise<Record<string, unknown>>>();

export function revalidateSiteSettings(key?: string) {
  if (!key || key === "delivery") {
    settingsCache.delete("delivery_charges");
  }
  if (!key) settingsCache.clear();
  else settingsCache.delete(key);
}

async function readRow(key: string): Promise<Record<string, unknown>> {
  const hit = settingsCache.get(key);
  if (hit && Date.now() - hit.at < SETTINGS_TTL_MS) return hit.value;

  const running = settingsInflight.get(key);
  if (running) return running;

  const promise = readWithOutcome(
    "settings",
    key,
    async (signal) => {
      const { data, error } = await db()
        .from("site_settings")
        .select("value")
        .eq("key", key)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return (data?.value ?? {}) as Record<string, unknown>;
    },
    {} as Record<string, unknown>
  ).then((outcome) => {
    if (outcome.ok) {
      settingsCache.set(key, { value: outcome.value, at: Date.now() });
    }
    return outcome.value;
  });

  settingsInflight.set(key, promise);
  void promise.finally(() => settingsInflight.delete(key));
  return promise;
}

/* ------------------------------------------------------------- delivery */

export type DeliverySettings = DeliveryConfig;

export const defaultDeliverySettings: DeliverySettings = {
  inside_dhaka: DEFAULT_DELIVERY_CONFIG.inside_dhaka,
  outside_dhaka: DEFAULT_DELIVERY_CONFIG.outside_dhaka,
  free_over: DEFAULT_FREE_DELIVERY_OVER,
  combo_free_delivery: true,
  zones: [],
};

async function readDeliveryZones(): Promise<DeliveryZoneRule[]> {
  const hit = settingsCache.get("delivery_charges");
  if (hit && Date.now() - hit.at < SETTINGS_TTL_MS && Array.isArray(hit.value.list)) {
    return hit.value.list as DeliveryZoneRule[];
  }
  const outcome = await readWithOutcome(
    "settings",
    "delivery_charges",
    async (signal) => {
      const { data, error } = await db()
        .from("delivery_charges")
        .select("district, division, scope, charge, free_over, eta_days, is_active")
        .eq("is_active", true)
        .abortSignal(signal)
        .limit(100);
      if (error) throw error;
      const list: DeliveryZoneRule[] = (data ?? []).map((row) => ({
        district: String(row.district ?? ""),
        division: row.division ?? null,
        scope: row.scope ?? null,
        charge: Number(row.charge ?? 0),
        free_over: row.free_over == null ? null : Number(row.free_over),
        eta_days: row.eta_days ?? null,
        is_active: row.is_active !== false,
      }));
      return { list } as unknown as Record<string, unknown>;
    },
    { list: [] } as unknown as Record<string, unknown>
  );
  const list = Array.isArray((outcome.value as { list?: unknown })?.list)
    ? ((outcome.value as unknown as { list: DeliveryZoneRule[] }).list)
    : [];
  if (outcome.ok) {
    settingsCache.set("delivery_charges", { value: { list } as unknown as Record<string, unknown>, at: Date.now() });
  }
  return list;
}

/**
 * Delivery numbers from `site_settings.delivery` + active `delivery_charges`.
 *
 * `free_over` is the store-wide free-delivery policy (default ৳2,000), while
 * `zones` carries the 64 per-district charges & ETAs so checkout, cart and
 * `place_order()` always compute the exact same delivery fee.
 */
export const getDeliverySettings = cache(async (): Promise<DeliverySettings> => {
  const [row, zones] = await Promise.all([
    readRow("delivery"),
    readDeliveryZones().catch(() => [] as DeliveryZoneRule[]),
  ]);
  return {
    inside_dhaka: num(row.inside_dhaka, defaultDeliverySettings.inside_dhaka),
    outside_dhaka: num(row.outside_dhaka, defaultDeliverySettings.outside_dhaka),
    free_over: num(row.free_over, defaultDeliverySettings.free_over),
    combo_free_delivery: bool(row.combo_free_delivery, true),
    zones,
  };
});

/* --------------------------------------------------------- store profile */

export {
  defaultStoreSettings,
  prettyPhoneBn,
  type StoreSettings,
} from "./store-info-model";

/**
 * Everything a customer can read on the storefront: the brand, how to call,
 * where to go and when someone picks up. See lib/store-info-model.ts — the
 * defaults and the normalisers live there so the client bundle never has to
 * import this file (and with it the service-role Supabase client).
 */
export const getStoreSettings = cache(async (): Promise<StoreSettings> => {
  const row = await readRow("store");
  const d = defaultStoreSettings;
  const phone = normalizePhone(row.phone, d.phone);
  return {
    name: str(row.name, d.name),
    name_en: str(row.name_en, d.name_en),
    email: str(row.email, d.email),
    phone,
    // An explicit display wins; otherwise it is derived from the number, so
    // editing the number alone never leaves a stale number on the site.
    phone_display: str(row.phone_display, prettyPhoneBn(phone) || d.phone_display),
    whatsapp: normalizeWhatsapp(row.whatsapp, d.whatsapp),
    address_bn: str(row.address_bn, d.address_bn),
    address_en: str(row.address_en, d.address_en),
    hours_bn: str(row.hours_bn, d.hours_bn),
    hours_en: str(row.hours_en, d.hours_en),
    map_embed: str(row.map_embed, d.map_embed),
  };
});

/* --------------------------------------------------------------- seller */

export type SellerSettings = {
  auto_approve: boolean;
  default_commission_percent: number;
};

export const getSellerSettings = cache(async (): Promise<SellerSettings> => {
  const row = await readRow("seller");
  return {
    auto_approve: bool(row.auto_approve, false),
    default_commission_percent: num(row.default_commission_percent, 10),
  };
});

/* -------------------------------------------------------------- reviews */

/** Reviews always publish themselves; these only shape the form and alerts. */
export type ReviewSettings = {
  max_photos: number;
  edit_window_days: number;
  low_rating_threshold: number;
};

export const getReviewSettings = cache(async (): Promise<ReviewSettings> => {
  const row = await readRow("reviews");
  return {
    max_photos: num(row.max_photos, 3),
    edit_window_days: num(row.edit_window_days, 7),
    low_rating_threshold: num(row.low_rating_threshold, 2),
  };
});

/* ------------------------------------------------------- announcement bar */
/**
 * The scrolling marquee above the header.
 *
 * One row (`settings.announcement`) holds every knob: whether the bar shows at
 * all, the messages in both languages, how long one loop takes and an optional
 * call-to-action link. Everything is optional — an empty message list means
 * "hide the bar", so an owner who clears the text never sees a stray strip.
 */
export type AnnouncementSettings = {
  enabled: boolean;
  messages_bn: string[];
  messages_en: string[];
  /** Seconds for one full loop. Bigger = slower. */
  speed: number;
  /** Optional CTA, e.g. "/products?sort=newest" + "নতুন পণ্য দেখুন". */
  link_url: string;
  link_label_bn: string;
  link_label_en: string;
  /** Hide on phones when the owner wants a calmer small screen. */
  show_mobile: boolean;
};

/* ----------------------------------------------------------- payments */

export type PaymentSettings = {
  /** Max consecutive wrong TrxID / sender-number rejections before locking resubmits. */
  max_reject_attempts: number;
  help_note_bn: string;
  help_note_en: string;
};

export const defaultPaymentSettings: PaymentSettings = {
  max_reject_attempts: 3,
  help_note_bn:
    "সঠিক Sender Number ও TrxID দেখে আবার জমা দিন। কোনো সমস্যা হলে আমাদের হেল্পলাইনে কল বা মেসেজ করুন।",
  help_note_en:
    "Double-check your Sender Number and TrxID before resubmitting. Contact our helpline if you need assistance.",
};

export const getPaymentSettings = cache(async (): Promise<PaymentSettings> => {
  const row = await readRow("payments");
  const d = defaultPaymentSettings;
  const rawMax = num(row.max_reject_attempts, d.max_reject_attempts);
  return {
    max_reject_attempts: Math.min(10, Math.max(1, Math.round(rawMax || d.max_reject_attempts))),
    help_note_bn: str(row.help_note_bn, d.help_note_bn),
    help_note_en: str(row.help_note_en, d.help_note_en),
  };
});

function textList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  // An explicitly emptied list is a decision: keep it empty.
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 8);
}

export const defaultAnnouncementSettings: AnnouncementSettings = {
  enabled: true,
  messages_bn: [
    "খামার থেকে সরাসরি আপনার পরিবারের খাবার টেবিলে",
    "সারা বাংলাদেশে ডেলিভারি · ঢাকায় ২৪ ঘণ্টায় পৌঁছে যাবে",
    "৳২০০০+ অর্ডারে ডেলিভারি ফ্রি",
  ],
  messages_en: [
    "Straight from the farm to your family table",
    "Nationwide delivery · 24-hour delivery inside Dhaka",
    "Free delivery on orders over ৳2000",
  ],
  speed: 38,
  link_url: "",
  link_label_bn: "",
  link_label_en: "",
  show_mobile: true,
};

export const getAnnouncementSettings = cache(async (): Promise<AnnouncementSettings> => {
  const row = await readRow("announcement");
  const d = defaultAnnouncementSettings;
  return {
    enabled: bool(row.enabled, d.enabled),
    messages_bn: textList(row.messages_bn, d.messages_bn),
    messages_en: textList(row.messages_en, d.messages_en),
    speed: Math.min(120, Math.max(8, num(row.speed, d.speed) || d.speed)),
    link_url: str(row.link_url, d.link_url),
    link_label_bn: str(row.link_label_bn, d.link_label_bn),
    link_label_en: str(row.link_label_en, d.link_label_en),
    show_mobile: bool(row.show_mobile, d.show_mobile),
  };
});
