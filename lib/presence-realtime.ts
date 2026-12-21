"use client";

import { createClient, supabaseConfigured } from "@/lib/supabase/client";
import {
  getActiveProductPresence,
  PRESENCE_HEARTBEAT_MS,
  sendPresenceBeat,
  sendPresenceLeave,
  setActiveProductPresence,
} from "@/lib/presence-client";

/* ==========================================================================
   lib/presence-realtime.ts — instant (<200ms) Broadcast push subscriptions
   --------------------------------------------------------------------------
   Lazy-imported ONLY inside `useEffect` so storefront initial First Load JS
   stays lean (`/` <= 138 KB, `/products/[slug]` <= 135 KB).
   Works for both signed-in customers and anonymous guests via public
   Supabase Realtime Broadcast channels driven by POST /api/presence.
   ========================================================================== */

const FALLBACK_POLL_MS = 3_500;

export function subscribeProductPresence(
  productId: string,
  onCount: (count: number) => void,
  onStatus?: (subscribed: boolean) => void
): () => void {
  if (!supabaseConfigured || typeof window === "undefined") {
    onStatus?.(false);
    return () => undefined;
  }

  let client;
  try {
    client = createClient();
  } catch {
    onStatus?.(false);
    return () => undefined;
  }

  const channel = client
    .channel(`ba:pv:${productId}`, { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "count" }, (msg: { payload?: { count?: unknown } }) => {
      const next = Number(msg.payload?.count);
      if (Number.isFinite(next) && next >= 0) {
        onCount(next);
      }
    })
    .subscribe((status) => {
      onStatus?.(status === "SUBSCRIBED");
    });

  return () => {
    onStatus?.(false);
    void client.removeChannel(channel);
  };
}

export function startProductPresence(
  productId: string,
  slug: string,
  onCount: (count: number) => void
): () => void {
  let alive = true;
  let subscribed = false;
  let controller: AbortController | null = null;
  let pollController: AbortController | null = null;

  setActiveProductPresence(productId);

  const beat = () => {
    if (!alive || document.visibilityState !== "visible") return;
    controller?.abort();
    controller = new AbortController();
    void sendPresenceBeat({
      productId,
      path: `/products/${slug}`,
      signal: controller.signal,
    }).then((res) => {
      if (alive && res) onCount(res.productViewers);
    });
  };

  const pollCount = () => {
    if (!alive || subscribed || document.visibilityState !== "visible") return;
    pollController?.abort();
    pollController = new AbortController();
    fetch(`/api/presence?productId=${encodeURIComponent(productId)}`, {
      cache: "no-store",
      signal: pollController.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { ok?: boolean; data?: { productViewers?: number } } | null) => {
        if (alive && json?.ok && typeof json.data?.productViewers === "number") {
          onCount(json.data.productViewers);
        }
      })
      .catch(() => undefined);
  };

  beat();

  // Instant push (<200ms) whenever any other viewer enters, switches, or leaves.
  const stopRealtime = subscribeProductPresence(
    productId,
    (nextCount) => {
      if (alive) onCount(nextCount);
    },
    (isSub) => {
      subscribed = isSub;
      if (isSub && alive) beat();
    }
  );

  const beatTimer = window.setInterval(beat, PRESENCE_HEARTBEAT_MS);
  const pollTimer = window.setInterval(pollCount, FALLBACK_POLL_MS);

  const onVisible = () => {
    if (document.visibilityState === "visible") beat();
  };
  const onPageHide = () => sendPresenceLeave();

  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pagehide", onPageHide);

  return () => {
    alive = false;
    stopRealtime();
    controller?.abort();
    pollController?.abort();
    window.clearInterval(beatTimer);
    window.clearInterval(pollTimer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("pagehide", onPageHide);
    setActiveProductPresence(null);
    // If navigating to a non-product route (e.g. `/` or `/shop`), clear product_id
    // right away so remaining viewers on this product see the decrement instantaneously.
    window.setTimeout(() => {
      if (!getActiveProductPresence()) {
        void sendPresenceBeat({ productId: null, path: window.location.pathname });
      }
    }, 60);
  };
}

export function subscribeAdminPresence(
  onUpdate: () => void,
  onStatus?: (subscribed: boolean) => void
): () => void {
  if (!supabaseConfigured || typeof window === "undefined") {
    onStatus?.(false);
    return () => undefined;
  }

  let client;
  try {
    client = createClient();
  } catch {
    onStatus?.(false);
    return () => undefined;
  }

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  const trigger = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      onUpdate();
    }, 300);
  };

  const channel = client
    .channel("ba:pv:admin", { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "update" }, trigger)
    .subscribe((status) => {
      onStatus?.(status === "SUBSCRIBED");
    });

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    onStatus?.(false);
    void client.removeChannel(channel);
  };
}
