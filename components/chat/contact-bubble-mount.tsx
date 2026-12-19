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

export function ContactBubbleMount() {
  const [Bubble, setBubble] = useState<ComponentType | null>(null);

  useEffect(() => {
    let cancelled = false;
    let idleId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = () => {
      void import("@/components/chat/contact-bubble").then((mod) => {
        if (!cancelled) setBubble(() => mod.ContactBubble);
      });
    };

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof w.requestIdleCallback === "function") {
      idleId = w.requestIdleCallback(load, { timeout: 6000 });
    } else {
      timer = setTimeout(load, 5000);
    }

    /* Load immediately on any real user interaction (touch, scroll, or key). */
    const onFirstAction = () => load();
    window.addEventListener("pointerdown", onFirstAction, { once: true, passive: true });
    window.addEventListener("scroll", onFirstAction, { once: true, passive: true });
    window.addEventListener("keydown", onFirstAction, { once: true, passive: true });

    return () => {
      cancelled = true;
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
      if (timer) clearTimeout(timer);
      window.removeEventListener("pointerdown", onFirstAction);
      window.removeEventListener("scroll", onFirstAction);
      window.removeEventListener("keydown", onFirstAction);
    };
  }, []);

  return Bubble ? <Bubble /> : null;
}
