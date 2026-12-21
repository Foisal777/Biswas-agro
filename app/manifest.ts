import type { MetadataRoute } from "next";

/**
 * PWA manifest — served at /manifest.webmanifest and picked up by the
 * <link rel="manifest"> in the root layout. The Android wrapper (Capacitor)
 * uses the same icon set.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "বিশ্বাস এগ্রো (Bishwas Agro) — খামার থেকে আপনার ঘরে",
    short_name: "বিশ্বাস এগ্রো",
    description:
      "Bishwas Agro — বিশুদ্ধতার আস্থায়, খামার থেকে আপনার ঘরে। তাজা শাকসবজি, দুধ, ডিম, মাছ ও অর্গানিক পণ্য — সাথে লাইভ খামার ক্যামেরা।",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    /* Matches the brand script's splash gradient + badge ring (scripts/generate-brand.mjs). */
    background_color: "#083a0a",
    theme_color: "#1c1917",
    lang: "bn-BD",
    dir: "ltr",
    categories: ["shopping", "food", "lifestyle"],
    icons: [
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "লাইভ খামার", short_name: "লাইভ", url: "/live", description: "খামারের লাইভ ক্যামেরা" },
      { name: "কার্ট", short_name: "কার্ট", url: "/cart", description: "আপনার কার্ট" },
      { name: "অর্ডার ট্র্যাক", short_name: "ট্র্যাক", url: "/track", description: "অর্ডার কোথায়" },
    ],
  };
}
