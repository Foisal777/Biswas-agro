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

   ⚠ A BROADCAST IS A HINT, NEVER A NUMBER
   These are public Broadcast channels: anyone holding the publishable key can
   SEND on `ba:pv:<id>` too. The client used to display whatever `count` a
   message carried, so one script could make every shopper see "9999 viewing".
   Now a message only means "something changed": the client re-reads the count
   from GET /api/presence (computed server-side from presence rows), throttled
   to one read per HINT_THROTTLE_MS. A forged message can therefore only cause
   a refetch at the same rate the fallback poll already runs, and the number
   shown is always the server's. The admin channel is throttled the same way.
   (A full fix that also stops the forged *messages* needs private channels
   plus a realtime.messages policy; see audit notes.)
   ========================================================================== */

const FALLBACK_POLL_MS = 3_500;
/** Minimum gap between two hint-triggered count reads. */
const HINT_THROTTLE_MS = 2_000;

/**
 * Leading + trailing throttle: run now, then at most once per `gap` ms, and
 * once more after the burst so the last change is never lost.
 */
function throttle(fn: () => void, gap: number): { run: () => void; cancel: () => void } {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    run() {
      const wait = last + gap - Date.now();
      if (wait <= 0) {
        last = Date.now();
        fn();
        return;
      }
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        fn();
      }, wait);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * Subscribe to "the count for this product changed" hints. `onHint` gets no
 * number on purpose (see the header): the caller must re-read the count from
 * the server.
 */
export function subscribeProductPresence(
  productId: string,
  onHint: () => void,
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
    .on("broadcast", { event: "count" }, () => {
      // The payload is ignored: it is client-writable.
      onHint();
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

  const fetchCount = () => {
    if (!alive || document.visibilityState !== "visible") return;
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

  const pollCount = () => {
    if (subscribed) return;
    fetchCount();
  };

  const hinted = throttle(fetchCount, HINT_THROTTLE_MS);

  beat();

  // Near-instant update whenever any other viewer enters, switches, or leaves:
  // the push says "changed", the number comes from the server.
  const stopRealtime = subscribeProductPresence(
    productId,
    () => {
      if (alive) hinted.run();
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
    hinted.cancel();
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

  /* Throttled, not just debounced: a forged stream of `update` events used to
     keep the dashboard refetching every 300 ms. Now at most one refetch per
     HINT_THROTTLE_MS, and the data always comes from the server. */
  const throttled = throttle(onUpdate, HINT_THROTTLE_MS);
  const trigger = () => throttled.run();

  const channel = client
    .channel("ba:pv:admin", { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "update" }, trigger)
    .subscribe((status) => {
      onStatus?.(status === "SUBSCRIBED");
    });

  return () => {
    throttled.cancel();
    onStatus?.(false);
    void client.removeChannel(channel);
  };
}
