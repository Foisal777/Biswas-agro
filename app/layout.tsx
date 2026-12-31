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
      /* Google's site-icon crawler wants at least 48px; app/favicon.ico
         (16/32/48) is auto-served alongside these. */
      { url: "/icons/favicon-48.png", sizes: "48x48", type: "image/png" },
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
  const nonce = hdrs.get("x-nonce");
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
        {/* Favicon + apple-touch-icon come from the Metadata API `icons` above.
            Manual copies here emitted duplicate links — the browser fetched
            favicon-32.png three times on load. */}
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content={site.nameBn} />
        <meta name="format-detection" content="telephone=no" />

      <body className="min-h-dvh">
        {/* Zero-dependency stuck-stream watchdog. It is inline (with the CSP
            nonce) and sits at the very start of <body>, so it executes from
            the first ~2 kB of the HTML response — BEFORE any streamed
            Suspense skeleton, BEFORE any /_next/static chunk, and even if the
            tail of the document never arrives or React fails to hydrate.

            Why this must not live only in PWARegister (a client component):
            when a streamed HTML response is cut off mid-body, the browser
            keeps showing the `loading.tsx` grey skeleton while Next's
            bootstrap scripts — which contain PWARegister — never arrive. No
            client-side watchdog can rescue a page whose JavaScript did not
            load. This tiny script is the floor beneath every other recovery
            layer: if the SAME skeleton element is still on screen 15 s later,
            unregister the worker, drop ba-* caches and retry once with a
            cache-busted URL (max 2 attempts per 10 min, so no reload loop). */}
        {process.env.NODE_ENV === "production" ? (
          <script
            nonce={nonce ?? undefined}
            dangerouslySetInnerHTML={{
              __html: `(function(){
var K='ba_stream_reload',T=K+'_t',MS=15000,MAX=2,WINDOW=600000;
function reads(){try{return [Number(sessionStorage.getItem(K)||0),Number(sessionStorage.getItem(T)||0)];}catch(e){return [0,0];}}
function mark(){try{var r=reads();if(Date.now()-r[1]>WINDOW){sessionStorage.setItem(K,'1');sessionStorage.setItem(T,String(Date.now()));}else{sessionStorage.setItem(K,String(r[0]+1));sessionStorage.setItem(T,String(Date.now()));}}catch(e){}}
var last=null,since=0,tick=setInterval(function(){
var el=document.querySelector('[role="status"][aria-busy="true"]');
if(!el||el!==last){last=el;since=Date.now();return;}
if(Date.now()-since<MS)return;
clearInterval(tick);
var r=reads();if(Date.now()-r[1]>WINDOW)r=[0,0];
if(r[0]>=MAX)return;
mark();
try{if('caches' in window){caches.keys().then(function(ks){ks.forEach(function(k){if(k.indexOf('ba-')===0)caches.delete(k);});});}}catch(e){}
try{if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(x){x.unregister();});});}}catch(e){}
var u=new URL(location.href);u.searchParams.set('_r',String(Date.now()));location.replace(u.pathname+u.search+u.hash);
},2000);
})();`,
            }}
          />
        ) : null}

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
