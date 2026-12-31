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

    if (
      !("serviceWorker" in navigator) ||
      process.env.NODE_ENV !== "production" ||
      window.Capacitor?.isNativePlatform?.()
    ) {
      return;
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

    /* KILL SWITCH: do not register a worker. Unregister any existing one
       and clear its caches — a worker between navigation responses and the
       cookie jar is the remaining suspect in "sign in, refresh, logged
       out" after server-side cookie flow was proven correct. */
    const register = () => {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister().catch(() => false))))
        .catch(() => undefined);
      if ("caches" in window) {
        caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ba-")).map((k) => caches.delete(k).catch(() => false)))).catch(() => undefined);
      }
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    /* ── 4. stuck-skeleton watchdog ────────────────────────────────────────
       The route loading boundary (SiteShellSkeleton: role="status" +
       aria-busy="true") is replaced the moment the server stream or the RSC
       payload arrives. If the SAME skeleton element is still in the DOM after
       20 s, something wedged — a stalled stream on a flaky mobile connection,
       a worker killed mid-navigation, a chunk that never landed — and no
       error boundary will ever fire to say so. The visitor just stares at
       grey boxes forever (the reported screenshot).

       A healthy page never comes close: every server read on this path is
       deadline-bounded (≤6 s), so 20 s of the identical skeleton means the
       load itself is broken, not slow. Recovery goes through the same
       once-per-build-guarded path as chunk errors, but forced: the visitor
       has already waited out the budget, and a reload that lands on the
       offline page beats an eternal skeleton. A NEW skeleton element (a
       fresh navigation) resets the clock. */
    const STUCK_SKELETON_MS = 20_000;
    let skeletonEl: Element | null = null;
    let skeletonSince = 0;
    const watchdog = window.setInterval(() => {
      const el = document.querySelector('[role="status"][aria-busy="true"]');
      if (!el) {
        skeletonEl = null;
        return;
      }
      const now = Date.now();
      if (el !== skeletonEl) {
        skeletonEl = el;
        skeletonSince = now;
        return;
      }
      if (now - skeletonSince > STUCK_SKELETON_MS) {
        window.clearInterval(watchdog);
        void recoverFromStaleChunks(true);
      }
    }, 2000);

    return () => {
      window.clearInterval(watchdog);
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
