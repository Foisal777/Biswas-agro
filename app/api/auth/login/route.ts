import { z } from "zod";
import { clientKey, fail, handleError, ok, rateLimit, tooMany } from "@/lib/api";
import { isSupabasePublicConfigured } from "@/lib/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";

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

export async function POST(req: Request) {
  try {
    const limited = rateLimit(clientKey(req, "login"), 10, 300_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    if (!isSupabasePublicConfigured) {
      return fail("সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না।", 503);
    }

    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail("Invalid login credentials", 401);

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
    });

    if (error || !data.user) {
      /* Pass Supabase's message through: the form translates the known
         ones (invalid credentials / email not confirmed / rate limit). */
      return fail(error?.message ?? "Invalid login credentials", 401);
    }

    return ok({ userId: data.user.id });
  } catch (error) {
    return handleError(error);
  }
}
