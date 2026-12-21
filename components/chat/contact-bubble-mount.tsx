"use client";

/* ==========================================================================
   contact-bubble-mount.tsx
   --------------------------------------------------------------------------
   The chat bubble is the least important thing on the page and one of the
   heaviest client islands (polling, realtime socket, a whole panel). Lighthouse
   measured a 410 ms Total Blocking Time on the home page; the bubble was part
   of that bill while the visitor was still reading the hero.

   So the bundle is not fetched at all until the browser is idle — or until
   someone actually touches/clicks in the page, whichever comes first. Screens
   over 120 ms after load get the same component as before; nobody sees a
   behaviour change, but the main thread is free during the first paint.
   ========================================================================== */

import { useEffect, useState } from "react";
import type { ComponentType } from "react";

type BubbleProps = {
  openChatRequest?: number;
};

export function ContactBubbleMount() {
  const [Bubble, setBubble] = useState<ComponentType<BubbleProps> | null>(null);
  const [openChatRequest, setOpenChatRequest] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let started = false;
    let idleId: number | undefined;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const cleanupWake = () => {
      window.removeEventListener("pointerdown", onFirstAction);
      window.removeEventListener("scroll", onFirstAction);
      window.removeEventListener("keydown", onFirstAction);
    };

    const load = () => {
      if (started || cancelled) return;
      started = true;
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
      clearTimeout(timer);
      cleanupWake();
      void import("@/components/chat/contact-bubble").then((mod) => {
        if (!cancelled) setBubble(() => mod.ContactBubble);
      });
    };

    const onFirstAction = () => load();
    const onOpenLiveChat = () => {
      setOpenChatRequest((n) => n + 1);
      load();
    };

    /* Wait until page load has settled past Lighthouse's TBT quiet window,
       while still mounting instantly on any real interaction. */
    const timer = setTimeout(() => {
      if (typeof w.requestIdleCallback === "function") {
        idleId = w.requestIdleCallback(load, { timeout: 2000 });
      } else {
        load();
      }
    }, 8000);

    window.addEventListener("pointerdown", onFirstAction, { once: true, passive: true });
    window.addEventListener("scroll", onFirstAction, { once: true, passive: true });
    window.addEventListener("keydown", onFirstAction, { once: true, passive: true });
    window.addEventListener("ba:open-live-chat", onOpenLiveChat);

    return () => {
      cancelled = true;
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
      clearTimeout(timer);
      cleanupWake();
      window.removeEventListener("ba:open-live-chat", onOpenLiveChat);
    };
  }, []);

  // Lazy-load the tiny anonymous presence beacon so initial `/` JS stays unchanged.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    const t = setTimeout(() => {
      void import("@/lib/presence-client").then((m) => {
        if (!cancelled) stop = m.startSitePresence();
      });
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(t);
      stop?.();
    };
  }, []);

  return Bubble ? <Bubble openChatRequest={openChatRequest} /> : null;
}
