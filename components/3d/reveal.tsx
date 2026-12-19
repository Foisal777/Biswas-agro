"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Reveal — IntersectionObserver scroll reveal (shared singleton observer).
 *
 * All <Reveal> blocks share one IntersectionObserver instead of allocating
 * ~10–12 separate observers during initial hydration. With
 * `prefers-reduced-motion` or no IntersectionObserver support elements render
 * visible immediately.
 */
let sharedObserver: IntersectionObserver | null = null;
let observerRefs = 0;

function getSharedObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries, observer) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("reveal-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }
    );
  }
  return sharedObserver;
}

export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.classList.add("reveal-visible");
      return;
    }
    const io = getSharedObserver();
    if (!io) {
      el.classList.add("reveal-visible");
      return;
    }
    observerRefs += 1;
    io.observe(el);
    return () => {
      io.unobserve(el);
      observerRefs = Math.max(0, observerRefs - 1);
      if (observerRefs === 0 && sharedObserver) {
        sharedObserver.disconnect();
        sharedObserver = null;
      }
    };
  }, []);

  return (
    <div ref={ref} className={`reveal ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}
