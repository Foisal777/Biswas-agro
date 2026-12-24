import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { currentUser, fail, handleError, ok } from "@/lib/api";
import { claimReferralCode } from "@/lib/referral-claim";
import { REF_COOKIE } from "@/lib/referral-cookie";

export const dynamic = "force-dynamic";

/**
 * POST /api/referral/claim
 *
 * Claims the `?ref=` code parked in a cookie by ReferralCatcher. This is the
 * safety net for every door that does not pass through /auth/callback —
 * mobile (default) signup and plain password login land here right after
 * sign-in, so a link clicked days earlier still counts automatically.
 *
 * Idempotent and forgiving: no cookie, a bad code or an already-claimed
 * account all answer 200 with `claimed: false`. A failed claim never
 * blocks login. Once claimed, the cookie is cleared so it cannot be
 * replayed by the next login.
 */
export async function POST() {
  try {
    const user = await currentUser();
    if (!user?.id) return fail("লগইন করুন", 401);

    const raw = (await cookies()).get(REF_COOKIE)?.value;
    if (!raw) return ok({ claimed: false });

    const inviter = await claimReferralCode(db(), user.id, raw);

    const res = ok({ claimed: Boolean(inviter), inviter: inviter ?? undefined });
    if (inviter) res.cookies.set(REF_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (error) {
    return handleError(error);
  }
}
