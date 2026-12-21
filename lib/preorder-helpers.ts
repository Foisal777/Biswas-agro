import type { PreOrderSlot, PreOrderStatus } from "./types";

const BN_WEEKDAYS = [
  "রবিবার",
  "সোমবার",
  "মঙ্গলবার",
  "বুধবার",
  "বৃহস্পতিবার",
  "শুক্রবার",
  "শনিবার",
];

const EN_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const BN_MONTHS_SHORT = [
  "জানু",
  "ফেব্রু",
  "মার্চ",
  "এপ্রিল",
  "মে",
  "জুন",
  "জুলাই",
  "আগস্ট",
  "সেপ্টে",
  "অক্টো",
  "নভে",
  "ডিসে",
];

const EN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

function toBnDigits(n: number | string): string {
  return String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

/** Current calendar date in Bangladesh (UTC+6) as YYYY-MM-DD. */
export function bdTodayIso(now = new Date()): string {
  const shifted = new Date(now.getTime() + 6 * 3600_000);
  return shifted.toISOString().slice(0, 10);
}

/** Add `days` to a YYYY-MM-DD date string safely in UTC. */
export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Parse YYYY-MM-DD to UTC weekday index (0=Sun..6=Sat). Returns null if invalid. */
export function weekdayIndex(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d.getUTCDay();
}

export function weekdayLabelBn(isoDate: string): string {
  const idx = weekdayIndex(isoDate);
  return idx === null ? "" : BN_WEEKDAYS[idx];
}

export function weekdayLabel(isoDate: string, isBn: boolean): string {
  const idx = weekdayIndex(isoDate);
  if (idx === null) return "";
  return isBn ? BN_WEEKDAYS[idx] : EN_WEEKDAYS[idx];
}

export function formatShortDate(isoDate: string, isBn: boolean): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  const day = d.getUTCDate();
  const mon = d.getUTCMonth();
  return isBn
    ? `${toBnDigits(day)} ${BN_MONTHS_SHORT[mon]}`
    : `${day} ${EN_MONTHS_SHORT[mon]}`;
}

export function formatDateWithDay(isoDate: string, isBn: boolean): string {
  const dayName = weekdayLabel(isoDate, isBn);
  const short = formatShortDate(isoDate, isBn);
  return dayName ? `${dayName}, ${short}` : short;
}

/** Earliest selectable date: max(tomorrow in BD, product preorder_available_from). */
export function preorderMinDate(availableFrom?: string | null): string {
  const tomorrow = addDaysIso(bdTodayIso(), 1);
  if (availableFrom && /^\d{4}-\d{2}-\d{2}$/.test(availableFrom) && availableFrom > tomorrow) {
    return availableFrom;
  }
  return tomorrow;
}

export function preorderMaxDate(): string {
  return addDaysIso(bdTodayIso(), 180);
}

/** Quick chips for date selection (tomorrow, +2d, +3d, next Friday, +7d). */
export function quickPreorderDates(availableFrom?: string | null): { date: string; offset: number }[] {
  const min = preorderMinDate(availableFrom);
  const list: { date: string; offset: number }[] = [];
  const seen = new Set<string>();
  const add = (date: string, offset: number) => {
    if (seen.has(date)) return;
    seen.add(date);
    list.push({ date, offset });
  };

  add(min, 0);
  add(addDaysIso(min, 1), 1);
  add(addDaysIso(min, 2), 2);
  // Add nearest upcoming Friday (index 5) if not already in list
  const startIdx = weekdayIndex(min);
  if (startIdx !== null) {
    const daysToFri = (5 - startIdx + 7) % 7;
    if (daysToFri > 2) add(addDaysIso(min, daysToFri), daysToFri);
  }
  add(addDaysIso(min, 6), 6);
  return list.slice(0, 5);
}

export const PREORDER_SLOTS: { value: PreOrderSlot; bn: string; en: string }[] = [
  { value: "morning", bn: "সকাল (৮–১২টা)", en: "Morning (8–12)" },
  { value: "afternoon", bn: "দুপুর (১২–৪টা)", en: "Afternoon (12–4)" },
  { value: "evening", bn: "বিকাল (৪–৮টা)", en: "Evening (4–8)" },
  { value: "any", bn: "যেকোনো সময়", en: "Any time" },
];

export function slotLabel(slot: string, isBn: boolean): string {
  const found = PREORDER_SLOTS.find((s) => s.value === slot) ?? PREORDER_SLOTS[3];
  return isBn ? found.bn : found.en;
}

export const PREORDER_STATUSES: { key: PreOrderStatus; label: string; en: string; tone: string }[] = [
  { key: "pending", label: "অপেক্ষমাণ", en: "Pending", tone: "bg-amber-500/15 text-amber-800" },
  { key: "confirmed", label: "নিশ্চিত", en: "Confirmed", tone: "bg-sky-500/15 text-sky-800" },
  { key: "preparing", label: "প্রস্তুত হচ্ছে", en: "Preparing", tone: "bg-orange-500/15 text-[#9a3412]" },
  { key: "ready", label: "ডেলিভারির জন্য তৈরি", en: "Ready", tone: "bg-stone-900/10 text-stone-800" },
  { key: "delivered", label: "সম্পন্ন", en: "Delivered", tone: "bg-[#fceee6] text-[#9a3412]" },
  { key: "cancelled", label: "বাতিল", en: "Cancelled", tone: "bg-red-500/15 text-red-800" },
];
