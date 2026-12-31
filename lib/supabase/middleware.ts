import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { SUPABASE_PUBLIC_KEY, SUPABASE_URL, isSupabasePublicConfigured } from "@/lib/env";
import { normalizeCustomRole, normalizeRole } from "@/lib/session";
import { devAuthIdentity } from "@/lib/dev-auth";
import { withDeadline } from "@/lib/fetch-deadline";
import { AUTH_COOKIE_NAME, hasSupabaseSessionCookie } from "@/lib/session-cookie";
import type { UserRole } from "@/lib/types";

/* ==========================================================================
   lib/supabase/middleware.ts — refresh the Supabase session on every request
   --------------------------------------------------------------------------
   Supabase access tokens are short-lived (1 hour). If nothing refreshes them,
   a user who leaves a tab open is silently signed out even though the refresh
   token is still valid. This helper runs in middleware, calls `getUser()`
   (which validates the JWT server-side and rotates the cookies when needed)
   and writes the rotated cookies onto the response it returns.

   The same call answers "who is this?" for the route guards, so a guarded
   request costs exactly one auth round-trip — no duplicate verification.
   ========================================================================== */

/** Milliseconds the pre-route auth check may take before the request proceeds
 *  as signed out. Keep it well under a second or two of user-visible waiting —
 *  this runs before the page, so its latency is added to everything. */
const MIDDLEWARE_AUTH_TIMEOUT_MS = Number(process.env.SUPABASE_MIDDLEWARE_TIMEOUT_MS ?? 3000);

export type SessionResult = {
  /** Response that already carries any refreshed auth cookies. */
  response: NextResponse;
  user: User | null;
  role: UserRole | null;
  /** Optional admin-created role slug (`public.custom_roles.slug`). */
  customRole: string | null;
  supabase: SupabaseClient | null;
  /** Why auth validation failed, when it did: a timeout/network error is NOT
   *  an expired session, and the login page must not claim it is. */
  authError: "timeout" | "network" | null;
  /** True when the profiles role read itself failed (RLS/column/timeout) —
   *  distinct from "row exists and role is customer". */
  profileError: boolean;
};

/**
 * Decode the session cookie locally (chunked `sb-…-auth-token.0/.1`, value
 * optionally `base64-`-prefixed JSON) and return a claims-shaped user when
 * the access token has >2 minutes of life left. Null on any parse failure
 * or near expiry — the caller then takes the network validation path.
 * Claims are NOT signature-verified here; see the fast-path comment in
 * updateSession for why that is safe for the route gate.
 */
function userFromSessionCookie(
  cookies: readonly { name: string; value: string }[]
): User | null {
  try {
    const chunks = cookies
      .filter((c) => AUTH_COOKIE_NAME.test(c.name) && c.value)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!chunks.length) return null;
    let raw = chunks.map((c) => c.value).join("");
    if (raw.startsWith("base64-")) {
      const b64 = raw.slice("base64-".length).replace(/-/g, "+").replace(/_/g, "/");
      raw = decodeURIComponent(
        atob(b64)
          .split("")
          .map((ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, "0")}`)
          .join("")
      );
    }
    const session = JSON.parse(raw) as { access_token?: string };
    const token = session.access_token;
    if (!token) return null;
    const payloadPart = token.split(".")[1];
    if (!payloadPart) return null;
    const payloadB64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(
      decodeURIComponent(
        atob(payloadB64)
          .split("")
          .map((ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, "0")}`)
          .join("")
      )
    ) as {
      sub?: string;
      exp?: number;
      email?: string;
      aud?: string;
      app_metadata?: Record<string, unknown>;
      user_metadata?: Record<string, unknown>;
    };
    if (!claims.sub || !claims.exp) return null;
    if (claims.exp * 1000 - Date.now() < 120_000) return null;
    return {
      id: claims.sub,
      email: claims.email,
      aud: claims.aud ?? "authenticated",
      app_metadata: claims.app_metadata ?? {},
      user_metadata: claims.user_metadata ?? {},
      created_at: new Date().toISOString(),
    } as User;
  } catch {
    return null;
  }
}

/**
 * Apply rotated/cleared cookies to the FORWARDED request's Cookie header.
 *
 * `req.cookies.set()` only changes the middleware's own view. The page render
 * (layouts, server components, getServerUser) reads the forwarded request
 * headers, so without this it still saw the access token that middleware had
 * just replaced: the header painted logged-out for that navigation, and the
 * render redeemed the already-rotated refresh token a second time.
 */
function applyCookiesToRequestHeader(
  headers: Headers,
  cookies: readonly { name: string; value: string }[]
): void {
  const jar = new Map<string, string>();
  for (const part of (headers.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    const name = (eq >= 0 ? part.slice(0, eq) : part).trim();
    if (!name) continue;
    jar.set(name, eq >= 0 ? part.slice(eq + 1).trim() : "");
  }
  for (const { name, value } of cookies) {
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  headers.set("cookie", [...jar].map(([name, value]) => `${name}=${value}`).join("; "));
}

export async function updateSession(
  req: NextRequest,
  options: { nonce?: string; csp?: string; withRole?: boolean; privateRoute?: boolean } = {}
): Promise<SessionResult> {
  const requestHeaders = new Headers(req.headers);
  if (options.nonce) requestHeaders.set("x-nonce", options.nonce);
  /* Next.js stamps its bootstrap/chunk/flight scripts with a nonce ONLY when
     it can read one from the REQUEST Content-Security-Policy header
     (getScriptNonceFromHeader). Setting CSP on the response alone left every
     script nonce-less, and 'strict-dynamic' then made the browser block all
     JS — blank skeleton page, dead buttons. Forward the same CSP string as a
     request header so Next nonces its scripts. */
  if (options.csp) requestHeaders.set("Content-Security-Policy", options.csp);

  // Build the pass-through response up-front; `setAll` replaces it whenever
  // Supabase rotates a cookie so the new values always land on the response.
  let response = NextResponse.next({ request: { headers: requestHeaders } });

  /* Local stand-in session (lib/dev-auth.ts). Checked BEFORE the configuration
     guard, because its whole purpose is to work when Supabase is not set up.
     It is inert in production: devAuthIdentity() returns null there. */
  const dev = devAuthIdentity();
  if (dev) {
    const devUser = {
      id: dev.id,
      email: dev.email,
      app_metadata: { role: dev.role },
      user_metadata: { full_name: dev.name },
      aud: "authenticated",
      created_at: new Date().toISOString(),
    } as User;
    return {
      response,
      user: devUser,
      role: options.withRole ? dev.role : null,
      customRole: null,
      supabase: null,
      authError: null,
      profileError: false,
    };
  }

  if (!isSupabasePublicConfigured) {
    return { response, user: null, role: null, customRole: null, supabase: null, authError: null, profileError: false };
  }

  /* ⚡ THE ANONYMOUS FAST PATH — no network at all.
     ---------------------------------------------------------------------
     `auth.getUser()` only has a session to validate when the request carries a
     Supabase auth cookie. A visitor who has never signed in (the majority of
     storefront traffic) sent none, so the call could only answer "no session" —
     but it still cost a full edge→Supabase HTTPS round-trip, and on a bad day
     the whole middleware timeout, BEFORE the page started rendering. Measured
     on this app: that is the first thing every anonymous visitor waits for.

     Returning here is behaviour-preserving:
       • nothing was refreshed (there was nothing to refresh),
       • no cookie was rotated, so the pass-through response is complete,
       • `user: null` is exactly what getUser() would have said.

     The response still carries the CSP nonce (`options.nonce` was written onto
     `requestHeaders` above), so scripts keep working on the very same request.
     Signed-in visitors — and the admin panel, which passes `withRole` — fall
     through to the unchanged path below. */
  if (!hasSupabaseSessionCookie(req.cookies.getAll())) {
    return { response, user: null, role: null, customRole: null, supabase: null, authError: null, profileError: false };
  }

  /* ⚡ VALID-TOKEN FAST PATH — no auth round-trip on every refresh.
     ---------------------------------------------------------------------
     This used to call auth.getUser() (a network validation, 3s deadline,
     one retry) on EVERY document request carrying a session cookie, and
     the browser AuthProvider called it again on mount. Any slow/failed
     validation — or a refresh-token rotation racing the browser client /
     another tab — answered "no user", so a private page bounced to /login
     and the header painted logged-out: "sign in, refresh, logged out",
     even though the cookie in the jar was perfectly valid.

     When the access token inside the cookie still has comfortable life
     left there is nothing to refresh and nothing to prove here: the
     claims identify the visitor for the route gate, and every data read
     behind it (account layout, APIs, RLS) still validates the JWT
     server-side. Only a token near/past expiry — or the admin door
     (withRole), which must not trust claims — takes the network path
     below, where rotation actually happens. */
  if (!options.withRole) {
    const claimsUser = userFromSessionCookie(req.cookies.getAll());
    if (claimsUser) {
      return { response, user: claimsUser, role: null, customRole: null, supabase: null, authError: null, profileError: false };
    }
  }

  /* The admin door gets a longer budget than the storefront shell: bouncing
     a correctly signed-in owner back to the login form because Supabase took
     3.1s to answer is exactly the "login success, but stays on login page"
     report. Storefront pages keep the short deadline — degraded chrome beats
     a slow page there, but the panel gate must not fail closed on latency. */
  /* Private customer pages get the same budget as the panel: a 3 s answer
     that is merely slow used to bounce a signed-in customer to /login. */
  const timeoutMs =
    options.withRole || options.privateRoute
      ? Math.max(MIDDLEWARE_AUTH_TIMEOUT_MS, 8000)
      : MIDDLEWARE_AUTH_TIMEOUT_MS;

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    global: { fetch: withDeadline(timeoutMs) },
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (cookiesToSet) => {
        /* ⚠️ STALE-SNAPSHOT GUARD — never let middleware DELETE the session
           cookie. The request arriving here carries a SNAPSHOT of the cookie
           jar. On a PC with several tabs open, tab A may already have rotated
           the (single-use) refresh token and written the fresh pair to the
           jar, while this in-flight request still presents the old snapshot.
           auth-js then fails the refresh (old token already redeemed) and asks
           to remove the session — which, applied to the response, would delete
           the NEW valid cookie from the jar and log the owner out everywhere
           ("refresh → logged out", the classic multi-tab desktop report;
           phones use one tab and never diverge).

           A batch that only EMPTIES sb auth cookies (no fresh token being
           written) is exactly that death-knell — drop those entries and keep
           the jar's cookie. Genuinely dead sessions stay dead either way:
           getUser() keeps answering null, private pages still bounce to
           /login, and the next real sign-in overwrites the cookie. Real
           sign-outs never pass through here (they go through
           /auth/signout and the browser client, untouched). Rotation batches
           (which include a non-empty token plus chunk clean-ups) pass through
           verbatim. */
        const authCookies = cookiesToSet.filter((cookie) =>
          AUTH_COOKIE_NAME.test(cookie.name)
        );
        const isPureDeletion =
          authCookies.length > 0 && authCookies.every((cookie) => !cookie.value);
        const effective = isPureDeletion
          ? cookiesToSet.filter((cookie) => !AUTH_COOKIE_NAME.test(cookie.name))
          : cookiesToSet;

        for (const { name, value } of effective) req.cookies.set(name, value);
        applyCookiesToRequestHeader(requestHeaders, effective);
        response = NextResponse.next({ request: { headers: requestHeaders } });
        for (const { name, value, options: cookieOptions } of effective) {
          response.cookies.set(name, value, cookieOptions);
        }
      },
    },
  });

  let user: User | null = null;
  let authError: SessionResult["authError"] = null;
  if (!user) {
    /* One retry on a transport failure when a session cookie was actually
       sent: a single slow /auth/v1/user answer used to bounce a signed-in
       owner back to the login form labelled "session expired". An auth
       REJECTION (bad/expired token) is not retried — that answer is final. */
    /* Reaching this point means the cookie existed when we started (see the
       fast path above); re-check because a `Set-Cookie` during the retry may
       have cleared it. */
    const sentAuthCookie = hasSupabaseSessionCookie(req.cookies.getAll());
    for (let attempt = 0; attempt < 2 && !user; attempt++) {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (data.user) {
          user = data.user;
          authError = null;
          break;
        }
        const message = error?.message ?? "";
        const transport = /timed out|timeout|abort|fetch|network/i.test(message);
        if (!transport) break; // genuinely signed out / token rejected
        authError = /timed out|timeout|abort/i.test(message) ? "timeout" : "network";
        if (!sentAuthCookie) break;
      } catch (error) {
        const message = (error as Error)?.message ?? "";
        authError = /timed out|timeout|abort/i.test(message) ? "timeout" : "network";
        console.error("[middleware] auth.getUser failed:", message);
        if (!sentAuthCookie) break;
      }
    }
  }

  if (!user) return { response, user: null, role: null, customRole: null, supabase, authError, profileError: false };
  if (!options.withRole)
    return { response, user, role: null, customRole: null, supabase, authError: null, profileError: false };

  let role: UserRole = "customer";
  let customRole: string | null = null;
  let profileError = false;
  const metadataRole = normalizeRole(
    (user.app_metadata as { role?: unknown } | undefined)?.role
  );
  try {
    let { data, error } = await supabase
      .from("profiles")
      .select("role, custom_role, is_active")
      .eq("id", user.id)
      .maybeSingle();
    if (error) {
      const retry = await supabase
        .from("profiles")
        .select("role, is_active")
        .eq("id", user.id)
        .maybeSingle();
      data = retry.data as typeof data;
      error = retry.error;
    }
    if (error) {
      const retry2 = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      data = retry2.data as typeof data;
      error = retry2.error;
    }
    if (error) {
      profileError = true;
      console.error("[middleware] profiles role read failed:", error.message);
      role = metadataRole;
    } else {
      const row = data as { role?: string; custom_role?: string | null; is_active?: boolean | null } | null;
      if (!row) {
        role = metadataRole;
      } else if (row.is_active === false) {
        role = "customer";
        customRole = null;
      } else {
        role = normalizeRole(row.role);
        customRole = role === "admin" ? null : normalizeCustomRole(row.custom_role);
        /* profiles.role is authoritative when the row exists; the metadata
           role is only a fallback for a missing/unreadable row (F1). */
      }
    }
  } catch (error) {
    profileError = true;
    console.error("[middleware] profiles role read threw:", (error as Error)?.message);
    role = metadataRole;
  }

  return { response, user, role, customRole, supabase, authError: null, profileError };
}
