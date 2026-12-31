import { z } from "zod";
import { clientKey, fail, handleError, ok, rateLimit, requireUser, tooMany } from "@/lib/api";
import { db, isDbConfigured } from "@/lib/db";
import { isSupabaseAdminConfigured, isSupabasePublicConfigured } from "@/lib/env";
import { isBdMobile, phoneDigits } from "@/lib/phone-account";
import {
  buildIdentitySummary,
  extractGoogleIdentity,
  isRealEmail,
} from "@/lib/account-identities";
import { createServerSupabaseClient, supabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   /api/account/identities — read & link Google / email / phone on own account
   --------------------------------------------------------------------------
   Strictly scoped to the authenticated caller (cookie-verified via
   supabase.auth.getUser()). Never accepts a target userId from the client.
   ========================================================================== */

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_phone"),
    phone: z.string().trim().min(10, "সঠিক মোবাইল নম্বর লিখুন").max(20),
  }),
  z.object({
    action: z.literal("remove_phone"),
  }),
  z.object({
    action: z.literal("sync_google_profile"),
  }),
]);

async function loadOwnIdentitySummary(userId: string) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user: authUser },
    error,
  } = await supabase.auth.getUser();
  if (error || !authUser || authUser.id !== userId) return null;

  const { data: profile } = isDbConfigured()
    ? await db()
        .from("profiles")
        .select("phone, email, avatar_url")
        .eq("id", userId)
        .maybeSingle()
    : { data: null };

  /* Determine whether auth.users actually holds a password hash for THIS
     signed-in user only (reuses login_help RPC, which is service_role-only). */
  let hasPassword = Boolean(authUser.identities?.some((i) => i.provider === "email"));
  if (authUser.email && isDbConfigured()) {
    const { data: help } = await db()
      .rpc("login_help", { p_email: authUser.email })
      .then((r) => r, () => ({ data: null }));
    const row = help as { exists?: boolean; has_password?: boolean } | null;
    if (row?.exists === true) {
      hasPassword = row.has_password === true;
    }
  }
  /* /auth/callback replaced a pre-registered password with a random one
     (audit F1). Nobody knows it, so offer "set password" instead of
     "change password"; api/auth/reset-password allows that for this case. */
  if ((authUser.app_metadata as { password_unset?: unknown } | undefined)?.password_unset === true) {
    hasPassword = false;
  }

  return {
    authUser,
    profile,
    summary: buildIdentitySummary({
      authUser,
      profilePhone: profile?.phone ?? null,
      profileEmail: profile?.email ?? null,
      hasPassword,
    }),
  };
}

export async function GET() {
  try {
    const session = await requireUser();
    if (!isSupabasePublicConfigured) return fail("Supabase কনফিগার করা নেই", 503);
    const loaded = await loadOwnIdentitySummary(session.id);
    if (!loaded) return fail("সেশন পাওয়া যায়নি — আবার লগইন করুন", 401);
    return ok(loaded.summary);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const limited = rateLimit(clientKey(req, "account-identities"), 20, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const session = await requireUser();
    if (!isSupabasePublicConfigured) return fail("Supabase কনফিগার করা নেই", 503);
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user || user.id !== session.id) return fail("আগে লগইন করুন", 401);

    const body = patchSchema.parse(await req.json());
    const client = db();

    if (body.action === "set_phone") {
      const digits = phoneDigits(body.phone);
      if (!isBdMobile(digits)) {
        return fail("সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 01712345678)", 422);
      }

      /* Reject if another profile already holds this mobile number. */
      const { data: conflict } = await client
        .from("profiles")
        .select("id")
        .eq("phone", digits)
        .neq("id", user.id)
        .maybeSingle();
      if (conflict) {
        return fail("এই মোবাইল নম্বরটি অন্য একটি অ্যাকাউন্টে যুক্ত আছে", 409);
      }

      const { error: updErr } = await client
        .from("profiles")
        .update({ phone: digits, updated_at: new Date().toISOString() })
        .eq("id", user.id);
      if (updErr) throw updErr;

      if (isSupabaseAdminConfigured) {
        await supabaseAdmin()
          .auth.admin.updateUserById(user.id, {
            user_metadata: { ...(user.user_metadata ?? {}), phone: digits },
          })
          .catch(() => undefined);
      }

      await client
        .from("audit_log")
        .insert({
          actor_id: user.id,
          action: "account.phone_linked",
          entity: "profiles",
          entity_id: user.id,
          meta: { last4: digits.slice(-4) },
        })
        .then(
          () => undefined,
          () => undefined
        );

      const loaded = await loadOwnIdentitySummary(user.id);
      return ok(loaded?.summary ?? null);
    }

    if (body.action === "remove_phone") {
      const loadedBefore = await loadOwnIdentitySummary(user.id);
      if (!loadedBefore) return fail("সেশন পাওয়া যায়নি", 401);
      if (!loadedBefore.summary.canRemovePhone) {
        return fail(
          "মোবাইল নম্বর সরানোর আগে Google বা একটি ইমেইল যুক্ত করুন — নাহলে লগইনের তথ্য অস্পষ্ট হয়ে যাবে।",
          409
        );
      }

      const { error: updErr } = await client
        .from("profiles")
        .update({ phone: null, updated_at: new Date().toISOString() })
        .eq("id", user.id);
      if (updErr) throw updErr;

      if (isSupabaseAdminConfigured) {
        const nextMeta = { ...(user.user_metadata ?? {}) };
        delete (nextMeta as Record<string, unknown>).phone;
        await supabaseAdmin()
          .auth.admin.updateUserById(user.id, { user_metadata: nextMeta })
          .catch(() => undefined);
      }

      await client
        .from("audit_log")
        .insert({
          actor_id: user.id,
          action: "account.phone_removed",
          entity: "profiles",
          entity_id: user.id,
        })
        .then(
          () => undefined,
          () => undefined
        );

      const loadedAfter = await loadOwnIdentitySummary(user.id);
      return ok(loadedAfter?.summary ?? null);
    }

    /* sync_google_profile: pull linked Google email & avatar onto profiles */
    const google = extractGoogleIdentity(user);
    if (google.linked) {
      const { data: profile } = await client
        .from("profiles")
        .select("email, avatar_url")
        .eq("id", user.id)
        .maybeSingle();

      const profilePatch: { email?: string; avatar_url?: string; updated_at?: string } = {};
      if (google.email && (!profile?.email || !isRealEmail(profile.email))) {
        profilePatch.email = google.email;
      }
      if (google.avatarUrl && !profile?.avatar_url) {
        profilePatch.avatar_url = google.avatarUrl;
      }
      if (Object.keys(profilePatch).length > 0) {
        profilePatch.updated_at = new Date().toISOString();
        await client.from("profiles").update(profilePatch).eq("id", user.id);
      }
    }

    const loaded = await loadOwnIdentitySummary(user.id);
    return ok(loaded?.summary ?? null);
  } catch (error) {
    return handleError(error);
  }
}
