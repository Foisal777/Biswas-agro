import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createServerSupabaseClient, getSessionUser } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/session";
import { isSupabasePublicConfigured } from "@/lib/env";
import { REF_COOKIE } from "@/lib/referral-cookie";
import { extractGoogleIdentity, isRealEmail } from "@/lib/account-identities";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VALID_OTP_TYPES = new Set<EmailOtpType>([
  "email",
  "signup",
  "recovery",
  "invite",
  "magiclink",
  "email_change",
]);

/* ==========================================================================
   GET /auth/callback — return address for OAuth (PKCE) & email links
   --------------------------------------------------------------------------
   Supports two Supabase verification paths:

   1. `?token_hash=…&type=…` (recommended for email confirmation / recovery /
      invite / magic links). Does NOT depend on a PKCE `code-verifier` cookie,
      so opening a link from Gmail's in-app browser, a different browser, or a
      different device always succeeds.
   2. `?code=…` (OAuth PKCE round-trip for Google/Facebook, plus legacy email
      links generated with `{{ .ConfirmationURL }}`).

   If a PKCE exchange fails (e.g. double-tap / reload after the first request
   already succeeded and consumed the verifier cookie), we check whether a valid
   session already exists before reporting failure. Error codes are short keys
   translated into friendly Bengali on `/login` — raw SDK text never reaches
   the UI.
   ========================================================================== */

function classifyAuthError(raw: string): "pkce_missing" | "link_expired" | "callback_failed" {
  const m = raw.toLowerCase();
  if (m.includes("code verifier") || m.includes("pkce")) return "pkce_missing";
  if (
    m.includes("otp_expired") ||
    m.includes("expired") ||
    m.includes("invalid") ||
    m.includes("already") ||
    m.includes("used")
  ) {
    return "link_expired";
  }
  return "callback_failed";
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type");
  const otpType = rawType && VALID_OTP_TYPES.has(rawType as EmailOtpType)
    ? (rawType as EmailOtpType)
    : null;
  const fallbackNext = otpType === "recovery" ? "/reset-password" : "/";
  const next = safeNextPath(url.searchParams.get("next"), fallbackNext);
  const isRecovery = otpType === "recovery" || next === "/reset-password";

  const redirectTo = (path: string, clearRef = false) => {
    const res = NextResponse.redirect(new URL(path, url.origin), 303);
    res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    if (clearRef) res.cookies.set(REF_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  };

  const fail = (errorKey: string, reason?: string, status = 307) => {
    const target = new URL("/login", url.origin);
    target.searchParams.set("error", errorKey);
    if (isRecovery) target.searchParams.set("flow", "recovery");
    if (errorKey === "callback_failed" && reason) {
      target.searchParams.set("reason", reason.slice(0, 120));
    }
    const res = NextResponse.redirect(target, status);
    res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res;
  };

  const isProfileLinkFlow = next.startsWith("/account/profile");

  const failLink = (rawCode: string, description = "") => {
    const m = `${rawCode} ${description}`.toLowerCase();
    let key = "link_failed";
    if (m.includes("already_exists") || m.includes("already linked")) key = "already_linked";
    else if (m.includes("manual linking")) key = "manual_linking_disabled";
    else if (rawCode === "access_denied") key = "access_denied";
    else if (m.includes("expired") || m.includes("invalid")) key = "link_expired";
    const target = new URL("/account/profile", url.origin);
    target.searchParams.set("linkError", key);
    const res = NextResponse.redirect(target, 303);
    res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res;
  };

  // The provider (or Supabase) reported a problem instead of a code/token.
  const providerError = url.searchParams.get("error");
  if (providerError) {
    const errorCode = url.searchParams.get("error_code") ?? "";
    const description = url.searchParams.get("error_description") ?? providerError;
    console.error("[auth/callback] provider error:", errorCode || providerError, description);
    if (isProfileLinkFlow) return failLink(errorCode || providerError, description);
    if (errorCode === "otp_expired" || /expired|invalid/i.test(description)) {
      return fail("link_expired");
    }
    if (providerError === "access_denied") return fail("access_denied");
    return fail("callback_failed", providerError);
  }

  if (!isSupabasePublicConfigured) {
    console.error("[auth/callback] Supabase is not configured (missing env names)");
    return fail("not_configured");
  }

  if (!code && !(tokenHash && otpType)) {
    console.error("[auth/callback] no code or token_hash in the request");
    return fail("no_code");
  }

  try {
    const supabase = await createServerSupabaseClient();
    let userId: string | null = null;
    let authErrorMessage: string | null = null;

    if (tokenHash && otpType) {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: otpType,
      });
      if (error || !data.user) {
        authErrorMessage = error?.message ?? "no user returned";
        console.error("[auth/callback] verifyOtp failed:", authErrorMessage);
      } else {
        userId = data.user.id;
      }
    } else if (code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (error || !data.user) {
        authErrorMessage = error?.message ?? "no user returned";
        console.error("[auth/callback] exchangeCodeForSession failed:", authErrorMessage);
      } else {
        userId = data.user.id;
      }
    }

    if (!userId) {
      /* Double-tap / browser reload / link preload: if the first request
         already completed and set the session cookies, send the signed-in user
         straight to their destination instead of flashing a PKCE error. */
      const { data: existing } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
      /* NEVER for recovery: the browser may already be signed in as a
         DIFFERENT account (e.g. Google). Falling back to that session sent
         the visitor to /reset-password, where updateUser() happily changed
         the OTHER account's password and showed "successful" — while the
         account the reset link was for kept its old password and login
         stayed invalid_credentials. A failed recovery exchange must fail. */
      if (existing?.user && !isRecovery) {
        return redirectTo(next, true);
      }
      if (isProfileLinkFlow) {
        return failLink(authErrorMessage ?? "", authErrorMessage ?? "");
      }
      const key = classifyAuthError(authErrorMessage ?? "");
      return fail(key, authErrorMessage ?? undefined);
    }

    // Make sure the profile row exists (the DB trigger normally does this).
    await getSessionUser();

    /* Keep public.profiles synced after linking Google or confirming a new email. */
    if (otpType === "email_change" || next.includes("linked=google") || next.includes("linked=email")) {
      try {
        const { data: userData } = await supabase.auth.getUser();
        const authed = userData?.user;
        if (authed) {
          const { db } = await import("@/lib/db");
          const { data: prof } = await db()
            .from("profiles")
            .select("email, avatar_url")
            .eq("id", authed.id)
            .maybeSingle();
          const patch: { email?: string; avatar_url?: string; updated_at?: string } = {};
          if (otpType === "email_change" && authed.email && isRealEmail(authed.email)) {
            patch.email = authed.email.toLowerCase();
          }
          if (next.includes("linked=google")) {
            const google = extractGoogleIdentity(authed);
            if (google.email && (!prof?.email || !isRealEmail(prof.email))) {
              patch.email = google.email;
            }
            if (google.avatarUrl && !prof?.avatar_url) {
              patch.avatar_url = google.avatarUrl;
            }
          }
          if (Object.keys(patch).length > 0) {
            patch.updated_at = new Date().toISOString();
            await db().from("profiles").update(patch).eq("id", authed.id);
          }
        }
      } catch (syncErr) {
        console.warn("[auth/callback] profile sync skipped:", (syncErr as Error).message);
      }
    }

    /* A referral link is clicked days before signup, so the code waits in a
       cookie (see components/referral-catcher.tsx). This is the first moment
       there is a profile to attach it to. Failure is logged, never shown: the
       account exists either way and the code can still be entered by hand on
       /account/wallet. */
    try {
      const ref = (await cookies()).get(REF_COOKIE)?.value;
      if (ref) {
        const { db } = await import("@/lib/db");
        const refCode = decodeURIComponent(ref);
        // Influencer promo token first, then a normal profile code.
        const { data: viaToken } = await db().rpc("referrer_for_token", {
          p_code: refCode,
          p_user: userId,
        });
        if (viaToken) {
          await db()
            .from("profiles")
            .update({ referred_by: viaToken as string, referred_at: new Date().toISOString() })
            .eq("id", userId)
            .is("referred_by", null);
        } else {
          const { error: refError } = await db().rpc("apply_referral", {
            p_user: userId,
            p_code: refCode,
          });
          if (refError) console.warn("[auth/callback] referral not applied:", refError.message);
        }
      }
    } catch (refProblem) {
      console.warn("[auth/callback] referral step skipped:", (refProblem as Error).message);
    }

    return redirectTo(next, true);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unexpected error";
    console.error("[auth/callback] unexpected failure:", message);
    return fail(classifyAuthError(message), message);
  }
}
