import { z } from "zod";
import { clientKey, fail, handleError, ok, rateLimitShared, tooMany } from "@/lib/api";
import { isSupabaseAdminConfigured, isSupabasePublicConfigured } from "@/lib/env";
import { createServerSupabaseClient, supabaseAdmin } from "@/lib/supabase/server";
import { identifierToEmail } from "@/lib/phone-account";
import { safeNextPath } from "@/lib/session";
import { NextResponse } from "next/server";
import { isSameOriginRequest } from "@/app/api/auth/_shared/security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   POST /api/auth/login — email + password sign-in, session set by the SERVER
   --------------------------------------------------------------------------
   Proven live 2026-12-31: client-side signInWithPassword succeeded and the
   header briefly showed logged-in, but NO sb-*-auth-token cookie ever
   reached the server (session-check: authCookieNames [], totalCookies 2).
   The browser client's document.cookie write was not landing in that
   browser, so the session lived only in client memory and every refresh
   was a logout.

   Signing in here instead makes @supabase/ssr write the session cookies
   through Next's cookie store, i.e. real Set-Cookie response headers —
   the same mechanism phone-login already uses. The browser client then
   reads those cookies like any other session. UI and behaviour unchanged.
   ========================================================================== */

const bodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
});

/* Why a sign-in failed, as a short code the login page can explain.
   The native form path used to collapse EVERY failure into
   invalid_credentials, so an unconfirmed address read as "wrong password".
   The reason is only ever sent after the server has checked the password
   itself, so it reveals nothing an attacker could not already learn. */
function failureCode(message: string | undefined): "email_not_confirmed" | "rate_limited" | "invalid_credentials" {
  const m = (message ?? "").toLowerCase();
  if (m.includes("email not confirmed")) return "email_not_confirmed";
  if (m.includes("too many requests") || m.includes("rate limit")) return "rate_limited";
  return "invalid_credentials";
}

export async function POST(req: Request) {
  try {
    const isFormRequest = (req.headers.get("content-type") ?? "").match(
      /application\/x-www-form-urlencoded|multipart\/form-data/
    );
    /* Login CSRF (audit F5): a foreign page must not be able to sign this
       browser in to the attacker's account by auto-submitting a form. */
    if (!isSameOriginRequest(req)) {
      if (isFormRequest)
        return NextResponse.redirect(new URL("/login?error=cross_site", req.url), 303);
      return fail("Cross-site request blocked", 403);
    }

    /* Shared across every server instance (Postgres), keyed on the trusted
       client IP. A second, per-address budget further down stops one
       account being guessed from many IPs. */
    const limited = await rateLimitShared(clientKey(req, "login"), 10, 300_000);
    if (!limited.ok) {
      if (isFormRequest)
        return NextResponse.redirect(new URL("/login?error=rate_limited", req.url), 303);
      return tooMany(limited.retryAfter);
    }

    if (!isSupabasePublicConfigured) {
      return fail("সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না।", 503);
    }

    /* Native HTML form POST (no JS bundle dependency): a stale cached
       bundle / broken hydration can never again swallow the session —
       the browser posts the form, we sign in, Set-Cookie + 303 home. */
    const contentType = req.headers.get("content-type") ?? "";
    const isForm =
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data");
    let formNext = "/";
    let parsed: { success: true; data: { email: string; password: string } } | { success: false };
    if (isForm) {
      const form = await req.formData().catch(() => null);
      const identifier = String(form?.get("email") ?? "").trim();
      const password = String(form?.get("password") ?? "");
      formNext = safeNextPath(String(form?.get("next") ?? ""), "/");
      parsed =
        identifier.includes("@") && password
          ? { success: true, data: { email: identifierToEmail(identifier), password } }
          : { success: false };
    } else {
      parsed = bodySchema.safeParse(await req.json().catch(() => null));
    }
    if (!parsed.success) {
      if (isForm)
        return NextResponse.redirect(new URL("/login?error=invalid_credentials", req.url), 303);
      return fail("Invalid login credentials", 401);
    }

    const email = parsed.data.email.toLowerCase();
    const perAccount = await rateLimitShared(`login-id:${email}`, 10, 900_000);
    if (!perAccount.ok) {
      if (isForm) return NextResponse.redirect(new URL("/login?error=rate_limited", req.url), 303);
      return tooMany(perAccount.retryAfter);
    }

    const supabase = await createServerSupabaseClient();
    let { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });

    /* Accounts created before e-mail signup moved server-side sit
       UNCONFIRMED, and Supabase answers "Email not confirmed" only after
       the password has checked out (wrong password = invalid_credentials,
       verified live). The password is proven, confirmation mail is
       unreliable here, so confirm the account and sign in — otherwise
       those users can never log in with e-mail + password.

       The inbox is still NOT proven, so the account is marked
       app_metadata.email_unverified (server-only). /auth/callback resets
       the password the first time Google/Facebook proves the address, so a
       pre-registered account cannot capture the real owner (audit F1).
       The user id comes from one indexed SQL lookup (auth_user_id_by_email,
       service_role only) instead of paging listUsers (audit F8). */
    if (error && failureCode(error.message) === "email_not_confirmed" && isSupabaseAdminConfigured) {
      try {
        const admin = supabaseAdmin();
        const { data: foundId, error: lookupError } = await admin.rpc(
          "auth_user_id_by_email" as never,
          { p_email: email } as never
        );
        if (lookupError) throw lookupError;
        const userId = typeof foundId === "string" ? foundId : undefined;
        if (userId) {
          await admin.auth.admin.updateUserById(userId, {
            email_confirm: true,
            app_metadata: { email_unverified: true },
          });
          ({ data, error } = await supabase.auth.signInWithPassword({
            email,
            password: parsed.data.password,
          }));
        }
      } catch (confirmProblem) {
        console.error("[login] auto-confirm failed:", (confirmProblem as Error).message);
      }
    }

    /* A suspended account (profiles.is_active = false) gets the same answer as
       a wrong password, exactly like phone-login, and the session that was
       just issued is revoked again (audit F7). */
    let suspended = false;
    if (!error && data.user && isSupabaseAdminConfigured) {
      const { data: profile } = await supabaseAdmin()
        .from("profiles")
        .select("is_active")
        .eq("id", data.user.id)
        .maybeSingle();
      if ((profile as { is_active?: boolean | null } | null)?.is_active === false) {
        await supabase.auth.signOut().catch(() => undefined);
        suspended = true;
      }
    }

    if (suspended || error || !data.user) {
      if (isForm) {
        const back = new URL("/login", req.url);
        back.searchParams.set("error", suspended ? "invalid_credentials" : failureCode(error?.message));
        /* Keep the typed identifier visible so a spelling slip
           (foisal vs foysal) is obvious instead of looking like a
           wrong-password mystery. Never echo the password. */
        back.searchParams.set("email", parsed.data.email);
        return NextResponse.redirect(back, 303);
      }
      /* Pass Supabase's message through: the form translates the known
         ones (invalid credentials / email not confirmed / rate limit). */
      return fail(suspended ? "Invalid login credentials" : error?.message ?? "Invalid login credentials", 401);
    }

    if (isForm) return NextResponse.redirect(new URL(formNext, req.url), 303);
    return ok({ userId: data.user.id });
  } catch (error) {
    return handleError(error);
  }
}
