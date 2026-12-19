"use client";

import { useEffect, useRef } from "react";
import { isSupabasePublicConfigured } from "@/lib/env";
import { useAuth } from "@/components/auth/auth-provider";
import { useCart, type CartLine } from "@/lib/cart";

/* ==========================================================================
   CartSync — makes the cart survive a device change without ghost rows
   --------------------------------------------------------------------------
   • Server clears `cart_items` synchronously on order placement (/api/orders)
   • On login merge, any row missing locally is hydrated with real catalogue
     fields via POST /api/cart/validate (never inserted as "Saved item · ৳0")
   • Any legacy "Saved item · ৳0" ghost row already trapped in localStorage
     is automatically healed with real product data or purged on mount
   ========================================================================== */

type CartRow = { item_id: string; kind: string; slug: string | null; quantity: number };

type ValidatedLine = {
  id: string;
  kind: "product" | "combo";
  slug: string | null;
  ok: boolean;
  name: string;
  name_en?: string;
  unit?: string;
  image?: string | null;
  price: number;
  stock: number;
};

function isGhostLine(line: CartLine): boolean {
  return (
    line.price <= 0 &&
    (line.nameEn === "Saved item" || line.nameBn === "সেভ করা পণ্য" || !line.nameEn)
  );
}

async function hydrateFromCatalogue(
  rows: Array<{ id: string; kind: "product" | "combo"; slug?: string; quantity: number }>
): Promise<CartLine[]> {
  if (!rows.length) return [];
  const res = await fetch("/api/cart/validate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        slug: r.slug || undefined,
        quantity: Math.max(1, Math.min(99, r.quantity)),
      })),
    }),
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { data?: { lines?: ValidatedLine[] } };
  const lines = json.data?.lines ?? [];
  const out: CartLine[] = [];

  lines.forEach((line, idx) => {
    const qty = rows[idx]?.quantity ?? 1;
    if (!line.ok || !line.name || !Number.isFinite(line.price) || line.price <= 0) return;
    out.push({
      id: line.id,
      kind: line.kind,
      slug: line.slug ?? rows[idx]?.slug ?? "",
      nameBn: line.name,
      nameEn: line.name_en || line.name,
      price: line.price,
      unit: line.unit ?? "",
      image: line.image ?? null,
      quantity: Math.max(1, Math.min(99, qty)),
      stock: line.stock > 0 ? line.stock : 99,
    });
  });

  return out;
}

export function CartSync() {
  const { user } = useAuth();
  const cart = useCart();
  const mergedFor = useRef<string | null>(null);
  const healedLocal = useRef(false);
  const skipWrite = useRef(false);

  /* ---- self-heal any legacy "Saved item · ৳0" ghost stuck in localStorage -- */
  useEffect(() => {
    if (!cart.ready || healedLocal.current) return;
    const ghosts = cart.items.filter(isGhostLine);
    if (!ghosts.length) {
      healedLocal.current = true;
      return;
    }
    healedLocal.current = true;

    let alive = true;
    void (async () => {
      try {
        const hydrated = await hydrateFromCatalogue(
          ghosts.map((g) => ({
            id: g.id,
            kind: g.kind,
            slug: g.slug || undefined,
            quantity: g.quantity,
          }))
        );
        if (!alive) return;
        const cleanLocal = cart.items.filter((l) => !isGhostLine(l));
        const byId = new Map<string, CartLine>(cleanLocal.map((l) => [l.id, l]));
        for (const item of hydrated) {
          const existing = byId.get(item.id);
          byId.set(
            item.id,
            existing ? { ...existing, quantity: Math.max(existing.quantity, item.quantity) } : item
          );
        }
        cart.replaceAll(Array.from(byId.values()));
      } catch {
        // Fallback: drop unusable ৳0 ghost rows so checkout never breaks
        if (!alive) return;
        cart.replaceAll(cart.items.filter((l) => !isGhostLine(l)));
      }
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.ready]);

  /* ------------------------------------------------- merge on login ------ */
  useEffect(() => {
    if (!isSupabasePublicConfigured || !user?.id || !cart.ready) return;
    if (mergedFor.current === user.id) return;
    mergedFor.current = user.id;

    let alive = true;
    void (async () => {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        const { data, error } = await supabase
          .from("cart_items")
          .select("item_id, kind, slug, quantity")
          .eq("user_id", user.id);
        if (error) throw error;

        const rows = (data ?? []) as CartRow[];
        if (rows.length === 0) return;

        const cleanLocal = cart.items.filter((l) => !isGhostLine(l));
        const byId = new Map<string, CartLine>(cleanLocal.map((line) => [line.id, line]));
        const missing: Array<{ id: string; kind: "product" | "combo"; slug?: string; quantity: number }> = [];
        let changed = cleanLocal.length !== cart.items.length;

        for (const row of rows) {
          const existing = byId.get(row.item_id);
          if (existing) {
            const nextQty = Math.max(existing.quantity, row.quantity);
            if (nextQty !== existing.quantity) {
              byId.set(row.item_id, { ...existing, quantity: nextQty });
              changed = true;
            }
            continue;
          }
          missing.push({
            id: row.item_id,
            kind: row.kind === "combo" ? "combo" : "product",
            slug: row.slug || undefined,
            quantity: Math.max(1, Math.min(99, row.quantity)),
          });
        }

        let hydrated: CartLine[] = [];
        if (missing.length > 0) {
          hydrated = await hydrateFromCatalogue(missing);
          for (const item of hydrated) {
            const existing = byId.get(item.id);
            byId.set(
              item.id,
              existing ? { ...existing, quantity: Math.max(existing.quantity, item.quantity) } : item
            );
            changed = true;
          }
          /* If any DB rows were stale/deleted, let mirror cleanup rewrite them */
          if (hydrated.length < missing.length) changed = true;
        }

        if (!alive || !changed) return;
        // Skip mirror write only when every DB row stayed valid; if stale/ghost
        // rows were dropped, let the mirror effect prune them from `cart_items`.
        if (hydrated.length === missing.length && cleanLocal.length === cart.items.length) {
          skipWrite.current = true;
        }
        cart.replaceAll(Array.from(byId.values()));
      } catch (err) {
        console.warn("[cart] DB merge failed, staying with the local cart:", err);
      }
    })();

    return () => {
      alive = false;
    };
    // cart.replaceAll and cart.items are intentionally excluded: this runs once
    // per signed-in user, not on every quantity tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, cart.ready]);

  /* ------------------------------------------------ mirror on change ----- */
  useEffect(() => {
    if (!isSupabasePublicConfigured || !user?.id || !cart.ready) return;
    if (skipWrite.current) {
      skipWrite.current = false;
      return;
    }

    const timer = setTimeout(() => {
      void (async () => {
        try {
          const { createClient } = await import("@/lib/supabase/client");
          const supabase = createClient();
          const del = await supabase.from("cart_items").delete().eq("user_id", user.id);
          if (del.error) throw del.error;
          const validItems = cart.items.filter((l) => !isGhostLine(l));
          if (validItems.length === 0) return;

          const rows = validItems
            .filter((line) => /^[0-9a-f-]{36}$/i.test(line.id))
            .map((line) => ({
              user_id: user.id,
              item_id: line.id,
              kind: line.kind,
              slug: line.slug || null,
              quantity: Math.max(1, Math.min(99, line.quantity)),
            }));
          if (!rows.length) return;

          const ins = await supabase.from("cart_items").insert(rows);
          if (ins.error) throw ins.error;
        } catch (err) {
          console.warn("[cart] DB mirror failed:", err);
        }
      })();
    }, 600);

    return () => clearTimeout(timer);
  }, [user?.id, cart.items, cart.ready]);

  return null;
}
