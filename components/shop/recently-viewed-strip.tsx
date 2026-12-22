"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Clock, Leaf } from "lucide-react";
import { money } from "@/lib/format";
import { loadVerifiedRecent, type RecentItem } from "./track-view";

/** Client-only strip that verifies every item against the live catalogue. */
export function RecentlyViewedStrip({ title = "সম্প্রতি দেখা পণ্য" }: { title?: string }) {
  const [items, setItems] = useState<RecentItem[]>([]);
  const [broken, setBroken] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    void loadVerifiedRecent().then((live) => {
      if (!cancelled) setItems(live.slice(0, 8));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!items.length) return null;

  return (
    <section aria-labelledby="recent-strip">
      <h2 id="recent-strip" className="mb-3 flex items-center gap-2 text-[15px] font-bold text-neu-ink">
        <Clock className="h-4 w-4 text-leaf-700" />
        {title}
      </h2>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {items.map((p) => (
          <Link
            key={p.id}
            href={`/products/${p.slug}`}
            className="group w-[140px] shrink-0 overflow-hidden rounded-2xl border border-neu-line bg-neu-surface transition hover:border-leaf-500/40"
          >
            <div className="relative aspect-square bg-neu-bg">
              {p.image && !broken[p.id] ? (
                <Image
                  src={p.image}
                  alt={p.name_bn}
                  fill
                  sizes="140px"
                  className="object-cover transition group-hover:scale-105"
                  unoptimized
                  onError={() => setBroken((prev) => (prev[p.id] ? prev : { ...prev, [p.id]: true }))}
                />
              ) : (
                <span className="grid h-full place-items-center text-neu-accent/70">
                  <Leaf className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                </span>
              )}
            </div>
            <div className="p-2">
              <p className="line-clamp-2 text-[11.5px] font-medium leading-snug text-neu-ink">{p.name_bn}</p>
              <p className="mt-1 text-[12px] font-bold text-leaf-700">{money(p.price)}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
