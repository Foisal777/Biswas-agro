import { z } from "zod";
import { clientKey, fail, handleError, ok, rateLimit, tooMany } from "@/lib/api";
import { isSupabaseAdminConfigured, isSupabasePublicConfigured } from "@/lib/env";
import { isBdMobile, phoneDigits, phoneToEmail } from "@/lib/phone-account";
import { createServerSupabaseClient, supabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   POST /api/auth/phone-login — sign in with any linked BD mobile + password
   --------------------------------------------------------------------------
   Works for BOTH:
     • mobile-signup accounts (`017XXXXXXXX@phone.bishwasagro.local`)
     • email / Google accounts that linked a mobile number via /account/profile

   Enumeration-safe: every failure (unknown number, wrong password, inactive)
   returns the exact same generic 401 message, and the user's real email is
   never returned to the browser.
   ========================================================================== */

const GENERIC_FAIL = "মোবাইল নম্বর বা পাসওয়ার্ড মিলছে না।";

const bodySchema = z.object({
  phone: z.string().trim().min(10).max(20),
  password: z.string().min(1).max(72),
});

export async function POST(req: Request) {
  try {
    const limited = rateLimit(clientKey(req, "phone-login"), 10, 300_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    if (!isSupabasePublicConfigured || !isSupabaseAdminConfigured) {
      return fail("সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না।", 503);
    }

    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail(GENERIC_FAIL, 401);

    const digits = phoneDigits(parsed.data.phone);
    if (!isBdMobile(digits)) return fail(GENERIC_FAIL, 401);

    const admin = supabaseAdmin();
    let targetEmail = phoneToEmail(digits);

    const { data: profile } = await admin
      .from("profiles")
      .select("id, is_active")
      .eq("phone", digits)
      .maybeSingle();

    if (profile) {
      if (profile.is_active === false) return fail(GENERIC_FAIL, 401);
      const { data: authRecord } = await admin.auth.admin.getUserById(profile.id);
      if (authRecord?.user?.email) {
        targetEmail = authRecord.user.email.toLowerCase();
      }
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: targetEmail,
      password: parsed.data.password,
    });

    if (error || !data.user) return fail(GENERIC_FAIL, 401);

    return ok({ userId: data.user.id });
  } catch (error) {
    return handleError(error);
  }
}
