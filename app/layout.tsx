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
import { localBusinessLdFrom, organizationLd, websiteLd } from "@/lib/seo";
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
    "Biswas Agro",
    "অর্গানিক সবজি",
    "তাজা শাকসবজি ডেলিভারি",
    "খামার থেকে ঘরে",
    "organic food bangladesh",
    "fresh vegetables delivery dhaka",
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
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
      { url: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: [{ url: "/favicon.svg", sizes: "any", type: "image/svg+xml" }],
    shortcut: ["/favicon.svg"],
  },
};

export const viewport: Viewport = {
  themeColor: "#E3E8F0",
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
 * Storage / Realtime origin for the preconnect hint. NEXT_PUBLIC_* is inlined at
 * build time, so this is a compile-time constant — no request-time env read.
 * Absent (a fresh clone without .env.local) → the hint is skipped rather than
 * pointing the browser at a host that does not exist.
 */
const SUPABASE_ORIGIN = (() => {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
})();


export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /* Per-request CSP nonce minted in middleware.ts. Passing it here makes Next
     stamp every bootstrap/flight script it emits, which is what lets the policy
     run without 'unsafe-inline' for scripts. */
  /* middleware.ts stamps `x-nonce`; reading it (and discarding the value) keeps
     the header request-scoped so Next never caches this layout across users. */
  void (await headers()).get("x-nonce");

  /* Delivery numbers are read once here and handed to the client so the cart,
     drawer and checkout promise exactly what computeDelivery() will charge.
     Cached per request by lib/site-settings.ts. */
  /* Same budget as the storefront shell: these two reads gate the whole
     document (this is the outermost layout), and both have complete defaults —
     the cart then charges what computeDelivery() would anyway. A hung settings
     row must not be able to hold the site's first byte. */
  const delivery = await withShellDeadline(getDeliverySettings().catch(() => defaultDeliverySettings), defaultDeliverySettings);
  /* Phone/address in the structured data must match what the page shows, so
     the admin's contact block drives the LocalBusiness node too. */
  const store = await withShellDeadline(
    getStoreSettings().catch(() => defaultStoreSettings),
    defaultStoreSettings,
  );
  const graph = [organizationLd, localBusinessLdFrom(store), websiteLd].map(
    ({ "@context": _ctx, ...node }) => node
  );

  return (
    <html lang="bn" data-theme="light" suppressHydrationWarning>
      {/* No manual <head> on purpose. Rendering one made React treat it as the
          only head it owns, so every tag produced by the Metadata API (title,
          description, og:…) was pushed into <body> after hydration — invalid
          HTML, invisible to crawlers that read <head>, and the reason
          Lighthouse kept reporting "no meta description" on a page that had
          one. These tags are hoisted into <head> by React 19 instead. */}
      {/* Remote fonts (Google Fonts, app/fonts.css) — no local font files. */}
        {SUPABASE_ORIGIN ? <link rel="preconnect" href={SUPABASE_ORIGIN} /> : null}
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <meta name="theme-color" content="#E3E8F0" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content={site.nameBn} />
        <meta name="format-detection" content="telephone=no" />

      <body className="min-h-dvh">
        {/* Mirrors the Metadata API's streamed tags into <head> — see
            components/head-mirror.tsx. Renders nothing itself. */}
        <HeadMirror />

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
