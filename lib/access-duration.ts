/* ==========================================================================
   lib/access-duration.ts — pure shared helpers for custom access code limits
   --------------------------------------------------------------------------
   Safe to import from both Server Components / API routes and Client
   Components (zero DB/Node dependencies).

   Stored in `access_codes.meta.access_duration` as:
     { value: number, unit: "minute" | "hour" | "day" | "month" }
   When absent, redemption falls back to the linked plan's `duration_days`
   (or 30 days).
   ========================================================================== */

export type AccessDurationUnit = "minute" | "hour" | "day" | "month";

export type AccessDuration = {
  value: number;
  unit: AccessDurationUnit;
};

export const ACCESS_DURATION_UNITS: AccessDurationUnit[] = ["minute", "hour", "day", "month"];

export const ACCESS_DURATION_MAX: Record<AccessDurationUnit, number> = {
  minute: 525_600, // up to 1 year in minutes
  hour: 8_760,     // up to 1 year in hours
  day: 1_825,      // up to 5 years in days
  month: 60,       // up to 5 years in months
};

export const ACCESS_DURATION_UNIT_LABELS: Record<AccessDurationUnit, { bn: string; en: string }> = {
  minute: { bn: "মিনিট", en: "Minutes" },
  hour: { bn: "ঘণ্টা", en: "Hours" },
  day: { bn: "দিন", en: "Days" },
  month: { bn: "মাস", en: "Months" },
};

export const ACCESS_DURATION_PRESETS: AccessDuration[] = [
  { value: 10, unit: "minute" },
  { value: 30, unit: "minute" },
  { value: 1, unit: "hour" },
  { value: 2, unit: "hour" },
  { value: 1, unit: "day" },
  { value: 2, unit: "day" },
  { value: 7, unit: "day" },
  { value: 1, unit: "month" },
  { value: 2, unit: "month" },
  { value: 3, unit: "month" },
];

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

function toBnDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

const FIXED_UNIT_MS: Record<Exclude<AccessDurationUnit, "month">, number> = {
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
};

export function isValidAccessDuration(value: unknown, unit: unknown): unit is AccessDurationUnit {
  if (typeof unit !== "string" || !ACCESS_DURATION_UNITS.includes(unit as AccessDurationUnit)) {
    return false;
  }
  const u = unit as AccessDurationUnit;
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= ACCESS_DURATION_MAX[u]
  );
}

export function parseAccessDuration(meta: unknown): AccessDuration | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const raw = (meta as Record<string, unknown>).access_duration;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entry = raw as Record<string, unknown>;
  const value = typeof entry.value === "number" ? entry.value : Number(entry.value);
  const unit = entry.unit;
  if (!isValidAccessDuration(value, unit)) return null;
  return { value, unit };
}

/**
 * Compute exact expiry timestamp from `from`.
 * Months advance by calendar month and clamp end-of-month dates (e.g. Jan 31 + 1 month -> Feb 28/29).
 */
export function computeAccessExpiry(
  from: Date,
  duration: AccessDuration | null,
  fallbackDays = 30
): Date {
  if (!duration) {
    return new Date(from.getTime() + fallbackDays * 86_400_000);
  }
  if (duration.unit === "month") {
    const next = new Date(from.getTime());
    const dayOfMonth = next.getDate();
    next.setDate(1);
    next.setMonth(next.getMonth() + duration.value);
    const daysInTargetMonth = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(dayOfMonth, daysInTargetMonth));
    return next;
  }
  return new Date(from.getTime() + duration.value * FIXED_UNIT_MS[duration.unit]);
}

export function formatAccessDurationBn(duration: AccessDuration): string {
  const num = toBnDigits(duration.value);
  switch (duration.unit) {
    case "minute":
      return `${num} মিনিট`;
    case "hour":
      return `${num} ঘণ্টা`;
    case "day":
      return `${num} দিন`;
    case "month":
      return `${num} মাস`;
  }
}

export function formatAccessDurationEn(duration: AccessDuration): string {
  const v = duration.value;
  switch (duration.unit) {
    case "minute":
      return `${v} min`;
    case "hour":
      return `${v} ${v === 1 ? "hour" : "hours"}`;
    case "day":
      return `${v} ${v === 1 ? "day" : "days"}`;
    case "month":
      return `${v} ${v === 1 ? "month" : "months"}`;
  }
}
