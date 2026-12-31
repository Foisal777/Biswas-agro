import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";
import { IS_PREVIEW } from "./lib/site-url";

/* ==========================================================================
   next.config.ts
   --------------------------------------------------------------------------
   Section C (performance) + section D (SEO/security headers).

   Deployment: Vercel only. `vercel.json` repeats the security and cache
   headers at the CDN edge so a static asset is answered without invoking a
   function, while `headers()` below covers everything the CDN rule list does
   not name (per-route noindex, the service worker). Two layers, one source of
   truth for the values — see README §25.
   ========================================================================== */

/* Content-Security-Policy ------------------------------------------------
   CSP is set per-request in middleware.ts, with a fresh nonce. It cannot live
   here: headers() is fixed for the whole build, while a nonce changes on every
   response. Two policies would also both arrive at the browser, and the
   stricter intersection of the two would apply.

   Everything else (HSTS, nosniff, frame options, permissions) stays here so
   the CDN can serve it without invoking the function layer.
*/

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    /* Only features the browser actually recognises — Chrome logs
       "Unrecognized feature" for the rest (e.g. `payment`), and `camera` must
       stay open to self for the admin QR/camera capture. */
    value: "camera=(self), microphone=(), geolocation=(self), fullscreen=(self)",
  },
  { key: "X-DNS-Prefetch-Control", value: "on" },
  // HSTS — one year, subdomains, preload-ready. Only meaningful over HTTPS.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

/** Derive the Supabase Storage hostname from NEXT_PUBLIC_SUPABASE_URL. */
function supabaseImageHost(): { protocol: "https"; hostname: string } | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    const hostname = new URL(raw).hostname;
    // Never let a wildcard or an empty host in through the env var either.
    if (!hostname || hostname.includes("*")) return null;
    return { protocol: "https", hostname };
  } catch {
    return null;
  }
}

/** remotePatterns entry for this project's public Storage objects only. */
function supabaseImagePatterns(): { protocol: "https"; hostname: string; pathname: string }[] {
  const host = supabaseImageHost();
  if (!host) {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        "[next.config] NEXT_PUBLIC_SUPABASE_URL is not set at build time: Supabase Storage images will not be optimised."
      );
    }
    return [];
  }
  return [{ ...host, pathname: "/storage/v1/object/public/**" }];
}

/* The deployment's identity, exposed to the client so the service worker can
   tell a new build from the one it has cached. Vercel provides the commit SHA
   on every deploy; a local/self-hosted build falls back to the build clock.

   WHY IT MUST BE STABLE PER BUILD AND DIFFERENT BETWEEN BUILDS
   `components/pwa-register.tsx` compares this with what the browser saw last
   time and, on a change, unregisters every worker and deletes every cache
   before reloading. If the value did not change, a visitor would keep the
   previous build's chunks and the error boundary would stay stuck; if it
   changed on every REQUEST the page would reload in a loop. A build-time
   constant is exactly right. */
/* ⚠️ THE FALLBACK MUST BE STABLE PER BUILD, NOT PER PROCESS.
   This file is evaluated twice in a normal lifecycle: once by `next build`,
   and again by `next start` (and by the route that serves /sw.js). A
   timestamp fallback therefore produced TWO different ids for the same build —
   the client bundle carried the build's, the worker carried the runtime's, the
   PWA's build-id watcher saw a mismatch on every load and reloaded the page in
   a loop. Vercel always provides the two variables above, which is why this
   never showed there; any self-hosted or preview run would have hit it.
   `next build` writes the id to .next/, so the runtime can read the very same
   value back. */
function resolveBuildId(): string {
  const fromDeploy = process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromDeploy) return fromDeploy;

  /* A build already stamped this tree: reuse it instead of inventing another. */
  try {
    const stamped = readFileSync(join(process.cwd(), ".next", "build-id"), "utf8").trim();
    if (stamped) return stamped;
  } catch {
    /* no build yet — fall through and make one */
  }

  if (process.env.NEXT_PUBLIC_BUILD_ID) return process.env.NEXT_PUBLIC_BUILD_ID;

  const generated = `local-${Date.now().toString(36)}`;
  /* Persist it for the runtime half of this lifecycle. Best-effort: a read-only
     filesystem must not break the build, and Vercel never reaches here. */
  try {
    mkdirSync(join(process.cwd(), ".next"), { recursive: true });
    writeFileSync(join(process.cwd(), ".next", "build-id"), generated);
  } catch {
    /* build ids will differ between the two evaluations; the PWA's guard is
       per build id, so the worst case is one extra cleanup, not a loop. */
  }
  return generated;
}

const BUILD_ID = resolveBuildId();

/* The admin panel's route files live at app/foisal, but its public URL is
   configurable (NEXT_PUBLIC_ADMIN_PATH / ADMIN_PATH, default "foisal" —
   same sanitising as lib/paths.ts). Without these rewrites a customised
   path produced links to /{custom}/products etc. that Next had no route
   for: the owner got inside the panel, clicked anything, and saw
   "page not found". The rewrite maps the public base (and its API twin)
   onto the file-system routes; middleware guards both bases. */
function configuredAdminPath(): string {
  const raw = process.env.NEXT_PUBLIC_ADMIN_PATH || process.env.ADMIN_PATH || "foisal";
  return (
    raw.trim().toLowerCase().replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9-]/g, "").slice(0, 40) ||
    "foisal"
  );
}
const ADMIN_PATH = configuredAdminPath();

/* Every URL the panel answers on: the configured base and the file-system one
   (app/foisal). Keeping the file-system base in the list matters because
   middleware guards BOTH — a noindex header that only knew about "/foisal"
   would stop applying the day the owner sets ADMIN_PATH=panel. */
const ADMIN_NOINDEX_SOURCES = Array.from(new Set([`/${ADMIN_PATH}`, "/foisal"]));

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  /* Inlined into the client bundle at build time (see BUILD_ID above). */
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },

  images: {
    // AVIF first: ~50% smaller than JPEG at the same quality. WebP is the
    // automatic fallback for Safari < 16.
    formats: ["image/avif", "image/webp"],
    /* Explicit allow-list: Next 16 turns this warning into a hard error, and
       the hero passes quality={70} — without it the LCP image would fall back
       to the default quality (i.e. a bigger file) once we upgrade. */
    qualities: [70, 75],
    /* FEWER CANDIDATE WIDTHS = FEWER BYTES IN THE HTML.
       Every `srcSet` entry repeats the whole escaped image URL, and a home page
       sends ~99 images. The old 8 + 7 list put 13–15 candidates in each of
       them: measured 211 kB of the 970 kB HTML was srcSet attributes alone, on
       top of 15 distinct optimizer variants per photo to warm up.
       These six device widths still cover every phone/tablet/desktop bucket
       the grid uses (360→3840 CSS px at 1–2×), and four imageSizes are enough
       for the small squares (badges, avatars, thumbnails). */
    deviceSizes: [420, 640, 768, 1024, 1440, 1920],
    imageSizes: [96, 192, 256, 384],
    minimumCacheTTL: 60 * 60 * 24 * 30, // 30 days
    /* The Storage host comes from the environment so a new Supabase project
       does not need a code change: NEXT_PUBLIC_SUPABASE_URL already contains
       the ref, and Vercel Storage custom domains (files.<domain>) are allowed
       too. A wildcard on *.supabase.co would be simpler but would let any
       Supabase project's images through the optimiser. */
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      /* Product photos live in the owner's Supabase Storage. ONLY this
         project's host is allowed, derived from NEXT_PUBLIC_SUPABASE_URL at
         build time. The old `*.supabase.co` wildcard let anyone point
         /_next/image at their own Supabase project and have this site fetch,
         resize and cache arbitrary images on our domain and image quota.
         If the env var is missing at build time there is no Supabase entry
         at all (images from Storage then fail loudly instead of the
         optimiser serving every project); set it in Vercel and redeploy. */
      ...supabaseImagePatterns(),
    ],
  },

  // Smaller client payloads: the default is fine, but this matters most.
  experimental: {
    optimizePackageImports: ["lucide-react"],

    /* ⚡ THE CLIENT-SIDE ROUTER CACHE — why "back" felt like a page reload.
       ---------------------------------------------------------------------
       Next's default for a DYNAMIC page is `dynamic: 0`: every navigation
       re-fetches the RSC payload from the server, so going back to the
       catalogue, tapping the same product twice, or returning from the cart to
       the shop all queued a fresh render — 200–700 ms of "nothing happened"
       per tap, on every device, forever.

       The storefront is dynamic on purpose (per-request CSP nonce, so the HTML
       cannot be cached at the edge). What CAN be cached is the payload the
       browser already has. 30 seconds is short enough that a price change or a
       new order status still shows up almost immediately, and long enough to
       make the browse → product → back → cart journey feel instant. Static
       assets keep Next's 300 s default.

       Nothing security-sensitive rides on this: the cache lives in the tab, is
       keyed by the same URL the visitor just saw, and is dropped on reload, on
       sign-out (router.refresh) and on any client-side mutation that calls
       revalidate. */
    staleTimes: { dynamic: 30, static: 300 },
  },

  async headers() {
    return [
      // ── security headers everywhere
      { source: "/(.*)", headers: securityHeaders },

      // ── immutable hashed build assets (fonts, JS, CSS chunks)
      {
        source: "/_next/static/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/fonts/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
      {
        source: "/icons/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }],
      },
      {
        source: "/brand/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }],
      },
      {
        source: "/splash/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800" }],
      },
      {
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=86400" }],
      },

      /* ── preview deployments must never be indexed ─────────────────────
         Every Vercel preview gets its own *.vercel.app hostname. Without this
         header Google would happily index a half-finished branch and later
         see it as duplicate content against production. VERCEL_ENV is
         "preview" on branch/PR builds and "production" on the live site. */
      ...(IS_PREVIEW
        ? [{ source: "/(.*)", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }]
        : []),

      // ── private surfaces: keep them out of the index even if linked
      {
        source: "/account/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      ...ADMIN_NOINDEX_SOURCES.map((base) => ({
        source: `${base}/:path*`,
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }],
      })),
      {
        source: "/seller",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      // Keep the seller dashboard out of the index while allowing the public /seller/apply landing page.
      {
        source: "/seller/((?!apply(?:/|$)).*)",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      },
      {
        source: "/track/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },

      /* ⚠️ /sw.js IS NOT LISTED HERE ON PURPOSE.
         It is now answered by app/sw.js/route.ts, because its cache name has
         to carry the deployment id (a hand-written constant meant one skipped
         bump served the previous build forever). headers() would apply to the
         route's response as well, but the route already sets Cache-Control and
         Service-Worker-Allowed itself — one owner per header is worth more than
         the few lines saved. */

      // ── feed + machine files
      {
        source: "/sitemap.xml",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, s-maxage=3600" }],
      },
      {
        source: "/robots.txt",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
    ];
  },

  async rewrites() {
    if (ADMIN_PATH === "foisal") return [];
    return [
      { source: `/${ADMIN_PATH}`, destination: "/foisal" },
      { source: `/${ADMIN_PATH}/:path*`, destination: "/foisal/:path*" },
      { source: `/api/${ADMIN_PATH}/:path*`, destination: "/api/foisal/:path*" },
    ];
  },

  async redirects() {
    /* Permanent moves only. Keep this list tiny — every entry is a URL Google
       has to re-crawl. Bangla-slug legacy paths map onto the new routes. */
    return [
      { source: "/shop", destination: "/products", permanent: true },
      { source: "/category/:slug", destination: "/categories/:slug", permanent: true },
      { source: "/category", destination: "/categories", permanent: true },
      { source: "/farmer", destination: "/farm", permanent: true },
      { source: "/farmers", destination: "/farm", permanent: true },
      { source: "/organic", destination: "/categories/modhu-organic", permanent: true },
      { source: "/privacy", destination: "/policies/privacy", permanent: true },
      { source: "/terms", destination: "/policies/terms", permanent: true },
      { source: "/refund", destination: "/policies/refund", permanent: true },
      /* Legacy product slugs (/products/milk, /products/sundarban-honey, …)
         are NO LONGER redirected here. A hard-coded target has to guess the
         catalogue slug, and the guess was wrong in production: `milk` was
         sent to khanti-gorur-dudh (the fallback catalogue's slug) while the
         live product is `dudh` — a redirect into a 404, which is how the
         milk product ended up stuck in GSC as "Discovered – currently not
         indexed". The product page now resolves aliases against the live
         catalogue (resolveProductAlias in lib/data.ts, checked after the
         real slug lookup) and permanently redirects to whichever candidate
         actually exists, so the target can never 404. */
    ];
  },
};

export default nextConfig;
