import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_BASE, LEGACY_ADMIN_BASE, adminBaseOf, canOpenPanelPath, firstReachablePanelPath } from "@/lib/paths";
import { canForRole } from "@/lib/permissions";
import { getRoleOverrides } from "@/lib/role-access";
import { safeNextPath } from "@/lib/session";
import { updateSession } from "@/lib/supabase/middleware";

/* ==========================================================================
   middleware.ts — session refresh + route guards
   --------------------------------------------------------------------------
   1. Refreshes the Supabase session on every document request (see
      lib/supabase/middleware.ts). This is what keeps a signed-in user signed in
      after a reload or after the 1-hour access token expires.
   2. Guards private customer pages (/account/*, /checkout, /orders) by
      redirecting to /login?next=<path>. The login page only accepts same-site
      paths, so `next` cannot be used as an open redirect.
   3. Hides the admin panel: /admin returns a plain 404, and /foisal requires
      a role read from profiles.role server-side. Admin sees everything; staff
      and manager see only the pages their permissions cover (lib/paths.ts →
      PANEL_PAGE_PERMISSIONS). A customer gets the same 404 a stranger does —
      never a hint that the panel exists.
   4. Sets the per-request CSP (with a fresh nonce) and no-store headers on
      private surfaces.

   /auth/callback is deliberately untouched: the PKCE exchange there must see
   the exact cookies the browser sent, so middleware never rotates them first.
   ========================================================================== */

/** Pages that need a signed-in customer. */
const PRIVATE_PREFIXES = ["/account", "/checkout", "/orders"] as const;

/** Never run the session refresh here (it would break the PKCE exchange). */
const SKIP_PREFIXES = ["/auth"] as const;

function isPrivatePath(pathname: string): boolean {
  return PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function isStaticAsset(pathname: string): boolean {
  return (
    pathname.startsWith("/_next/") ||
    /\.(?:png|jpe?g|svg|webp|avif|ico|gif|woff2?|ttf|txt|xml|webmanifest|json|js|css|map)$/i.test(pathname)
  );
}

/**
 * Origin of the stream edge when video bypasses the Vercel proxy
 * (`STREAM_PUBLIC_BASE`). hls.js fetches the playlist with XHR — that needs
 * connect-src — and iOS Safari attaches the URL to <video src> directly, which
 * needs media-src. Empty when the same-origin proxy is in use, so nothing
 * changes. `process.env.*` is inlined at build time in the Edge runtime.
 */
function streamOrigin(): string[] {
  const base = (process.env.STREAM_PUBLIC_BASE ?? "").replace(/\/$/, "");
  if (!base) return [];
  // STREAM_PUBLIC_BASE may carry a path (https://host/live-<secret>); CSP
  // source expressions want the origin only.
  try {
    return [new URL(base).origin];
  } catch {
    return [];
  }
}

function supabaseOrigins(): { http: string[]; ws: string[] } {
  return {
    http: ["https://*.supabase.co"],
    ws: ["wss://*.supabase.co"],
  };
}

/** CSP for one request. `nonce` is unique per response. */
function contentSecurityPolicy(nonce: string, isDev: boolean): string {
  const { http, ws } = supabaseOrigins();
  const stream = streamOrigin();
  return [
    "default-src 'self'",
    // 'strict-dynamic' lets the nonce'd Next bootstrap load its own chunks.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""} https://va.vercel-scripts.com`,
    "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com",
    // Avatars come from Supabase Storage or a Google account; product imagery
    // from Supabase Storage; hero / category / farm photos from Unsplash
    // (see lib/remote-images.ts); maps from the tile hosts.
    [
      "img-src 'self' data: blob:",
      ...http,
      "https://*.googleusercontent.com",
      "https://lh3.googleusercontent.com",
      "https://*.tile.openstreetmap.org",
      "https://*.basemaps.cartocdn.com",
      "https://images.unsplash.com",
    ].join(" "),
    "manifest-src 'self'",
    "font-src 'self' data: https://fonts.gstatic.com",
    [
      "connect-src 'self'",
      ...stream,
      ...http,
      ...ws,
      "https://vitals.vercel-insights.com",
      "https://*.tile.openstreetmap.org",
      "https://www.googletagmanager.com",
      "https://*.google-analytics.com",
    ].join(" "),
    ["media-src 'self' blob:", ...stream, ...http].join(" "),
    "worker-src 'self' blob:",
    "frame-src 'self' https://www.google.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** Minimal 404 body — used for /admin and for non-admin access to the panel. */
function notFoundHtml(): string {
  return [
    "<!doctype html><html lang=\"bn\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
    "<meta name=\"robots\" content=\"noindex,nofollow\">",
    "<title>পাওয়া যায়নি | বিশ্বাস এগ্রো</title>",
    "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;",
    "background:#111312;color:#e8e4da;font-family:system-ui,sans-serif;text-align:center}",
    "h1{font-size:1.4rem;margin:0 0 .4rem}p{margin:0;opacity:.55;font-size:.86rem}",
    "a{color:#5fce96;text-decoration:none;font-size:.86rem}</style></head>",
    "<body><main><h1>৪০৪</h1><p>এই পেজটি পাওয়া যায়নি</p>",
    "<p style=\"margin-top:.7rem\"><a href=\"/\">হোমে ফিরে যান</a></p></main></body></html>",
  ].join("");
}

function plain404(): NextResponse {
  const res = new NextResponse(notFoundHtml(), {
    status: 404,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  res.headers.set("Cache-Control", "no-store");
  return res;
}

function noStore(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return res;
}

/**
 * Redirect that KEEPS the session cookies `updateSession()` just rotated.
 *
 * @supabase/ssr refreshes an expired access token on `auth.getUser()` and
 * writes the new pair (the refresh token is single-use — the old one is
 * invalidated server-side the moment it is redeemed). Every Set-Cookie lives on
 * the NextResponse the helper returned, NOT on the request.
 *
 * `NextResponse.redirect()` starts from an empty response, so the old code
 * threw those rotated cookies away on every guard redirect:
 *
 *   1. the browser keeps the OLD refresh token,
 *   2. the next request presents it,
 *   3. Supabase rejects it (already redeemed) → getUser() returns null,
 *   4. the guard redirects to /login again — "logged in, but always back on
 *      the login page", and on the admin door a sign-in that never sticks.
 *
 * Copying the cookies (and the session helper's headers) onto the redirect
 * makes the refresh survive the bounce. Every redirect after `updateSession()`
 * in this file must go through here.
 */
function redirectKeepingSession(
  req: NextRequest,
  target: URL | string,
  from?: NextResponse
): NextResponse {
  const url = typeof target === "string" ? new URL(target, req.url) : target;
  const res = NextResponse.redirect(url);
  if (from) {
    for (const cookie of from.cookies.getAll()) res.cookies.set(cookie);
    for (const [key, value] of from.headers.entries()) {
      // Set-Cookie is already re-applied above; copying it again would
      // duplicate (and could clobber) the same cookie.
      if (key.toLowerCase() === "set-cookie") continue;
      res.headers.set(key, value);
    }
  }
  return res;
}

/**
 * Pass-through that drops a client-supplied `x-pathname`. Only the admin
 * branch may set that header (withRequestHeader); a value the browser sent
 * must never reach a layout.
 */
function withoutClientPathHeader(req: NextRequest): NextResponse {
  if (!req.headers.has("x-pathname")) return NextResponse.next();
  const requestHeaders = new Headers(req.headers);
  requestHeaders.delete("x-pathname");
  return NextResponse.next({ request: { headers: requestHeaders } });
}

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Pass "which URL is this" to the server component.
 *
 * `headers()` inside a layout reads the *request*; response headers would only
 * reach the browser. So the forwarded request gets the extra header, and every
 * header the session helper already set on the response (the rotated cookies)
 * is copied across — losing those would sign the user out on every page.
 */
function withRequestHeader(req: NextRequest, response: NextResponse, name: string, value: string): NextResponse {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set(name, value);
  /* Carry the CSP nonce headers updateSession() put on the forwarded request.
     Rebuilding from req.headers alone drops them, Next then emits nonce-less
     scripts, and 'strict-dynamic' blocks all JS in the panel. The response
     CSP header already holds the exact string (set by the caller). */
  const csp = response.headers.get("Content-Security-Policy");
  if (csp) {
    requestHeaders.set("Content-Security-Policy", csp);
    const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
    if (nonce) requestHeaders.set("x-nonce", nonce);
  }
  const next = NextResponse.next({ request: { headers: requestHeaders } });
  for (const [key, val] of response.headers.entries()) next.headers.append(key, val);
  return next;
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isDev = process.env.NODE_ENV === "development";

  // ── 0a. canonicalize www.bishwasagro.com → bishwasagro.com (GET/HEAD) ──
  // Keeps PKCE & session cookies on one single origin so login never splits
  // across www and apex. Skip /auth/* so any in-flight callback keeps reading
  // the cookie on the host that started it.
  const hostHeader = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")
    .split(":")[0]
    .toLowerCase();
  if (
    hostHeader === "www.bishwasagro.com" &&
    (req.method === "GET" || req.method === "HEAD") &&
    !pathname.startsWith("/api/") &&
    !pathname.startsWith("/auth/")
  ) {
    return NextResponse.redirect(new URL(`https://bishwasagro.com${pathname}${search}`), 308);
  }

  // The sign-in POST must also move to the apex BEFORE it runs. If it stays on
  // www, the session cookie is set on www, and the 303 back to "/" is then
  // redirected to the apex, which never receives the cookie: the visitor looks
  // logged out even though the server accepted the password. 308 keeps the
  // POST method and body intact.
  if (hostHeader === "www.bishwasagro.com" && req.method === "POST" && pathname === "/api/auth/login") {
    return NextResponse.redirect(new URL(`https://bishwasagro.com${pathname}${search}`), 308);
  }

  // ── 0a2. legacy `?preorder=1` product URLs → the clean canonical URL.
  // Cards linked there to auto-open the pre-order modal; the query variant
  // is a separate crawlable duplicate, and Google evaluated
  // `/products/<slug>?preorder=1` as its own Product snippets page.
  // New links use the `#preorder` fragment instead (never sent to the
  // server); this 308 retires links already indexed or shared.
  if (
    (req.method === "GET" || req.method === "HEAD") &&
    /^\/products\/[^/]+$/.test(pathname) &&
    req.nextUrl.searchParams.get("preorder") === "1"
  ) {
    return NextResponse.redirect(new URL(pathname, req.url), 308);
  }

  // ── 0b. safety net: if Supabase ever bounces an auth code/token to `/`,
  // forward it to `/auth/callback` instead of stranding it on the homepage.
  if (
    pathname === "/" &&
    !req.nextUrl.searchParams.has("error") &&
    (req.nextUrl.searchParams.has("code") ||
      (req.nextUrl.searchParams.has("token_hash") && req.nextUrl.searchParams.has("type")))
  ) {
    const cb = new URL("/auth/callback", req.url);
    cb.search = search;
    return NextResponse.redirect(cb, 307);
  }

  // ── 0. the old admin URL must look like it never existed ────────────────
  if (pathname === LEGACY_ADMIN_BASE || pathname.startsWith(`${LEGACY_ADMIN_BASE}/`)) {
    return plain404();
  }

  // ── 1. API routes: no CSP, no session refresh (handlers verify themselves)
  if (pathname.startsWith("/api/")) {
    const res = NextResponse.next();
    if (
      pathname.startsWith(`/api/${ADMIN_BASE.replace(/^\//, "")}/`) ||
      pathname.startsWith("/api/foisal/")
    )
      return noStore(res);
    return res;
  }

  // ── 2. static assets / manifest / images need no session work.
  /* Never for the panel or private pages (audit F10): `/foisal/x.json` used
     to skip the admin guard entirely, and the panel layout then trusted an
     `x-pathname` header the visitor sent. Those paths fall through to their
     guards below, which also overwrite `x-pathname`. Anything else that skips
     here has a client-sent `x-pathname` removed. */
  if (isStaticAsset(pathname) && adminBaseOf(pathname) === null && !isPrivatePath(pathname)) {
    return withoutClientPathHeader(req);
  }

  // ── 3. the OAuth/PKCE callback owns its own cookies
  if (SKIP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return withoutClientPathHeader(req);
  }

  const nonce = randomNonce();
  const csp = contentSecurityPolicy(nonce, isDev);

  // ── 4. admin panel — role = 'admin' only, checked server-side ───────────
  /* Both bases: the configured ADMIN_BASE (rewritten onto app/foisal by
     next.config.ts) and /foisal itself, so typing the file-system path can
     never bypass this guard while its links point at the configured base. */
  const visitedAdminBase = adminBaseOf(pathname);
  const isAdminArea = visitedAdminBase !== null;
  if (isAdminArea) {
    /* The panel's own login screen has to render before there is an admin
       session, otherwise the guard below would 404 the only door in. */
    if (pathname === `${visitedAdminBase}/login`) {
      /* An already-signed-in admin who lands on the login screen (bookmark,
         back button, or a bounce from a protected page) must go straight
         into the panel — never sit on the login form after a "login
         successful" toast. A signed-in NON-admin gets a clear reason on
         the form instead of a silent loop. */
      const { response, user, role, customRole } = await updateSession(req, { nonce, csp, withRole: true });
      /* Loop breaker: if we ARRIVED here with an error reason, a guard just
         bounced this browser. Auto-redirecting a signed-in admin straight
         back into the panel can ping-pong login ↔ panel (middleware sees
         admin, layout sees customer, repeat) and the owner just sees the
         login page forever. Render the form with the diagnostic instead;
         it offers a manual "try entering the panel" button. */
      const arrivedWithError = Boolean(req.nextUrl.searchParams.get("error"));
      if (user && !arrivedWithError) {
        const requestedNext = safeNextPath(req.nextUrl.searchParams.get("next"), visitedAdminBase);
        const panelCandidate = role === "staff" || role === "manager" || role === "seller" || Boolean(customRole);
        if (role === "admin") {
          return noStore(redirectKeepingSession(req, new URL(requestedNext, req.url), response));
        }
        if (panelCandidate) {
          const overrides = await getRoleOverrides();
          const hold = (perm: Parameters<typeof canForRole>[1]) => canForRole(role, perm, overrides, customRole);
          const nextPathname = requestedNext.split(/[?#]/)[0];
          let target = canOpenPanelPath(nextPathname, hold)
            ? requestedNext
            : firstReachablePanelPath(hold);
          if (target !== "/forbidden") {
            /* Stay on the base the visitor actually used. */
            target = target.replace(/^\/[^/]+/, visitedAdminBase);
            return noStore(redirectKeepingSession(req, new URL(target, req.url), response));
          }
        }
        if (!req.nextUrl.searchParams.get("error")) {
          const url = new URL(`${visitedAdminBase}/login`, req.url);
          url.searchParams.set("error", "not_admin");
          url.searchParams.set("next", requestedNext);
          return noStore(redirectKeepingSession(req, url, response));
        }
      }
      response.headers.set("Content-Security-Policy", csp);
      return noStore(response);
    }

    const { response, user, role, customRole, authError } = await updateSession(req, { nonce, csp, withRole: true });

    if (!user) {
      /* Always carry `next` — including for the panel root. Without it an owner
         who types /foisal lands on the home page after signing in and has to
         type the URL again. safeNextPath() in the login form rejects only
         /login, /reset-password and /auth, so /foisal survives the round-trip. */
      const url = new URL(`${visitedAdminBase}/login`, req.url);
      url.searchParams.set("next", `${pathname}${search}`);
      /* A session cookie was sent but did not validate (expired/revoked):
         say so on the form instead of silently showing the login page
         again after a success toast. */
      const sentAuthCookie = req.cookies
        .getAll()
        .some((c) => /^sb-.*-auth-token/.test(c.name) && c.value);
      /* A timeout/network failure validating the session is NOT an expired
         session — label it honestly so the diagnostic can say "server
         could not verify, retry" instead of sending the owner to clear
         cookies for no reason. */
      if (authError) url.searchParams.set("error", "session_check_failed");
      else if (sentAuthCookie) url.searchParams.set("error", "session_expired");
      return noStore(redirectKeepingSession(req, url, response));
    }
    /* A non-admin may open the pages its own permission set covers — that is
       how a staff account reaches products/media/reviews and a manager reaches
       orders/reports, instead of the single live-chat page it used to get.
       Every other panel URL keeps returning the identical 404 a stranger sees,
       so the panel's shape is still not advertised to a role that may not see
       it. The page's own API re-checks the permission; this is only the door. */
    if (role !== "admin") {
      const panelCandidate = role === "staff" || role === "manager" || role === "seller" || Boolean(customRole);
      const overrides = panelCandidate ? await getRoleOverrides() : null;
      const hold = (perm: Parameters<typeof canForRole>[1]) => canForRole(role, perm, overrides, customRole);
      if (pathname === visitedAdminBase) {
        if (!panelCandidate) {
          const url = new URL(`${visitedAdminBase}/login`, req.url);
          url.searchParams.set("error", "not_admin");
          url.searchParams.set("next", `${pathname}${search}`);
          return noStore(redirectKeepingSession(req, url, response));
        }
        let target = firstReachablePanelPath(hold);
        if (target === "/forbidden") {
          const url = new URL(`${visitedAdminBase}/login`, req.url);
          url.searchParams.set("error", "not_admin");
          url.searchParams.set("next", `${pathname}${search}`);
          return noStore(redirectKeepingSession(req, url, response));
        }
        target = target.replace(/^\/[^/]+/, visitedAdminBase);
        if (target !== pathname) return noStore(redirectKeepingSession(req, new URL(target, req.url), response));
      } else if (!(panelCandidate && canOpenPanelPath(pathname, hold))) {
        const url = new URL(`${visitedAdminBase}/login`, req.url);
        url.searchParams.set("error", panelCandidate ? "no_permission" : "not_admin");
        url.searchParams.set("next", `${pathname}${search}`);
        return noStore(redirectKeepingSession(req, url, response));
      }
    }

    /* The panel layout has to re-check "is this sub-path open to staff?" and it
       cannot read the URL on the server otherwise. Passed as a REQUEST header
       so `headers()` inside the layout sees it. */
    response.headers.set("Content-Security-Policy", csp);
    return noStore(withRequestHeader(req, response, "x-pathname", pathname));
  }

  // ── 5. private customer pages
  if (isPrivatePath(pathname)) {
    /* `user` may come from updateSession's fast path, which decodes the
       cookie's JWT WITHOUT checking its signature (supabase === null). That
       is only good enough to decide "don't bounce to /login": nothing here
       grants access on it. Every private surface re-validates the session
       itself (account layout → currentUser(), checkout → currentUser(), APIs
       and RLS), so a forged token only reaches a page that then treats the
       visitor as signed out (audit F10). Do not add identity- or role-based
       decisions to this branch without a verified user. */
    const { response, user, authError } = await updateSession(req, { nonce, csp, privateRoute: true });
    if (!user) {
      const url = new URL("/login", req.url);
      url.searchParams.set("next", `${pathname}${search}`);
      /* A timeout/network failure is not an expired session: say so, so the
         login screen explains instead of looking like a silent sign-out. */
      if (authError) url.searchParams.set("error", "session_check_failed");
      return redirectKeepingSession(req, url, response);
    }
    response.headers.set("Content-Security-Policy", csp);
    return response;
  }

  // ── 6. everything else: refresh the session + set the CSP
  const { response } = await updateSession(req, { nonce, csp });
  response.headers.set("Content-Security-Policy", csp);

  if (process.env.VERCEL_ENV === "preview") {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  return response;
}

/* Middleware runs on the Edge runtime in Next 15 (no `runtime` export).
   @supabase/ssr is fetch/WebCrypto based, so the session work above is fine
   there — nothing touches the Node filesystem or a database driver. */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|brand/|fonts/|images/|splash/).*)"],
};
