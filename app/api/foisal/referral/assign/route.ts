import { z } from "zod";
import { fail, handleError, ok, requireAdmin } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { cleanRefCode } from "@/lib/referral-claim";
import { supabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/foisal/referral/assign — admin manual referral assignment.
 *
 * The automatic path (link → cookie → claim) covers most signups, but a
 * customer may have come in by phone or word of mouth. An admin can set
 * `profiles.referred_by` by hand with the inviter's referral code (or an
 * influencer share token) — the same resolution the automatic claim uses.
 *
 * Rules: admin only; one referrer per account (a second assignment is a
 * 409, not a silent overwrite); self-referral and unknown codes are
 * refused; clearing removes the link. Every change is audit-logged.
 */
const schema = z.object({
  userId: z.string().uuid(),
  action: z.enum(["set", "clear"]),
  code: z.string().trim().min(4).max(24).optional(),
});

export async function POST(req: Request) {
  try {
    const actor = await requireAdmin();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail("তথ্যগুলো ঠিকভাবে দিন", 422);

    const admin = supabaseAdmin();
    const { userId, action, code } = parsed.data;

    const { data: target, error: targetError } = await admin
      .from("profiles")
      .select("id, referred_by")
      .eq("id", userId)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!target) return fail("কাস্টমার পাওয়া যায়নি", 404);

    if (action === "clear") {
      if (!target.referred_by) return fail("এই কাস্টমারের কোনো রেফারেল নেই", 409);
      const { error } = await admin
        .from("profiles")
        .update({ referred_by: null, referred_at: null, updated_at: new Date().toISOString() })
        .eq("id", userId);
      if (error) throw error;
      await recordAudit({
        actor,
        action: "update",
        entity: "profiles",
        entityId: userId,
        meta: { referral: "cleared", previous_referrer: target.referred_by },
      });
      return ok({ cleared: true });
    }

    const cleaned = cleanRefCode(code);
    if (cleaned.length < 4) return fail("রেফারেল কোড দিন", 422);
    if (target.referred_by) {
      return fail("এই কাস্টমার ইতিমধ্যে কারো রেফারেল — প্রথমে রেফারেলটি মুছে দিন", 409);
    }

    const { data: resolved, error: resolveError } = await admin.rpc("resolve_ref", {
      p_code: cleaned,
      p_user: userId,
    });
    if (resolveError) throw resolveError;
    const referrer = (resolved as { referrer?: string | null } | null)?.referrer ?? null;
    if (!referrer) return fail("রেফারেল কোডটি খুঁজে পাওয়া যায়নি", 404);

    const { error } = await admin
      .from("profiles")
      .update({
        referred_by: referrer,
        referred_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", userId)
      .is("referred_by", null);
    if (error) throw error;

    await recordAudit({
      actor,
      action: "update",
      entity: "profiles",
      entityId: userId,
      meta: { referral: "assigned", referrer, code: cleaned },
    });
    return ok({ assigned: true, referrer });
  } catch (error) {
    return handleError(error);
  }
}
