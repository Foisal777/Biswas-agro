import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/* ==========================================================================
   claimReferralCode — attach a parked `?ref=` code to a fresh account
   --------------------------------------------------------------------------
   The code reaches here from three doors: /api/referral/claim (any login),
   /api/auth/phone-signup (the default signup path) and /auth/callback
   (OAuth / e-mail confirmation). All three call this one function so the
   rules stay identical:

     • a profile code (ABCD2345) and an influencer share token both work —
       `resolve_ref()` answers both in one round-trip;
     • self-referral, unknown codes and a second claim are refused, and so
       are claims more than 7 days after signup, after the first delivered
       order, or back to someone this account referred (enforced in SQL);
     • NEVER throws — a bad code must not break a signup or a login.
       It returns the inviter's user id, or null when nothing was claimed.

   The client may be the session-bound `db()` (authenticated) or the
   secret-key `supabaseAdmin()` (phone-signup, before a session exists);
   both RPCs are granted to both roles.
   ========================================================================== */

export function cleanRefCode(raw: string | null | undefined): string {
  return (raw ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
}

export async function claimReferralCode(
  client: SupabaseClient<Database>,
  userId: string,
  rawCode: string | null | undefined
): Promise<string | null> {
  const code = cleanRefCode(rawCode);
  if (code.length < 4) return null;

  try {
    /* One claim per account, ever — the `.is("referred_by", null)` guard
       below is the race-proof version; this read just saves a round-trip. */
    const { data: me } = await client
      .from("profiles")
      .select("referred_by")
      .eq("id", userId)
      .maybeSingle();
    if (me?.referred_by) return null;

    const { data: resolved } = await client.rpc("resolve_ref", {
      p_code: code,
      p_user: userId,
    });
    const info = (resolved ?? {}) as { referrer?: string | null };

    if (info.referrer) {
      /* The database refuses a claim outside the signup window, after a
         delivered order, or in an A↔B cycle (trg_guard_referral_claim, see
         audit/sql/30_commerce.sql). Count it only when the row changed. */
      const { data: linked, error } = await client
        .from("profiles")
        .update({ referred_by: info.referrer, referred_at: new Date().toISOString() })
        .eq("id", userId)
        .is("referred_by", null)
        .select("referred_by");
      if (error || !linked?.length) return null;
      return info.referrer;
    }

    /* resolve_ref already covers profile codes, but apply_referral is the
       canonical claim path — keep it as a fallback for any code shape the
       resolver does not know about. */
    const { data: claimed, error } = await client.rpc("apply_referral", {
      p_user: userId,
      p_code: code,
    });
    if (error) return null;
    return (claimed as { inviter?: string } | null)?.inviter ?? null;
  } catch {
    return null;
  }
}
