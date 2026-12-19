"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { RingCategory, RingProduct } from "./ring-showcase";

const RingShowcase = dynamic(
  () => import("./ring-showcase").then((m) => m.RingShowcase),
  { ssr: false }
);

/**
 * Viewport-gated mount for the 3D RingShowcase (~45 KB source, 12 effects,
 * ResizeObserver + rAF loop). Reserving the stage height keeps CLS at 0 while
 * removing the heavy bundle from initial desktop/mobile hydration (TBT).
 */
export function RingShowcaseLazy({
  products,
  categories,
  headingBn,
  spin,
  secondsPerTurn,
}: {
  products: RingProduct[];
  categories: RingCategory[];
  headingBn: string;
  spin?: boolean;
  secondsPerTurn?: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setActive(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setActive(true);
          io.disconnect();
        }
      },
      { rootMargin: "350px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  if (active) {
    return (
      <RingShowcase
        products={products}
        categories={categories}
        headingBn={headingBn}
        spin={spin}
        secondsPerTurn={secondsPerTurn}
      />
    );
  }

  return (
    <section
      ref={hostRef}
      className="section container-x min-h-[480px] sm:min-h-[540px]"
      aria-labelledby="ring-heading"
    >
      <div className="mb-7 max-w-2xl">
        <h2 id="ring-heading" className="h-section">
          {headingBn}
        </h2>
      </div>
    </section>
  );
}
