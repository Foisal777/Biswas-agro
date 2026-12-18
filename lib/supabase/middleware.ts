import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { SUPABASE_PUBLIC_KEY, SUPABASE_URL, isSupabasePublicConfigured } from "@/lib/env";
import { normalizeRole } from "@/lib/session";
import { devAuthIdentity } from "@/lib/dev-auth";
import { withDeadline } from "@/lib/fetch-deadline";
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
  supabase: SupabaseClient | null;
  /** Why auth validation failed, when it did: a timeout/network error is NOT
   *  an expired session, and the login page must not claim it is. */
  authError: "timeout" | "network" | null;
  /** True when the profiles role read itself failed (RLS/column/timeout) —
   *  distinct from "row exists and role is customer". */
  profileError: boolean;
};

export async function updateSession(
  req: NextRequest,
  options: { nonce?: string; withRole?: boolean } = {}
): Promise<SessionResult> {
  const requestHeaders = new Headers(req.headers);
  if (options.nonce) requestHeaders.set("x-nonce", options.nonce);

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
      supabase: null,
      authError: null,
      profileError: false,
    };
  }

  if (!isSupabasePublicConfigured) {
    return { response, user: null, role: null, supabase: null, authError: null, profileError: false };
  }

  /* The admin door gets a longer budget than the storefront shell: bouncing
     a correctly signed-in owner back to the login form because Supabase took
     3.1s to answer is exactly the "login success, but stays on login page"
     report. Storefront pages keep the short deadline — degraded chrome beats
     a slow page there, but the panel gate must not fail closed on latency. */
  const timeoutMs = options.withRole
    ? Math.max(MIDDLEWARE_AUTH_TIMEOUT_MS, 8000)
    : MIDDLEWARE_AUTH_TIMEOUT_MS;

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    global: { fetch: withDeadline(timeoutMs) },
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) req.cookies.set(name, value);
        response = NextResponse.next({ request: { headers: requestHeaders } });
        for (const { name, value, options: cookieOptions } of cookiesToSet) {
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
    const sentAuthCookie = req.cookies
      .getAll()
      .some((c) => /^sb-.*-auth-token/.test(c.name) && c.value);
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

  if (!user) return { response, user: null, role: null, supabase, authError, profileError: false };
  if (!options.withRole)
    return { response, user, role: null, supabase, authError: null, profileError: false };

  /* Role resolution, most authoritative first:
       1. profiles row (role + is_active)
       2. profiles row, role only — an older/hand-edited schema missing
          is_active must not fail the whole select and demote an admin
       3. auth app_metadata.role — written only by service-role/SQL
          (MAKE_ADMINS.sql sets it), so it is trustworthy, and it covers a
          missing profile row (user created before the trigger existed)
     A query ERROR is reported via profileError instead of silently becoming
     "customer", which is what made a real admin look like a broken login. */
  let role: UserRole = "customer";
  let profileError = false;
  const metadataRole = normalizeRole(
    (user.app_metadata as { role?: unknown } | undefined)?.role
  );
  try {
    let { data, error } = await supabase
      .from("profiles")
      .select("role, is_active")
      .eq("id", user.id)
      .maybeSingle();
    if (error) {
      const retry = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      data = retry.data as typeof data;
      error = retry.error;
    }
    if (error) {
      profileError = true;
      console.error("[middleware] profiles role read failed:", error.message);
      role = metadataRole;
    } else {
      const row = data as { role?: string; is_active?: boolean | null } | null;
      if (!row) {
        role = metadataRole;
      } else if (row.is_active === false) {
        role = "customer";
      } else {
        role = normalizeRole(row.role);
        /* Profile says customer but the service-written metadata says admin:
           MAKE_ADMINS ran against a profile row that was later recreated by
           the signup trigger (or vice versa). Metadata wins for panel roles
           only — it can only be set with the secret key / direct SQL. */
        if (role === "customer" && metadataRole !== "customer") role = metadataRole;
      }
    }
  } catch (error) {
    profileError = true;
    console.error("[middleware] profiles role read threw:", (error as Error)?.message);
    role = metadataRole;
  }

  return { response, user, role, supabase, authError: null, profileError };
}
