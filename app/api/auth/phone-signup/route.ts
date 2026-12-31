import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { clientKey, created, fail, handleError, rateLimitShared, tooMany } from "@/lib/api";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { isBdMobile, phoneDigits, phoneToEmail } from "@/lib/phone-account";
import { claimReferralCode } from "@/lib/referral-claim";
import { REF_COOKIE } from "@/lib/referral-cookie";
import { supabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   POST /api/auth/phone-signup — account with a mobile number, no OTP
   --------------------------------------------------------------------------
   The user types name + mobile + password. This route (the only place with the
   secret key) creates the auth user already confirmed, with
   `01712345678@phone.bishwasagro.local` as the address-shaped identifier, then
   pins the number on public.profiles so the panel, invoices and SMS can use it.

   The browser then signs in with the same password — so the session is created
   by @supabase/ssr exactly like an e-mail login, and no route hands out tokens.

   WHAT THIS ROUTE DELIBERATELY DOES NOT DO
     • no OTP — the owner asked for that; the password is the proof
     • no session — it never returns tokens, only "created"
     • no password reset by e-mail for these accounts (there is no inbox);
       support resets them, which is stated in the UI

   GUARDS
     • 01[3-9]XXXXXXXX only
     • password ≥ 8 characters
     • 5 attempts / 10 minutes per IP, plus an existence check per number so a
       repeat signup gets a clear "এই নম্বরে অ্যাকাউন্ট আছে" instead of a
       Supabase "already registered" string
   ========================================================================== */

const COUNTRY = "88";

const bodySchema = z.object({
  name: z.string().trim().min(2, "আপনার নাম লিখুন").max(80),
  phone: z.string().trim(),
  password: z.string().min(8, "অন্তত ৮ অক্ষরের পাসওয়ার্ড দিন").max(72),
});

export async function POST(req: Request) {
  try {
    const limited = await rateLimitShared(clientKey(req, "phone-signup"), 5, 600_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    if (!isSupabaseAdminConfigured) {
      return fail("সাইন আপ এই মুহূর্তে বন্ধ — সার্ভার কনফিগারেশন নেই।", 503);
    }

    const json = await req.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "তথ্যগুলো ঠিকভাবে দিন।", 422);
    }

    const name = parsed.data.name;
    const phone = phoneDigits(parsed.data.phone);
    if (!isBdMobile(phone)) {
      return fail("সঠিক মোবাইল নম্বর দিন (যেমন: 01712345678)।", 422);
    }

    const email = phoneToEmail(phone);
    const admin = supabaseAdmin();

    /* One clear answer for a number that already has an account. profiles.phone
       is the owner's directory of real numbers, so it is checked first; the
       synthetic address catches a row whose profile was never written. */
    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id")
      .eq("phone", phone)
      .maybeSingle();
    if (existingProfile) {
      return fail("এই মোবাইল নম্বরে অ্যাকাউন্ট আছে — লগইন করুন।", 409);
    }

    const { data: createdUser, error: createError } = await admin.auth.admin.createUser({
      email,
      password: parsed.data.password,
      /* confirmed on purpose: there is no inbox to confirm from */
      email_confirm: true,
      phone_confirm: true,
      user_metadata: {
        full_name: name,
        phone,
        signup_channel: "mobile",
      },
    });

    if (createError) {
      const message = createError.message.toLowerCase();
      if (message.includes("already") || message.includes("exists") || message.includes("registered")) {
        return fail("এই মোবাইল নম্বরে অ্যাকাউন্ট আছে — লগইন করুন।", 409);
      }
      console.error("[phone-signup] createUser failed:", createError.message);
      return fail("অ্যাকাউন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।", 502);
    }

    const userId = createdUser.user?.id;
    if (!userId) return fail("অ্যাকাউন্ট তৈরি হয়নি — আবার চেষ্টা করুন।", 502);

    /* handle_new_user() normally writes the profile; this upsert makes the
       mobile number and display name certain even if the trigger is older. */
    const { error: profileError } = await admin.from("profiles").upsert(
      {
        id: userId,
        full_name: name,
        phone,
        role: "customer",
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    if (profileError) {
      /* The auth user exists; a missing profile would lock them out of the
         panel later, so it is logged loudly but not treated as a signup
         failure — the trigger will usually have written it already. */
      console.error("[phone-signup] profile upsert failed:", profileError.message);
    }

    /* Referral link (or product share link) clicked earlier? The code waits
       in a cookie (see components/referral-catcher.tsx). This is the first
       moment there is a profile to attach it to — claim it here, while the
       secret key is present, so the referrer's count rises automatically.
       claimReferralCode never throws; a bad code never fails a signup. */
    try {
      const ref = (await cookies()).get(REF_COOKIE)?.value;
      if (ref) await claimReferralCode(admin, userId, ref);
    } catch (refProblem) {
      console.warn("[phone-signup] referral step skipped:", (refProblem as Error).message);
    }

    return created({
      phone,
      /* what the form needs to sign in next — never a token */
      email,
      countryCode: COUNTRY,
    });
  } catch (error) {
    return handleError(error);
  }
}

/** The route only ever answers POST. */
export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed" }, { status: 405 });
}
