"use client";

import { useEffect, useState } from "react";
import { useLocale } from "@/lib/locale";
import { toBn } from "@/lib/format";

export function ProductLiveViewers({
  productId,
  slug,
}: {
  productId: string;
  slug: string;
}) {
  const { isBn } = useLocale();
  const [count, setCount] = useState<number>(0);

  useEffect(() => {
    let alive = true;
    let stop: (() => void) | undefined;

    void import("@/lib/presence-realtime").then((rt) => {
      if (!alive) return;
      stop = rt.startProductPresence(productId, slug, (next) => {
        if (alive) setCount(next);
      });
    });

    return () => {
      alive = false;
      stop?.();
    };
  }, [productId, slug]);

  if (count < 1) return null;

  return (
    <div
      className="mt-2.5 inline-flex items-center gap-2 rounded-full border border-[#c2410c]/25 bg-[#fceee6]/85 px-3 py-1 text-[11.5px] font-semibold text-[#9a3412]"
      aria-live="polite"
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#c2410c] opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#c2410c]" />
      </span>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-3.5 w-3.5 shrink-0 text-[#c2410c]"
        aria-hidden="true"
      >
        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      <span>
        {isBn
          ? `এই মুহূর্তে ${toBn(count)} জন দেখছেন`
          : `${count} ${count === 1 ? "person" : "people"} viewing right now`}
      </span>
    </div>
  );
}
