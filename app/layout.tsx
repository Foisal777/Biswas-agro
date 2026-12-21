import { REMOTE_IMAGES } from "@/lib/remote-images";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { Providers } from "@/components/providers";
import { HeadMirror } from "@/components/head-mirror";
import { PWARegister } from "@/components/pwa-register";
import { Analytics } from "@/components/analytics";
import { site } from "@/lib/site";
import { defaultDeliverySettings, getDeliverySettings } from "@/lib/site-settings";
import { localBusinessLdFrom, organizationLdFrom, websiteLd } from "@/lib/seo";
import { getSocialLinks } from "@/lib/content";
import { defaultStoreSettings, getStoreSettings } from "@/lib/site-settings";
import { withShellDeadline } from "@/lib/fetch-deadline";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.nameBn} | ${site.taglineBn}`,
    template: `%s | ${site.nameBn}`,
  },
  description: site.descriptionBn,
  keywords: [
    "বিশ্বাস এগ্রো",
    "Bishwas Agro",
    "bishwasagro",
    "bishwasagro.com",
    "অর্গানিক সবজি",
    "তাজা শাকসবজি ডেলিভারি",
    "খামার থেকে ঘরে",
    "organic food bangladesh",
    "organic grocery dhaka",
    "fresh vegetables delivery dhaka",
    "farm to home bangladesh",
    "দেশি ডিম",
    "খাঁটি মধু",
    "মাসিক ফুড প্যাকেজ",
  ],
  authors: [{ name: site.nameEn, url: site.url }],
  creator: site.nameEn,
  publisher: site.nameBn,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "bn_BD",
    alternateLocale: ["en_US"],
    url: site.url,
    siteName: site.nameEn,
    title: `${site.nameBn} — ${site.taglineBn}`,
    description: site.descriptionBn,
    images: [
      {
        url: REMOTE_IMAGES.vegetables,
        width: 1200,
        height: 630,
        alt: "বিশ্বাস এগ্রো — খামার থেকে তাজা সবজি",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${site.nameBn} — ${site.taglineBn}`,
    description: site.descriptionBn,
    images: [REMOTE_IMAGES.vegetables],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  /* Search Console ownership proof. The value comes from the env so the same
     build can verify a staging domain; when unset no tag is emitted (an empty
     meta tag is worse than none). */
  verification: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? {
        google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
        other: process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
          ? { "msvalidate.01": process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION }
          : {},
      }
    : undefined,
  category: "shopping",
  applicationName: site.nameBn,
  formatDetection: { telephone: true, address: true },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: site.nameBn,
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: ["/icons/favicon-32.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#FAF7F2",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  colorScheme: "light",
  /* Required for env(safe-area-inset-*) to report real values on iPhone
     (notch / home indicator) instead of 0. */
  viewportFit: "cover",
};

/* Site-wide structured data ------------------------------------------------
   One @graph node keeps Organization, LocalBusiness and WebSite together so
   Google resolves the `@id` references (publisher, parentOrganization) without
   guessing. Page-level Product / Article / Breadcrumb / Person nodes are
   emitted by the individual routes. See lib/seo.ts. The LocalBusiness node is
   built per request from the admin's contact block (see RootLayout). */

/**
 * Preconnect to Unsplash CDN for the LCP hero banner and category thumbs.
 * Anonymous storefront loads never call Supabase directly from the browser
 * (AuthProvider skips SDK hydration without a session cookie), so skipping
 * the Supabase preconnect frees an early socket and removes an unused hint.
 */
const HERO_CDN_ORIGIN = "https://images.unsplash.com";


export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /* Per-request CSP nonce minted in middleware.ts. Passing it here makes Next
     stamp every bootstrap/flight script it emits, which is what lets the policy
     run without 'unsafe-inline' for scripts. */
  /* middleware.ts stamps `x-nonce`; reading it keeps the layout request-scoped
     so Next stamps every bootstrap script with the CSP nonce. Run header read
     and both cached settings reads concurrently to shave cold-start TTFB. */
  const [hdrs, delivery, store, socials] = await Promise.all([
    headers(),
    withShellDeadline(
      getDeliverySettings().catch(() => defaultDeliverySettings),
      defaultDeliverySettings
    ),
    withShellDeadline(
      getStoreSettings().catch(() => defaultStoreSettings),
      defaultStoreSettings
    ),
    withShellDeadline(
      getSocialLinks("footer").catch(() => []),
      []
    ),
  ]);
  void hdrs.get("x-nonce");
  const graph = [
    organizationLdFrom(
      store,
      socials.map((s) => s.url)
    ),
    localBusinessLdFrom(store),
    websiteLd,
  ].map(({ "@context": _ctx, ...node }) => node);

  return (
    <html lang="bn" data-theme="light" suppressHydrationWarning>
      {/* No manual <head> on purpose. Rendering one made React treat it as the
          only head it owns, so every tag produced by the Metadata API (title,
          description, og:…) was pushed into <body> after hydration — invalid
          HTML, invisible to crawlers that read <head>, and the reason
          Lighthouse kept reporting "no meta description" on a page that had
          one. These tags are hoisted into <head> by React 19 instead. */}
      {/* Self-hosted webfonts (app/fonts.css -> @fontsource/hind-siliguri) —
          zero external font round-trips. */}
        <link rel="preconnect" href={HERO_CDN_ORIGIN} />
        <link rel="icon" href="/icons/favicon-32.png" type="image/png" sizes="32x32" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" sizes="180x180" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content={site.nameBn} />
        <meta name="format-detection" content="telephone=no" />

      <body className="min-h-dvh">
        {/* Mirrors the Metadata API's streamed tags into <head> — see
            components/head-mirror.tsx. Renders nothing itself. */}
        <HeadMirror />

        {/* Signature launch splash — hidden in normal browser tabs via CSS
            (@media (display-mode: standalone)), visible from frame 0 when the
            installed mobile app opens, auto-exits smoothly via PWARegister
            (with a pure-CSS fail-safe exit if JS is delayed). */}
        <div id="ba-pwa-splash" aria-hidden="true" data-nosnippet="" suppressHydrationWarning>
          <div className="ba-splash-glow" />
          <div className="ba-splash-stage">
            <div className="ba-splash-ring-wrap">
              <span className="ba-splash-ripple" />
              <span className="ba-splash-ripple ba-splash-ripple-2" />
              <span className="ba-splash-orbit" />
              <span className="ba-splash-dot ba-d1" />
              <span className="ba-splash-dot ba-d2" />
              <span className="ba-splash-dot ba-d3" />
              <span className="ba-splash-dot ba-d4" />
              <div className="ba-splash-emblem">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/bishwas-agro-splash.webp"
                  alt=""
                  width={156}
                  height={141}
                  loading="lazy"
                  decoding="async"
                />
                <span className="ba-splash-sheen" />
              </div>
            </div>
            <div className="ba-splash-rule" />
            <p className="ba-splash-title">বিশ্বাস এগ্রো</p>
            <p className="ba-splash-en">BISHWAS AGRO</p>
            <p className="ba-splash-tag">নিরাপদ খাদ্য • সুস্থ কৃষি • খামার থেকে ঘরে</p>
            <div className="ba-splash-track">
              <span className="ba-splash-fill" />
            </div>
          </div>
        </div>

        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(
              /</g,
              "\\u003c"
            ),
          }}
        />

        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-neu-accent focus:px-4 focus:py-2 focus:text-sm focus:text-white"
        >
          মূল কন্টেন্টে যান
        </a>
        <Providers delivery={delivery}>{children}</Providers>
        <PWARegister />
        <Analytics />
      </body>
    </html>
  );
}
