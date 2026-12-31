import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { EmailOtpType, Session, User } from "@supabase/supabase-js";
import { createServerSupabaseClient, getSessionUser, supabaseAdmin } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/session";
import { isSupabaseAdminConfigured, isSupabasePublicConfigured } from "@/lib/env";
import {
  accessTokenClaims,
  clearEmailUnverified,
  isEmailUnverified,
  isSameOriginRequest,
  signOutOtherSessions,
} from "@/app/api/auth/_shared/security";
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

   Login CSRF on e-mail links (audit F5): a `token_hash` link signs the
   browser in to whichever account it was issued for, so an attacker could
   send a victim their OWN magic/recovery link and the victim would quietly
   use the attacker's account. A GET with `token_hash` therefore only shows
   a confirm page; the token is redeemed by the same-origin POST its button
   sends. A foreign page cannot press that button (frame-ancestors 'none')
   and a cross-site POST is refused. Bonus: mail scanners that pre-open
   links no longer burn the single-use token.

   Pre-registered accounts (audit F1): an account whose address was never
   proven carries app_metadata.email_unverified. When Google/Facebook signs
   in with that same address, the provider has just proven the inbox, so
   the old password (possibly set by someone else) is replaced with a random
   one, every other session is revoked and the user is told to set a new
   password from the profile page.
   ========================================================================== */

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/** Confirm page for e-mailed links: one button, a same-origin POST, no JS. */
function confirmPage(url: URL): NextResponse {
  const hidden = ["token_hash", "type", "next"]
    .map((name) => {
      const value = url.searchParams.get(name);
      return value === null ? "" : `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
    })
    .join("");
  const html = [
    "<!doctype html><html lang=\"bn\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
    "<meta name=\"robots\" content=\"noindex,nofollow\">",
    "<title>লগইন নিশ্চিত করুন | বিশ্বাস এগ্রো</title>",
    "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf7f2;",
    "color:#1c1917;font-family:system-ui,sans-serif;text-align:center;padding:1rem}",
    "main{max-width:24rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0 0 1.25rem;color:#57534e;",
    "font-size:.9rem;line-height:1.5}button{min-height:44px;padding:0 1.5rem;border:0;border-radius:999px;",
    "background:#1c1917;color:#fef3c7;font-size:.95rem;font-weight:600;cursor:pointer}</style></head>",
    "<body><main><h1>চালিয়ে যেতে নিশ্চিত করুন</h1>",
    "<p>লিংকটি আপনার নিজের ইমেইলে এসে থাকলে নিচের বাটনে চাপুন। অন্য কেউ লিংক পাঠিয়ে থাকলে এখানেই থামুন।</p>",
    `<form method="post" action="/auth/callback">${hidden}<button type="submit">চালিয়ে যান</button></form>`,
    "</main></body></html>",
  ].join("");
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0, must-revalidate",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}

/** An OAuth identity on this user carries the account's own address. */
function oauthProvesEmail(user: User): boolean {
  const email = user.email?.trim().toLowerCase();
  if (!email) return false;
  return (user.identities ?? []).some((identity) => {
    if (identity.provider !== "google" && identity.provider !== "facebook") return false;
    const data = (identity.identity_data ?? {}) as { email?: unknown; email_verified?: unknown };
    return (
      typeof data.email === "string" &&
      data.email.trim().toLowerCase() === email &&
      data.email_verified !== false
    );
  });
}

/**
 * The OAuth provider proved the inbox of an account that was confirmed
 * without proof. Whoever set its password may not be the owner: replace it,
 * revoke every other session and leave a note in the notification centre.
 * The flag `password_unset` lets this session set a new password from the
 * profile page without knowing the random one (api/auth/reset-password).
 */
async function secureAfterOAuthProof(user: User, session: Session): Promise<void> {
  const admin = supabaseAdmin();
  const { error } = await admin.auth.admin.updateUserById(user.id, {
    password: randomBytes(32).toString("base64url"),
    app_metadata: {
      email_unverified: false,
      password_unset: true,
      password_unset_session: accessTokenClaims(session.access_token)?.session_id ?? null,
    },
  });
  if (error) {
    console.error("[auth/callback] password reset after OAuth proof failed:", error.message);
    return;
  }
  await signOutOtherSessions(session);
  const { error: noteError } = await admin.from("notifications").insert({
    user_id: user.id,
    kind: "system",
    title_bn: "নিরাপত্তার জন্য পাসওয়ার্ড রিসেট করা হয়েছে",
    body_bn:
      "গুগল/ফেসবুক দিয়ে আপনার ইমেইল যাচাই হয়েছে। নিরাপত্তার জন্য আগের পাসওয়ার্ড বাতিল করে অন্য সব ডিভাইস থেকে লগআউট করা হয়েছে। প্রোফাইল থেকে নতুন পাসওয়ার্ড সেট করতে পারবেন।",
    link: "/account/profile",
  });
  if (noteError) console.warn("[auth/callback] notification not stored:", noteError.message);
}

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
  /* E-mailed links are redeemed by the confirm page's POST (see above).
     Provider errors and the OAuth `code` path are unchanged: PKCE already
     ties the code to the browser that started the flow. */
  if (!url.searchParams.get("error") && url.searchParams.get("token_hash") && url.searchParams.get("type")) {
    return confirmPage(url);
  }
  return complete(url);
}

export async function POST(req: Request) {
  const origin = new URL(req.url).origin;
  const target = new URL("/auth/callback", origin);
  if (!isSameOriginRequest(req)) {
    const res = NextResponse.redirect(new URL("/login?error=cross_site", origin), 303);
    res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res;
  }
  const form = await req.formData().catch(() => null);
  for (const name of ["token_hash", "type", "next"]) {
    const value = form?.get(name);
    if (typeof value === "string" && value) target.searchParams.set(name, value);
  }
  return complete(target);
}

async function complete(url: URL) {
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

  // 303, not 307: this also answers the confirm page's POST, and a 307 would
  // re-POST the form to /login.
  const fail = (errorKey: string, reason?: string, status = 303) => {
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
    let authedUser: User | null = null;
    let session: Session | null = null;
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
        authedUser = data.user;
        session = data.session;
      }
    } else if (code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (error || !data.user) {
        authErrorMessage = error?.message ?? "no user returned";
        console.error("[auth/callback] exchangeCodeForSession failed:", authErrorMessage);
      } else {
        userId = data.user.id;
        authedUser = data.user;
        session = data.session;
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

    /* Audit F1: see the header. Only on the OAuth `code` path (sign-in or
       "link Google"), never on a recovery round-trip. A confirmed e-mail
       change proves the new inbox, so it clears the flag instead. */
    if (authedUser && isSupabaseAdminConfigured && isEmailUnverified(authedUser)) {
      try {
        if (code && !tokenHash && !isRecovery && session && oauthProvesEmail(authedUser)) {
          await secureAfterOAuthProof(authedUser, session);
        } else if (otpType === "email_change") {
          await clearEmailUnverified(authedUser);
        }
      } catch (flagProblem) {
        console.error("[auth/callback] unverified-email step failed:", (flagProblem as Error).message);
      }
    }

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
