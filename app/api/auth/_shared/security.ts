import { createClient, type Session, type User } from "@supabase/supabase-js";
import { SUPABASE_PUBLIC_KEY, SUPABASE_URL } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/server";

/* ==========================================================================
   app/api/auth/_shared/security.ts — server-only helpers for the auth routes
   --------------------------------------------------------------------------
   `_shared` is a private folder: Next never turns it into a route. Imported by
   app/api/auth/* and app/auth/callback only. Never import from a client file.
   ========================================================================== */

/* -------------------------------------------------------- same-origin check */

function stripWww(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

function requestHost(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwarded || req.headers.get("host") || new URL(req.url).host;
  return stripWww(host.split(":")[0]);
}

/**
 * Login CSRF guard for cookie-setting POSTs (audit F5).
 *
 * A cross-site page can auto-submit a <form> to /api/auth/login with the
 * attacker's credentials; SameSite=Lax does not stop the Set-Cookie on a
 * top-level POST. Browsers tell us where the request came from:
 *
 *   • Sec-Fetch-Site (every current browser): same-origin / same-site only.
 *     same-site is needed because the www → apex 308 in middleware turns the
 *     Origin into "null" on the re-sent POST.
 *   • otherwise Origin, then Referer, must name this host (www ignored).
 *   • none of the three → not a browser form (curl, the app's own fetch from
 *     an old WebView); there is no victim browser to plant a cookie in.
 */
export function isSameOriginRequest(req: Request): boolean {
  const fetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
  if (fetchSite) return fetchSite === "same-origin" || fetchSite === "same-site" || fetchSite === "none";

  const host = requestHost(req);
  const source = req.headers.get("origin") ?? req.headers.get("referer");
  if (source === null) return true;
  try {
    return stripWww(new URL(source).hostname) === host;
  } catch {
    return false; // "null" or garbage
  }
}

/* ------------------------------------------------------------- JWT claims */

type AmrEntry = { method?: string; timestamp?: number };

/** Payload of a Supabase access token. Only call on a token the server has
 *  ALREADY validated (auth.getUser() on the same session): nothing here
 *  checks the signature. */
export function accessTokenClaims(token: string | null | undefined): {
  session_id?: string;
  amr?: AmrEntry[];
} | null {
  try {
    const part = (token ?? "").split(".")[1];
    if (!part) return null;
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/** Sign-in methods GoTrue writes into `amr` when the session came from an
 *  e-mailed link or code, i.e. the holder proved the inbox. */
const INBOX_PROOF_METHODS = new Set(["recovery", "otp", "magiclink", "email/signup", "email_change", "invite"]);

/** Max age of that proof for a password change without the current password. */
const RECOVERY_WINDOW_MS = 60 * 60_000;

/** True when this session was started from an e-mailed link less than an hour ago. */
export function isRecentInboxSession(token: string | null | undefined): boolean {
  const amr = accessTokenClaims(token)?.amr ?? [];
  const now = Date.now();
  return amr.some(
    (entry) =>
      INBOX_PROOF_METHODS.has(String(entry.method)) &&
      typeof entry.timestamp === "number" &&
      now - entry.timestamp * 1000 < RECOVERY_WINDOW_MS
  );
}

/** True when the session was started by an OAuth provider (Google / Facebook). */
export function isOAuthSession(token: string | null | undefined): boolean {
  return (accessTokenClaims(token)?.amr ?? []).some((entry) => entry.method === "oauth");
}

/* ---------------------------------------------------- password verification */

/**
 * Check a password without touching the caller's cookies or the shared admin
 * client: a throwaway client signs in, and the session it created is revoked
 * straight away. Returns false on any failure.
 */
export async function verifyPassword(email: string, password: string): Promise<boolean> {
  if (!email || !password) return false;
  const probe = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await probe.auth.signInWithPassword({ email: email.toLowerCase(), password });
  if (error || !data.session) return false;
  await probe.auth.signOut({ scope: "local" }).catch(() => undefined);
  return true;
}

/* -------------------------------------------------- unverified e-mail flag */

type AppMeta = { email_unverified?: unknown; password_unset?: unknown; password_unset_session?: unknown };

export function isEmailUnverified(user: Pick<User, "app_metadata"> | null | undefined): boolean {
  return (user?.app_metadata as AppMeta | undefined)?.email_unverified === true;
}

export function isPasswordUnset(user: Pick<User, "app_metadata"> | null | undefined): boolean {
  return (user?.app_metadata as AppMeta | undefined)?.password_unset === true;
}

/** Revoke every OTHER session of the user that owns `session`. */
export async function signOutOtherSessions(session: Pick<Session, "access_token"> | null | undefined): Promise<void> {
  if (!session?.access_token) return;
  const { error } = await supabaseAdmin().auth.admin.signOut(session.access_token, "others");
  if (error) console.error("[auth] sign-out of other sessions failed:", error.message);
}

/** The inbox has been proven (reset link, confirmed e-mail change). */
export async function clearEmailUnverified(user: Pick<User, "id" | "app_metadata">): Promise<void> {
  if (!isEmailUnverified(user)) return;
  const { error } = await supabaseAdmin().auth.admin.updateUserById(user.id, {
    app_metadata: { email_unverified: false },
  });
  if (error) console.error("[auth] clearing email_unverified failed:", error.message);
}
