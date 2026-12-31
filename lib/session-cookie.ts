/**
 * lib/session-cookie.ts — "is there a session here at all?"
 * ----------------------------------------------------------------------------
 * Supabase's SSR client stores the session in cookies named
 * `sb-<project-ref>-auth-token`, split into `…-auth-token.0`, `.1` … when the
 * token is too big for one cookie. A visitor who has never signed in has NONE
 * of them — and that is the majority of storefront traffic.
 *
 * WHY THIS FILE EXISTS (performance)
 *   middleware.ts called `supabase.auth.getUser()` on EVERY document request
 *   to refresh the session. With no cookie there is nothing to refresh, but the
 *   call still went out: an edge→Supabase HTTPS round-trip (and, when Supabase
 *   is slow, the full middleware timeout) before a single byte of HTML was
 *   produced. On a cold cache that is the difference between "the site answers"
 *   and "the site is thinking".
 *
 *   lib/supabase/middleware.ts therefore asks this module first and returns a
 *   plain pass-through response when no session cookie is present. Anonymous
 *   visits (and every request after a sign-out) never touch the network.
 *
 * Pure and dependency-free so both the Edge middleware and the browser
 * providers can use the same rule — one definition of "signed in", not three.
 */

/** `sb-<ref>-auth-token`, optionally chunked (`…-auth-token.0`). */
export const AUTH_COOKIE_NAME = /^sb-[^=;\s]*-auth-token(?:\.\d+)?$/;

/**
 * True when a raw `Cookie:` header carries a non-empty Supabase auth cookie.
 *
 * The value must be non-empty: `sb-…-auth-token=` (what a half-cleared cookie
 * jar looks like) is not a session, and treating it as one would re-introduce
 * the round-trip this module exists to avoid.
 */
export function hasSupabaseSessionCookieInHeader(header: string | null | undefined): boolean {
  if (!header) return false;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (value && AUTH_COOKIE_NAME.test(name)) return true;
  }
  return false;
}

/** Same test over already-parsed cookies (Next's `req.cookies.getAll()`). */
export function hasSupabaseSessionCookie(
  cookies: readonly { name: string; value: string }[]
): boolean {
  return cookies.some((cookie) => Boolean(cookie.value) && AUTH_COOKIE_NAME.test(cookie.name));
}

/** Decode the session cookie locally into display identity (no network,
 *  no signature check — display only; every data read still validates the
 *  JWT server-side via RLS). Null when absent/unparseable/expired. */
export function sessionIdentityFromCookies(
  cookies: readonly { name: string; value: string }[]
): { id: string; email: string | null; name: string | null } | null {
  try {
    const chunks = cookies
      .filter((c) => AUTH_COOKIE_NAME.test(c.name) && c.value)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!chunks.length) return null;
    let raw = chunks.map((c) => c.value).join("");
    if (raw.startsWith("base64-")) {
      const b64 = raw.slice(7).replace(/-/g, "+").replace(/_/g, "/");
      raw = decodeURIComponent(atob(b64).split("").map((ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, "0")}`).join(""));
    }
    const token = (JSON.parse(raw) as { access_token?: string }).access_token;
    const part = token?.split(".")[1];
    if (!part) return null;
    const claims = JSON.parse(decodeURIComponent(atob(part.replace(/-/g, "+").replace(/_/g, "/")).split("").map((ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, "0")}`).join(""))) as { sub?: string; exp?: number; email?: string; user_metadata?: { full_name?: string } };
    if (!claims.sub || !claims.exp || claims.exp * 1000 < Date.now()) return null;
    return { id: claims.sub, email: claims.email ?? null, name: claims.user_metadata?.full_name ?? null };
  } catch { return null; }
}
