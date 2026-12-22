"use client";

import { useEffect } from "react";

/* ==========================================================================
   TrackView — records & self-heals "Recently viewed" (section E)
   --------------------------------------------------------------------------
   • Signed-in → /api/recently-viewed (DB is single source of truth; mirrors
                 only live, approved rows back into localStorage)
   • Guest     → localStorage list validated against /api/cart/validate so
                 deleted/deactivated products are purged automatically
   ========================================================================== */

const KEY = "ba_recent";
const MAX = 12;

export type RecentItem = {
  id: string;
  slug: string;
  name_bn: string;
  name_en?: string | null;
  price: number;
  compare_price?: number | null;
  image: string | null;
  unit?: string;
  stock?: number;
  rating?: number;
  review_count?: number;
};

export function readRecent(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return Array.isArray(parsed) ? parsed.slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function replaceRecent(items: RecentItem[]): void {
  if (typeof window === "undefined") return;
  try {
    const next = items.slice(0, MAX);
    if (!next.length) {
      window.localStorage.removeItem(KEY);
      window.localStorage.removeItem(`${KEY}_full`);
      return;
    }
    window.localStorage.setItem(KEY, JSON.stringify(next.map((p) => p.slug)));
    window.localStorage.setItem(`${KEY}_full`, JSON.stringify(next));
  } catch {
    /* private mode */
  }
}

export function pushRecent(item: RecentItem): void {
  if (typeof window === "undefined") return;
  const bag = readRecentlyFull().filter((p) => p.slug !== item.slug && p.id !== item.id);
  replaceRecent([item, ...bag]);
}

export function readRecentlyFull(): RecentItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${KEY}_full`);
    const parsed = raw ? (JSON.parse(raw) as RecentItem[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Fetch only live, approved recently-viewed products and purge stale entries
 * from localStorage (both for signed-in users and guests).
 */
export async function loadVerifiedRecent(excludeId?: string): Promise<RecentItem[]> {
  try {
    const res = await fetch("/api/recently-viewed", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      if (json?.data?.signedIn) {
        const server = Array.isArray(json.data.items) ? (json.data.items as RecentItem[]) : [];
        replaceRecent(server);
        return server.filter((p) => p.id !== excludeId);
      }
    }
  } catch {
    return [];
  }

  const local = readRecentlyFull();
  if (!local.length) return [];

  try {
    const vres = await fetch("/api/cart/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: local.map((p) => ({ id: p.id, kind: "product", slug: p.slug, quantity: 1 })),
      }),
    });
    if (!vres.ok) return [];
    const vjson = await vres.json();
    const lines = vjson?.data?.lines as
      | Array<{
          id: string;
          slug: string | null;
          name: string;
          name_en?: string;
          unit?: string;
          image?: string | null;
          price: number;
          stock: number;
          reason?: string;
        }>
      | undefined;
    if (!Array.isArray(lines)) return [];

    const valid: RecentItem[] = [];
    local.forEach((orig, i) => {
      const c = lines[i];
      if (!c?.name || !c.slug || /বন্ধ|বিক্রিতে নেই/.test(c.reason ?? "")) return;
      valid.push({
        ...orig,
        id: c.id,
        slug: c.slug,
        name_bn: c.name,
        name_en: c.name_en ?? orig.name_en,
        unit: c.unit ?? orig.unit,
        image: c.image ?? null,
        price: c.price,
        stock: c.stock,
      });
    });

    replaceRecent(valid);
    return valid.filter((p) => p.id !== excludeId);
  } catch {
    return [];
  }
}

export function TrackView({
  productId,
  item,
}: {
  productId: string;
  item?: RecentItem;
}) {
  useEffect(() => {
    if (item) pushRecent(item);

    const controller = new AbortController();
    fetch("/api/recently-viewed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId }),
      signal: controller.signal,
    }).catch(() => undefined);

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  return null;
}
