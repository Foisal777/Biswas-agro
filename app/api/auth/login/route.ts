import { z } from "zod";
import { clientKey, fail, handleError, ok, rateLimit, tooMany } from "@/lib/api";
import { isSupabasePublicConfigured } from "@/lib/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { identifierToEmail } from "@/lib/phone-account";
import { safeNextPath } from "@/lib/session";
import { NextResponse } from "next/server";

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
    const limited = rateLimit(clientKey(req, "login"), 10, 300_000);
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

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
    });

    if (error || !data.user) {
      if (isForm) {
        const back = new URL("/login", req.url);
        back.searchParams.set("error", failureCode(error?.message));
        /* Keep the typed identifier visible so a spelling slip
           (foisal vs foysal) is obvious instead of looking like a
           wrong-password mystery. Never echo the password. */
        back.searchParams.set("email", parsed.data.email);
        return NextResponse.redirect(back, 303);
      }
      /* Pass Supabase's message through: the form translates the known
         ones (invalid credentials / email not confirmed / rate limit). */
      return fail(error?.message ?? "Invalid login credentials", 401);
    }

    if (isForm) return NextResponse.redirect(new URL(formNext, req.url), 303);
    return ok({ userId: data.user.id });
  } catch (error) {
    return handleError(error);
  }
}
