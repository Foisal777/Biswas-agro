import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { clientKey, created, fail, handleError, rateLimitShared, tooMany } from "@/lib/api";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { claimReferralCode } from "@/lib/referral-claim";
import { REF_COOKIE } from "@/lib/referral-cookie";
import { supabaseAdmin } from "@/lib/supabase/server";
import { PHONE_ACCOUNT_DOMAIN } from "@/lib/phone-account";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   POST /api/auth/email-signup — e-mail account, confirmed immediately
   --------------------------------------------------------------------------
   Proven live 2026-12-31: client auth.signUp() created the user UNCONFIRMED
   (email_verified false, no session), and sign-in with the correct password
   then failed "Email not confirmed" — so every new e-mail account looked
   like a wrong password, while mobile (server-created, confirmed) and
   Google worked. Confirmation mail depends on Supabase SMTP, which is not
   reliable for this project.

   Same pattern as phone-signup: this route holds the secret key, creates
   the user already confirmed, and returns only "created". The form then
   signs in through POST /api/auth/login so the session cookie is written
   by the server. No tokens are ever returned here.

   "Confirmed" here proves nothing about the inbox, and Supabase links a
   later Google/Facebook sign-in to a confirmed account with the same
   address. So the account also carries app_metadata.email_unverified
   (server-only); /auth/callback resets the password when an OAuth provider
   proves the address, which shuts out anyone who pre-registered it
   (audit F1). The 409 for an existing address stays: without inbox proof
   it cannot be hidden, and the shared rate limit is the mitigation (F4).
   ========================================================================== */

const bodySchema = z.object({
  name: z.string().trim().min(2, "আপনার নাম লিখুন").max(80),
  email: z.string().trim().email("সঠিক ইমেইল লিখুন").max(254),
  password: z.string().min(8, "অন্তত ৮ অক্ষরের পাসওয়ার্ড দিন").max(72),
  phone: z.string().trim().max(20).optional(),
});

export async function POST(req: Request) {
  try {
    const limited = await rateLimitShared(clientKey(req, "email-signup"), 5, 600_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    if (!isSupabaseAdminConfigured) {
      return fail("সাইন আপ এই মুহূর্তে বন্ধ — সার্ভার কনফিগারেশন নেই।", 503);
    }

    const json = await req.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "তথ্যগুলো ঠিকভাবে দিন।", 422);
    }

    const email = parsed.data.email.toLowerCase();
    /* The synthetic domain belongs to mobile accounts (lib/phone-account.ts);
       an e-mail signup on it would claim that number for phone-login. */
    if (email.endsWith(`@${PHONE_ACCOUNT_DOMAIN}`)) {
      return fail("সঠিক ইমেইল লিখুন", 422);
    }
    const admin = supabaseAdmin();

    const { data: createdUser, error: createError } = await admin.auth.admin.createUser({
      email,
      password: parsed.data.password,
      email_confirm: true,
      app_metadata: { email_unverified: true },
      user_metadata: {
        full_name: parsed.data.name,
        phone: parsed.data.phone || null,
        signup_channel: "email",
      },
    });

    if (createError) {
      const message = createError.message.toLowerCase();
      if (message.includes("already") || message.includes("exists") || message.includes("registered")) {
        return fail("এই ইমেইলে অ্যাকাউন্ট আছে — লগইন করুন।", 409);
      }
      console.error("[email-signup] createUser failed:", createError.message);
      return fail("অ্যাকাউন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।", 502);
    }

    const userId = createdUser.user?.id;
    if (!userId) return fail("অ্যাকাউন্ট তৈরি হয়নি — আবার চেষ্টা করুন।", 502);

    const { error: profileError } = await admin.from("profiles").upsert(
      {
        id: userId,
        full_name: parsed.data.name,
        role: "customer",
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );
    if (profileError) {
      console.error("[email-signup] profile upsert failed:", profileError.message);
    }

    try {
      const ref = (await cookies()).get(REF_COOKIE)?.value;
      if (ref) await claimReferralCode(admin, userId, ref);
    } catch (refProblem) {
      console.warn("[email-signup] referral step skipped:", (refProblem as Error).message);
    }

    return created({ email });
  } catch (error) {
    return handleError(error);
  }
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed" }, { status: 405 });
}
