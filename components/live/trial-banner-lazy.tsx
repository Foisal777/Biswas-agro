"use client";

import dynamic from "next/dynamic";

const LazyTrialBanner = dynamic(
  () => import("@/components/live/trial-banner").then((m) => m.TrialBanner),
  { ssr: false }
);

export function HomeTrialBanner() {
  return <LazyTrialBanner variant="strip" />;
}
