"use client";

/* ==========================================================================
   lib/presence-client.ts — lightweight anonymous real-time presence helper
   --------------------------------------------------------------------------
   Zero Supabase SDK, zero cookies, zero PII. Uses one random tab/session id
   in sessionStorage and talks to POST /api/presence.

   Product pages mount <ProductLiveViewers />, which sets
   `window.__baProductPresence = productId` so the site-wide beacon never
   overwrites `product_id` back to null on the same tab.
   ========================================================================== */

export const PRESENCE_HEARTBEAT_MS = 25_000;
const SESSION_KEY = "ba:psid";

export type PresenceCounts = {
  siteViewers: number;
  productViewers: number;
};

type PresenceWindow = Window & {
  __baProductPresence?: string;
  __baSitePresenceStarted?: boolean;
};

let memorySessionId: string | null = null;

function generateId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID().replace(/-/g, "");
    }
  } catch {
    /* fallback below */
  }
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export function getPresenceSessionId(): string {
  if (typeof window === "undefined") return "";
  if (memorySessionId) return memorySessionId;
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
      memorySessionId = existing;
      return existing;
    }
    const created = generateId();
    window.sessionStorage.setItem(SESSION_KEY, created);
    memorySessionId = created;
    return created;
  } catch {
    memorySessionId = generateId();
    return memorySessionId;
  }
}

export function detectDeviceKind(): "mobile" | "desktop" {
  if (typeof window === "undefined") return "desktop";
  return window.innerWidth <= 767 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    ? "mobile"
    : "desktop";
}

export function setActiveProductPresence(productId: string | null) {
  if (typeof window === "undefined") return;
  const w = window as PresenceWindow;
  if (productId) w.__baProductPresence = productId;
  else delete w.__baProductPresence;
}

export function getActiveProductPresence(): string | null {
  if (typeof window === "undefined") return null;
  return (window as PresenceWindow).__baProductPresence ?? null;
}

export async function sendPresenceBeat(opts?: {
  productId?: string | null;
  path?: string;
  signal?: AbortSignal;
}): Promise<PresenceCounts | null> {
  if (typeof window === "undefined") return null;
  const sessionId = getPresenceSessionId();
  if (!sessionId) return null;

  const rawPath = opts?.path ?? window.location.pathname ?? "/";
  const path = rawPath.startsWith("/") ? rawPath.slice(0, 160) : "/";

  try {
    const res = await fetch("/api/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "beat",
        sessionId,
        productId: opts?.productId ?? null,
        path,
        device: detectDeviceKind(),
      }),
      cache: "no-store",
      signal: opts?.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { siteViewers?: number; productViewers?: number };
    };
    if (!json.ok || !json.data) return null;
    const counts: PresenceCounts = {
      siteViewers: Number(json.data.siteViewers ?? 0),
      productViewers: Number(json.data.productViewers ?? 0),
    };
    return counts;
  } catch {
    return null;
  }
}

export function sendPresenceLeave() {
  if (typeof window === "undefined") return;
  const sessionId = getPresenceSessionId();
  if (!sessionId) return;

  const payload = JSON.stringify({ action: "leave", sessionId });
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const ok = navigator.sendBeacon(
        "/api/presence",
        new Blob([payload], { type: "application/json" })
      );
      if (ok) return;
    }
  } catch {
    /* fall through to keepalive fetch */
  }
  try {
    void fetch("/api/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* ignore unload errors */
  }
}

/**
 * Starts the site-wide presence beacon once per storefront tab.
 * Yields automatically whenever <ProductLiveViewers /> is active on the tab
 * so `product_id` is never overwritten with null during product browsing.
 */
export function startSitePresence(): () => void {
  if (typeof window === "undefined") return () => undefined;
  const w = window as PresenceWindow;
  if (w.__baSitePresenceStarted) return () => undefined;
  w.__baSitePresenceStarted = true;

  let lastPath = "";
  let lastBeatAt = 0;

  const tick = (force = false) => {
    if (document.visibilityState !== "visible") return;
    if (w.__baProductPresence) {
      lastPath = window.location.pathname;
      return;
    }
    const currentPath = window.location.pathname;
    const now = Date.now();
    if (!force && currentPath === lastPath && now - lastBeatAt < PRESENCE_HEARTBEAT_MS) {
      return;
    }
    lastPath = currentPath;
    lastBeatAt = now;
    void sendPresenceBeat({ path: currentPath });
  };

  tick(true);

  const timer = window.setInterval(() => tick(false), 3000);
  const onVisible = () => {
    if (document.visibilityState === "visible") tick(true);
  };
  const onPopState = () => tick(true);
  const onPageHide = () => sendPresenceLeave();

  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("popstate", onPopState);
  window.addEventListener("pagehide", onPageHide);

  return () => {
    delete w.__baSitePresenceStarted;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("popstate", onPopState);
    window.removeEventListener("pagehide", onPageHide);
  };
}
