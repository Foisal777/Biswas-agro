import { z } from "zod";
import { db } from "@/lib/db";
import type { Json, TablesInsert } from "@/lib/database.types";
import { fail, handleError, limitGuard, ok, requireUser, created } from "@/lib/api";
import { normaliseAccessCode, generateAccessCode } from "@/lib/stream-auth";
import { getPremiumSettings, grantPremiumProfile } from "@/lib/premium";
import {
  ACCESS_CODE_MAX_DEVICES_LIMIT,
  ACCESS_CODE_MAX_USES_LIMIT,
  buildMetaWithExtraRedeemers,
  computeCodeRedeemedCount,
  parseDeviceLimit,
  parseExtraRedeemers,
  parseMaxUses,
  parseMetaObject,
} from "@/lib/access-codes";
import {
  ACCESS_DURATION_MAX,
  computeAccessExpiry,
  formatAccessDurationBn,
  formatAccessDurationEn,
  parseAccessDuration,
} from "@/lib/access-duration";

export const dynamic = "force-dynamic";

const redeemSchema = z.object({ code: z.string().trim().min(8).max(20) });

/** POST /api/premium/codes — redeem a card (supports single-use & multi-use codes) */
export async function POST(req: Request) {
  try {
    const guard = limitGuard(req, "code-redeem", 8, 60_000);
    if (guard) return guard;

    const user = await requireUser();
    const { code } = redeemSchema.parse(await req.json());
    const normalised = normaliseAccessCode(code);

    const client = db();
    const now = new Date();
    const nowIso = now.toISOString();

    /* Atomic claim loop: up to 5 attempts so concurrent redemptions on a
       multi-use code never exceed `meta.max_uses` or double-consume a slot. */
    let claimedRow: {
      id: string;
      plan_id: string | null;
      meta: Json | null;
      slot: "primary" | "extra";
      maxUses: number;
      usedCount: number;
    } | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: row, error } = await client
        .from("access_codes")
        .select("*")
        .eq("code", normalised)
        .maybeSingle();

      if (error) throw error;
      if (!row) return fail("কোডটি সঠিক নয়", 404);
      if (row.status === "revoked") return fail("এই কোডটি বাতিল করা হয়েছে", 409);
      if (row.status === "expired") return fail("কোডটির মেয়াদ শেষ", 410);
      if (row.expires_at && new Date(row.expires_at) < now) {
        await client.from("access_codes").update({ status: "expired" }).eq("id", row.id);
        return fail("কোডটির মেয়াদ শেষ", 410);
      }

      const extra = parseExtraRedeemers(row.meta);
      if (row.user_id === user.id || extra.some((e) => e.user_id === user.id)) {
        return fail("আপনি এই কোডটি আগেই ব্যবহার করেছেন", 409);
      }

      const maxUses = parseMaxUses(row.meta);
      const currentCount = computeCodeRedeemedCount(row);

      if (row.status === "used" || currentCount >= maxUses) {
        return fail(
          maxUses > 1
            ? `এই কোডটি ইতিমধ্যে সর্বোচ্চ ${maxUses} বার ব্যবহার করা হয়েছে`
            : "এই কোডটি আগেই ব্যবহার করা হয়েছে",
          409
        );
      }

      const nextCount = currentCount + 1;
      const nextStatus: "unused" | "used" = nextCount >= maxUses ? "used" : "unused";

      if (!row.user_id) {
        const { data: claimed, error: claimError } = await client
          .from("access_codes")
          .update({
            status: nextStatus,
            user_id: user.id,
            used_at: nowIso,
          })
          .eq("id", row.id)
          .eq("status", "unused")
          .is("user_id", null)
          .select("id")
          .maybeSingle();
        if (claimError) throw claimError;
        if (claimed) {
          claimedRow = {
            id: row.id,
            plan_id: row.plan_id,
            meta: row.meta,
            slot: "primary",
            maxUses,
            usedCount: nextCount,
          };
          break;
        }
        continue;
      }

      const rawMeta = parseMetaObject(row.meta);
      const prevRev =
        typeof rawMeta._rev === "number" && Number.isFinite(rawMeta._rev)
          ? Math.floor(rawMeta._rev)
          : null;

      const placeholderExtra = [
        ...extra,
        {
          user_id: user.id,
          subscription_id: null,
          redeemed_at: nowIso,
          source: "redeemed" as const,
        },
      ];
      const nextMeta = buildMetaWithExtraRedeemers(row.meta, placeholderExtra);

      const baseClaim = client
        .from("access_codes")
        .update({
          status: nextStatus,
          meta: nextMeta as Json,
        })
        .eq("id", row.id)
        .eq("status", "unused");
      const guardedClaim =
        prevRev === null
          ? baseClaim.is("meta->>_rev", null)
          : baseClaim.eq("meta->>_rev", String(prevRev));
      const { data: claimed, error: claimError } = await guardedClaim
        .select("id")
        .maybeSingle();
      if (claimError) throw claimError;
      if (claimed) {
        claimedRow = {
          id: row.id,
          plan_id: row.plan_id,
          meta: nextMeta as Json,
          slot: "extra",
          maxUses,
          usedCount: nextCount,
        };
        break;
      }
    }

    if (!claimedRow) {
      return fail("এই কোডটি আর ব্যবহারযোগ্য নয় — অনুগ্রহ করে আবার চেষ্টা করুন", 409);
    }

    const settings = await getPremiumSettings();
    const plan = claimedRow.plan_id
      ? (await client.from("plans").select("*").eq("id", claimedRow.plan_id).maybeSingle()).data
      : null;

    const duration = parseAccessDuration(claimedRow.meta);
    const fallbackDays = plan?.duration_days ?? 30;
    const expires = computeAccessExpiry(now, duration, fallbackDays);
    const days = Math.max(0, Math.round((expires.getTime() - now.getTime()) / 86_400_000));
    const durationLabelBn = duration ? formatAccessDurationBn(duration) : `${fallbackDays} দিন`;
    const durationLabelEn = duration ? formatAccessDurationEn(duration) : `${fallbackDays} days`;
    const planLabel = duration
      ? `${plan?.name_bn ?? "অ্যাক্সেস কোড"} (${durationLabelBn})`
      : (plan?.name_bn ?? "অ্যাক্সেস কোড প্ল্যান");
    const deviceLimit =
      parseDeviceLimit(claimedRow.meta) ?? plan?.max_devices ?? settings.default_device_limit;

    const { data: sub, error: subError } = await client
      .from("user_subscriptions")
      .insert({
        sub_no: `PC-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
        user_id: user.id,
        plan_id: plan?.id ?? null,
        plan_name_bn: planLabel,
        tier: plan?.tier ?? "full",
        status: "active",
        amount: 0,
        payment_method: "code",
        platform: "web",
        payment_ref: normalised,
        started_at: nowIso,
        expires_at: expires.toISOString(),
        device_limit: deviceLimit,
        auto_renew: false,
      })
      .select()
      .single();

    if (subError) {
      /* Roll back only this user's claimed slot so other redeemers stay intact. */
      if (claimedRow.slot === "primary") {
        await client
          .from("access_codes")
          .update({ status: "unused", user_id: null, used_at: null })
          .eq("id", claimedRow.id)
          .eq("user_id", user.id);
      } else {
        const { data: fresh } = await client
          .from("access_codes")
          .select("meta, user_id")
          .eq("id", claimedRow.id)
          .maybeSingle();
        if (fresh) {
          const reverted = parseExtraRedeemers(fresh.meta).filter((e) => e.user_id !== user.id);
          await client
            .from("access_codes")
            .update({
              status: "unused",
              meta: buildMetaWithExtraRedeemers(fresh.meta, reverted) as Json,
            })
            .eq("id", claimedRow.id);
        }
      }
      throw subError;
    }

    if (claimedRow.slot === "primary") {
      await client
        .from("access_codes")
        .update({ subscription_id: sub.id })
        .eq("id", claimedRow.id);
    } else {
      /* Compare-and-swap on meta._rev, like the claim above: a plain update
         here could overwrite an admin adding a user to the same code at the
         same moment. Retry a few times on a lost race. */
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data: fresh } = await client
          .from("access_codes")
          .select("meta")
          .eq("id", claimedRow.id)
          .maybeSingle();
        if (!fresh) break;
        const freshMeta = parseMetaObject(fresh.meta);
        const freshRev =
          typeof freshMeta._rev === "number" && Number.isFinite(freshMeta._rev)
            ? Math.floor(freshMeta._rev)
            : null;
        const linked = parseExtraRedeemers(fresh.meta).map((e) =>
          e.user_id === user.id ? { ...e, subscription_id: sub.id } : e
        );
        const base = client
          .from("access_codes")
          .update({ meta: buildMetaWithExtraRedeemers(fresh.meta, linked) as Json })
          .eq("id", claimedRow.id);
        const { data: swapped } = await (freshRev === null
          ? base.is("meta->>_rev", null)
          : base.eq("meta->>_rev", String(freshRev))
        ).select("id");
        if (swapped?.length) break;
      }
    }

    await grantPremiumProfile(user.id, expires);

    return created({
      subscription: sub,
      expiresAt: expires.toISOString(),
      days,
      duration,
      durationLabelBn,
      durationLabelEn,
      usedCount: claimedRow.usedCount,
      maxUses: claimedRow.maxUses,
      remainingUses: Math.max(0, claimedRow.maxUses - claimedRow.usedCount),
      deviceLimit,
    });
  } catch (error) {
    return handleError(error);
  }
}

const accessDurationSchema = z
  .object({
    value: z.number().int().min(1),
    unit: z.enum(["minute", "hour", "day", "month"]),
  })
  .refine((d) => d.value <= ACCESS_DURATION_MAX[d.unit], {
    message: "নির্বাচিত এককের জন্য অনুমোদিত সীমার চেয়ে বেশি সময় দেওয়া হয়েছে",
  });

const generateSchema = z.object({
  count: z.number().int().min(1).max(200).default(10),
  planId: z.string().uuid().optional(),
  /** days until the unused card itself expires */
  validDays: z.number().int().min(1).max(730).default(180),
  /** optional custom access limit granted when the code is redeemed */
  accessDuration: accessDurationSchema.optional(),
  /** how many distinct user accounts may activate each code (default: plan max_devices or 1) */
  maxUses: z.number().int().min(1).max(ACCESS_CODE_MAX_USES_LIMIT).optional(),
  /** how many mobiles/devices each redeemed subscription allows (default: plan max_devices or settings) */
  deviceLimit: z.number().int().min(1).max(ACCESS_CODE_MAX_DEVICES_LIMIT).optional(),
});

/** PUT /api/premium/codes — generate batch (admin only) */
export async function PUT(req: Request) {
  try {
    const user = await requireUser();
    if (user.role !== "admin") return fail("শুধু অ্যাডমিন পারবেন", 403);

    const { count, planId, validDays, accessDuration, maxUses, deviceLimit } = generateSchema.parse(
      await req.json()
    );

    const client = db();
    const plan = planId
      ? (await client.from("plans").select("id, max_devices").eq("id", planId).maybeSingle()).data
      : null;
    const settings = await getPremiumSettings();

    const effectiveMaxUses = maxUses ?? (plan?.max_devices ? Math.max(1, plan.max_devices) : 1);
    const effectiveDeviceLimit = deviceLimit ?? plan?.max_devices ?? settings.default_device_limit;

    const expires = new Date(Date.now() + validDays * 86_400_000).toISOString();
    const metaPayload: Record<string, unknown> = {
      max_uses: effectiveMaxUses,
      device_limit: effectiveDeviceLimit,
    };
    if (accessDuration) metaPayload.access_duration = accessDuration;

    const rows = Array.from({ length: count }, () => ({
      code: generateAccessCode(),
      plan_id: planId ?? null,
      status: "unused",
      expires_at: expires,
      note: `BATCH-${new Date().toISOString().slice(0, 10)}`,
      meta: metaPayload as Json,
    }));

    const { data, error } = await client
      .from("access_codes")
      .insert(rows as TablesInsert<"access_codes">[])
      .select("id, code, status, plan_id, user_id, subscription_id, note, expires_at, used_at, issued_at, meta");
    if (error) throw error;

    await client.from("audit_log").insert({
      actor_id: user.id,
      actor_email: user.email,
      action: "premium_codes.generate",
      entity: "premium_access_codes",
      meta: {
        count,
        planId: planId ?? null,
        validDays,
        accessDuration: accessDuration ?? null,
        maxUses: effectiveMaxUses,
        deviceLimit: effectiveDeviceLimit,
      },
    });

    const inserted = data ?? [];
    return created({
      codes: inserted.map((r) => r.code),
      rows: inserted.map((r) => ({
        ...r,
        meta: parseMetaObject(r.meta),
        redeemers: [],
        max_uses: effectiveMaxUses,
        used_count: 0,
        remaining_uses: effectiveMaxUses,
        device_limit: effectiveDeviceLimit,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function GET() {
  try {
    const user = await requireUser();
    if (user.role !== "admin") return fail("শুধু অ্যাডমিন পারবেন", 403);

    const { data, error } = await db()
      .from("access_codes")
      .select("code, status, plan_id, note, expires_at, used_at, issued_at, meta")
      .order("issued_at", { ascending: false })
      .limit(500);

    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    return handleError(error);
  }
}
