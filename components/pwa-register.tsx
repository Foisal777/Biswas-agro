"use client";

import { useEffect } from "react";
import { isChunkLoadError, recoverFromStaleChunks } from "@/lib/chunk-recovery";

/* ==========================================================================
   Service-worker registration & stale-chunk recovery
   --------------------------------------------------------------------------
   • Only in production builds (a dev SW caches HMR chunks and fights you)
   • Never registers inside the Capacitor shell (file:// has no SW support)
   • Keeps one healthy worker active instead of unregistering/reloading on
     every deploy or activation:
       1. BUILD ID WATCH: when `NEXT_PUBLIC_BUILD_ID` advances, delete only
          stale `ba-*` caches and update the worker in place. The browser is
          already running the new build's HTML and chunks, so no full-page
          reload is needed.
       2. CHUNK-ERROR RECOVERY: if a `/_next/static/` script fails to load or
          a genuine chunk-load error fires during boot (while a SW controls the
          page), delegate to `recoverFromStaleChunks()` (guarded to once per
          build by `sessionStorage`).
       3. `sw-activated`: only clear caches that do not belong to the newly
          activated shell — never unregister the new worker or force a reload
          mid-interaction.
   ========================================================================== */

declare global {
  interface Window {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }
}

const BUILD_KEY = "ba_build_id";

/** The deployment this page was built for. Regenerated on every build. */
const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const CURRENT_SHELL = `ba-${BUILD_ID}`;

async function pruneStaleCaches(keepPrefix: string) {
  if (!("caches" in window)) return;
  const keys = await caches.keys().catch(() => [] as string[]);
  await Promise.all(
    keys
      .filter((k) => k.startsWith("ba-") && !k.startsWith(keepPrefix))
      .map((k) => caches.delete(k).catch(() => false))
  );
}

export function PWARegister() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    /* ── 0. Installed-app launch splash lifecycle (once per session) ──── */
    /* NEVER call `.remove()` here — `#ba-pwa-splash` is owned by React 19's
       RootLayout Fiber tree, and detaching it directly causes React to throw
       NotFoundError/removeChild crashes (hitting app/global-error.tsx) during
       reconciliation/navigation. Hide via CSS class instead. */
    const splashTimers: number[] = [];
    const splash = document.getElementById("ba-pwa-splash");
    if (splash) {
      const isStandalone =
        window.matchMedia?.("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true ||
        Boolean(window.Capacitor?.isNativePlatform?.());
      let seen = false;
      try {
        seen = window.sessionStorage.getItem("ba_splash_v1") === "1";
      } catch {
        seen = false;
      }
      if (!isStandalone || seen) {
        splash.classList.remove("is-active");
        splash.classList.add("is-hidden");
      } else {
        splash.classList.add("is-active");
        try {
          window.sessionStorage.setItem("ba_splash_v1", "1");
        } catch {
          /* ignore */
        }
        const rm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const holdMs = rm ? 650 : 1850;
        splashTimers.push(window.setTimeout(() => splash.classList.add("is-exit"), holdMs));
        splashTimers.push(window.setTimeout(() => splash.classList.add("is-hidden"), holdMs + 550));
      }
    }

    if (
      !("serviceWorker" in navigator) ||
      process.env.NODE_ENV !== "production" ||
      window.Capacitor?.isNativePlatform?.()
    ) {
      return () => {
        for (const id of splashTimers) window.clearTimeout(id);
      };
    }

    /* ── 1. record new build and prune older ba-* caches in place ───────── */
    let lastSeen: string | null = null;
    try {
      lastSeen = window.localStorage.getItem(BUILD_KEY);
      window.localStorage.setItem(BUILD_KEY, BUILD_ID);
    } catch {
      /* storage blocked — continue normally */
    }
    if (lastSeen && lastSeen !== BUILD_ID) {
      void pruneStaleCaches(CURRENT_SHELL);
    }

    /* ── 2. recover only on genuine chunk-load failures ─────────────────── */
    const recoverIfChunkMismatch = (reason?: unknown) => {
      if (reason !== undefined && !isChunkLoadError(reason)) return;
      // Guarded to once per build in sessionStorage; also rescues stale
      // deploy-transition tabs on routes bypassed by the SW (e.g. /login).
      void recoverFromStaleChunks();
    };

    const onWindowError = (event: ErrorEvent) => {
      recoverIfChunkMismatch(event.error ?? event.message);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      recoverIfChunkMismatch(event.reason);
    };
    const onResourceError = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (!target || target.tagName !== "SCRIPT") return;
      const src = (target as HTMLScriptElement).src || "";
      if (!src.includes("/_next/static/")) return;
      recoverIfChunkMismatch();
    };

    const timer = window.setTimeout(() => {
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    }, 8000);
    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    window.addEventListener("error", onResourceError, true);

    /* ── 3. prune caches when a newer worker takes over ─────────────────── */
    const onWorkerMessage = (event: MessageEvent) => {
      if (!event.data || event.data.type !== "sw-activated") return;
      const activated = String(event.data.shell ?? "");
      if (!activated || !activated.startsWith("ba-") || activated === CURRENT_SHELL) return;
      // Keep the newly activated worker registered and let it serve future
      // navigations cleanly instead of thrashing the current tab.
      void pruneStaleCaches(activated);
    };
    navigator.serviceWorker.addEventListener("message", onWorkerMessage);

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((registration) => {
          registration.waiting?.postMessage({ type: "skip-waiting" });
          if (lastSeen && lastSeen !== BUILD_ID) {
            void registration.update().catch(() => undefined);
          }
        })
        .catch((error) => console.warn("[pwa] service worker registration failed:", error));
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    return () => {
      for (const id of splashTimers) window.clearTimeout(id);
      window.clearTimeout(timer);
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      window.removeEventListener("error", onResourceError, true);
      window.removeEventListener("load", register);
      navigator.serviceWorker.removeEventListener("message", onWorkerMessage);
    };
  }, []);

  return null;
}
