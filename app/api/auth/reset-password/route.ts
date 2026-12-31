import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { clientKey, fail, ok, rateLimitShared, tooMany } from "@/lib/api";
import { isDbConfigured } from "@/lib/db";
import { isSupabaseAdminConfigured, isSupabasePublicConfigured } from "@/lib/env";
import { createServerSupabaseClient, supabaseAdmin } from "@/lib/supabase/server";
import {
  accessTokenClaims,
  isOAuthSession,
  isPasswordUnset,
  isRecentInboxSession,
  isSameOriginRequest,
  signOutOtherSessions,
  verifyPassword,
} from "@/app/api/auth/_shared/security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   POST /api/auth/reset-password — set the new password on the SERVER
   --------------------------------------------------------------------------
   The reset form used to call supabase.auth.updateUser() from the browser
   client. In the owner's Chrome that client could not reliably read the
   session cookie (proven 2026-12-31: no sb-*-auth-token reached the
   server), and worse, if the browser was signed in as a different account
   (Google) the password was changed on THAT account while the page showed
   "successful".

   Native form POST here instead: the recovery session cookie is read by
   the server, updateUser runs against exactly that session, and success
   is only claimed after Supabase confirms. Then we sign the recovery
   session out and send the visitor to /login to prove the new password.

   Who may set a password (audit F6). Holding *a* session is not enough —
   a borrowed phone or a stolen cookie would become permanent ownership:

     • recovery: the session came from an e-mailed link < 1 hour ago
       (`amr` claim in the access token: recovery / otp / magiclink);
     • current:  the current password was sent and checked HERE, not in the
       browser (JSON mode, used by the profile / security forms);
     • first:    the account has no password yet (Google-only account
       setting its first one, components/account/linked-accounts-card);
     • unset:    /auth/callback replaced a pre-registered password after
       Google/Facebook proved the address (app_metadata.password_unset),
       and this is that OAuth session.

   After a change every OTHER session is revoked. A recovery reset also
   proves the inbox, so app_metadata.email_unverified is cleared (F1).

   Two request shapes:
     • form POST (reset-password page) → 303 redirects, recovery only;
     • JSON { password, currentPassword? } → { ok, message }.

   Note: the browser can still call Supabase's own /auth/v1/user directly
   with its session. Enable "Secure password change" in Supabase Auth so
   that path also needs a recent sign-in.
   ========================================================================== */

type Grant = "recovery" | "current" | "first" | "unset";

function back(req: Request, error: string) {
  const url = new URL("/reset-password", req.url);
  url.searchParams.set("error", error);
  const res = NextResponse.redirect(url, 303);
  res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
  return res;
}

/** Same rule as /api/account/identities: auth.users holds a password hash. */
async function userHasPassword(user: User): Promise<boolean> {
  let has = Boolean(user.identities?.some((i) => i.provider === "email"));
  if (user.email && isDbConfigured()) {
    const { db } = await import("@/lib/db");
    const { data } = await db()
      .rpc("login_help", { p_email: user.email })
      .then((r) => r, () => ({ data: null }));
    const row = data as { exists?: boolean; has_password?: boolean } | null;
    if (row?.exists === true) has = row.has_password === true;
  }
  return has;
}

async function grantFor(
  user: User,
  accessToken: string | undefined,
  currentPassword: string | null
): Promise<Grant | null> {
  if (isRecentInboxSession(accessToken)) return "recovery";
  if (isPasswordUnset(user)) {
    const stamped = (user.app_metadata as { password_unset_session?: unknown }).password_unset_session;
    const sessionId = accessTokenClaims(accessToken)?.session_id;
    if ((sessionId && stamped === sessionId) || isOAuthSession(accessToken)) return "unset";
  }
  if (currentPassword) {
    return user.email && (await verifyPassword(user.email, currentPassword)) ? "current" : null;
  }
  if (!(await userHasPassword(user))) return "first";
  return null;
}

/** Set the password, then tidy the flags and the other sessions. */
async function applyPassword(
  supabase: SupabaseClient,
  user: User,
  accessToken: string | undefined,
  password: string,
  grant: Grant
): Promise<string | null> {
  const appMetadata: Record<string, unknown> = {};
  if (grant === "recovery") appMetadata.email_unverified = false;
  if (isPasswordUnset(user)) {
    appMetadata.password_unset = false;
    appMetadata.password_unset_session = null;
  }

  if (isSupabaseAdminConfigured) {
    /* Admin update: the decision was made above, and it does not depend on
       Supabase's own reauthentication window for old sessions. */
    const { error } = await supabaseAdmin().auth.admin.updateUserById(user.id, {
      password,
      ...(Object.keys(appMetadata).length ? { app_metadata: appMetadata } : {}),
    });
    if (error) return error.message;
  } else {
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error || !data.user || data.user.id !== user.id) return error?.message ?? "user mismatch";
  }

  if (isSupabaseAdminConfigured && accessToken) await signOutOtherSessions({ access_token: accessToken });
  return null;
}

async function loadSession() {
  const supabase = await createServerSupabaseClient();
  // getSession() first (it may rotate an expired token), then validate that
  // same token with getUser(); claims are only read after validation.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user, accessToken: user ? session?.access_token : undefined };
}

async function handleJson(req: Request) {
  const body = (await req.json().catch(() => null)) as { password?: unknown; currentPassword?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password : "";
  const current = typeof body?.currentPassword === "string" && body.currentPassword ? body.currentPassword : null;
  if (password.length < 8 || password.length > 72) return fail("নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।", 422);

  try {
    const { supabase, user, accessToken } = await loadSession();
    if (!user) return fail("এই কাজটি করতে আগে লগইন করুন", 401);

    const perAccount = await rateLimitShared(`reset-password-id:${user.id}`, 10, 900_000);
    if (!perAccount.ok) return tooMany(perAccount.retryAfter);

    const grant = await grantFor(user, accessToken, current);
    if (!grant) return fail("বর্তমান পাসওয়ার্ড মিলছে না।", 403, { currentPassword: "বর্তমান পাসওয়ার্ড মিলছে না।" });

    const problem = await applyPassword(supabase, user, accessToken, password, grant);
    if (problem) {
      console.error("[reset-password] update failed:", problem);
      return fail(
        /should be|weak|characters/i.test(problem)
          ? "পাসওয়ার্ডটি যথেষ্ট শক্তিশালী নয় — কমপক্ষে ৮ অক্ষর, অক্ষর ও সংখ্যা মিশিয়ে দিন।"
          : "পাসওয়ার্ড বদলানো যায়নি। আবার চেষ্টা করুন।",
        422
      );
    }
    return ok({ grant });
  } catch (err) {
    console.error("[reset-password] unexpected failure:", (err as Error).message);
    return fail("পাসওয়ার্ড বদলানো যায়নি। আবার চেষ্টা করুন।", 500);
  }
}

export async function POST(req: Request) {
  const isJson = (req.headers.get("content-type") ?? "").includes("application/json");

  if (!isSameOriginRequest(req)) return isJson ? fail("Cross-site request blocked", 403) : back(req, "update_failed");

  const limited = await rateLimitShared(clientKey(req, "reset-password"), 10, 300_000);
  if (!limited.ok) return isJson ? tooMany(limited.retryAfter) : back(req, "rate_limited");
  if (!isSupabasePublicConfigured) return isJson ? fail("সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না।", 503) : back(req, "not_configured");

  if (isJson) return handleJson(req);

  const form = await req.formData().catch(() => null);
  const password = String(form?.get("password") ?? "");
  const confirm = String(form?.get("confirm") ?? "");
  if (password.length < 8) return back(req, "too_short");
  if (password !== confirm) return back(req, "mismatch");

  try {
    const { supabase, user, accessToken } = await loadSession();
    if (!user) return back(req, "session_missing");

    /* The reset page is for e-mailed recovery links only. Any other session
       (a borrowed phone, a stolen cookie) must prove the current password
       through the profile form instead. */
    if (!isRecentInboxSession(accessToken)) return back(req, "session_missing");

    const problem = await applyPassword(supabase, user, accessToken, password, "recovery");
    if (problem) {
      console.error("[reset-password] updateUser failed:", problem);
      return back(req, "update_failed");
    }

    // Global sign-out: the recovery session ends too, the new password is
    // proven on /login.
    await supabase.auth.signOut().catch(() => undefined);
    const url = new URL("/login", req.url);
    url.searchParams.set("reset", "done");
    if (user.email) url.searchParams.set("email", user.email);
    const res = NextResponse.redirect(url, 303);
    res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res;
  } catch (err) {
    console.error("[reset-password] unexpected failure:", (err as Error).message);
    return back(req, "update_failed");
  }
}
