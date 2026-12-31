import { z } from "zod";
import { db, isDbConfigured } from "@/lib/db";
import type { Json } from "@/lib/database.types";
import { canDeleteRecords, clientIp, created, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { toBn } from "@/lib/format";
import { getPremiumSettings, grantPremiumProfile } from "@/lib/premium";
import {
  ACCESS_CODE_MAX_DEVICES_LIMIT,
  ACCESS_CODE_MAX_USES_LIMIT,
  buildMetaWithExtraRedeemers,
  buildMetaWithLimits,
  codeStatusForCount,
  computeCodeRedeemedCount,
  hydrateAccessCodes,
  parseDeviceLimit,
  parseExtraRedeemers,
  parseMaxUses,
  parseMetaObject,
  syncProfilePremium,
  type RawAccessCode,
} from "@/lib/access-codes";
import {
  computeAccessExpiry,
  formatAccessDurationBn,
  parseAccessDuration,
} from "@/lib/access-duration";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   /api/foisal/codes — manage access codes, redeemers & limits (premium.manage)
   --------------------------------------------------------------------------
   GET    list hydrated codes + redeemers, OR ?searchUsers=<q> user lookup
   POST   assign / add a user to an access code & grant its subscription
   PATCH  update_limits | remove_user | set_status
   DELETE delete an access code (cancels linked subscriptions by default)
   ========================================================================== */

const addRedeemerSchema = z.object({
  codeId: z.string().uuid(),
  userId: z.string().uuid(),
});

const patchSchema = z.union([
  z.object({
    action: z.literal("remove_user"),
    codeId: z.string().uuid(),
    userId: z.string().uuid(),
    revokeSubscription: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("set_status"),
    codeId: z.string().uuid(),
    status: z.enum(["unused", "revoked"]),
  }),
  z.object({
    action: z.literal("update_limits"),
    codeId: z.string().uuid(),
    maxUses: z.number().int().min(1).max(ACCESS_CODE_MAX_USES_LIMIT),
    deviceLimit: z.number().int().min(1).max(ACCESS_CODE_MAX_DEVICES_LIMIT).nullable(),
    syncActiveDevices: z.boolean().default(true),
  }),
]);

export async function GET(req: Request) {
  try {
    await requirePermission("premium.manage");
    if (!isDbConfigured()) return ok([]);

    const searchUsers = new URL(req.url).searchParams.get("searchUsers");
    if (searchUsers !== null) {
      const q = searchUsers.trim();
      if (q.length < 2) return ok([]);
      const safe = q.replace(/[(),%*]/g, " ").trim();
      if (!safe) return ok([]);

      const { data, error } = await db()
        .from("profiles")
        .select("id, full_name, email, phone, role")
        .or(`full_name.ilike.%${safe}%,email.ilike.%${safe}%,phone.ilike.%${safe}%`)
        .order("created_at", { ascending: false })
        .limit(15);

      if (error) throw error;
      return ok(data ?? []);
    }

    const { data, error } = await db()
      .from("access_codes")
      .select("*")
      .order("issued_at", { ascending: false })
      .limit(300);

    if (error) throw error;
    const hydrated = await hydrateAccessCodes((data ?? []) as RawAccessCode[]);
    return ok(hydrated);
  } catch (error) {
    return handleError(error);
  }
}

/** Rewrite the extra-redeemer list with a `_rev`-guarded update, retrying when
 *  another writer got there first. `resetStatus` recomputes the status from
 *  the new count (used when a slot is released). */
async function updateExtraRedeemers(
  client: ReturnType<typeof db>,
  codeId: string,
  change: (list: ReturnType<typeof parseExtraRedeemers>) => ReturnType<typeof parseExtraRedeemers>,
  resetStatus = false
): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: fresh, error } = await client
      .from("access_codes")
      .select("*")
      .eq("id", codeId)
      .maybeSingle();
    if (error) throw error;
    if (!fresh) return;
    const rawMeta = parseMetaObject(fresh.meta);
    const prevRev =
      typeof rawMeta._rev === "number" && Number.isFinite(rawMeta._rev) ? Math.floor(rawMeta._rev) : null;
    const nextList = change(parseExtraRedeemers(fresh.meta));
    const nextMeta = buildMetaWithExtraRedeemers(fresh.meta, nextList);
    const patch: { meta: Json; status?: "unused" | "used" | "revoked" | "expired" } = { meta: nextMeta as Json };
    if (resetStatus) {
      const count = computeCodeRedeemedCount({ user_id: fresh.user_id, meta: nextMeta });
      patch.status = codeStatusForCount(fresh.status, count, parseMaxUses(nextMeta));
    }
    const base = client.from("access_codes").update(patch).eq("id", codeId);
    const guarded = prevRev === null ? base.is("meta->>_rev", null) : base.eq("meta->>_rev", String(prevRev));
    const { data: done, error: updErr } = await guarded.select("id").maybeSingle();
    if (updErr) throw updErr;
    if (done) return;
  }
  throw new Error("access code meta update lost the race 5 times");
}

/** POST /api/foisal/codes — grant / add a user to an access code */
export async function POST(req: Request) {
  try {
    const actor = await requirePermission("premium.manage");
    const { codeId, userId } = addRedeemerSchema.parse(await req.json());
    const client = db();

    const [{ data: row, error: codeErr }, { data: targetUser, error: userErr }] = await Promise.all([
      client.from("access_codes").select("*").eq("id", codeId).maybeSingle(),
      client.from("profiles").select("id, full_name, email, phone").eq("id", userId).maybeSingle(),
    ]);

    if (codeErr) throw codeErr;
    if (userErr) throw userErr;
    if (!row) return fail("অ্যাক্সেস কোডটি পাওয়া যায়নি", 404);
    if (!targetUser) return fail("ইউজার অ্যাকাউন্ট পাওয়া যায়নি", 404);

    /* Audit F12: the add used to read meta, append in JS and write it back
       blind, so two concurrent adds lost one redeemer; it also ignored the
       code's use limit and expiry, and silently revived a revoked code.
       Now the slot is CLAIMED first with a conditional update (same pattern
       as the storefront redeem in app/api/premium/codes) and only then is the
       subscription created. A lost race re-reads and retries. */
    let current = row;
    let slot: "primary" | "extra" | null = null;
    let claimedMeta: unknown = current.meta;
    const now = new Date();
    const nowIso = now.toISOString();

    for (let attempt = 0; attempt < 5 && !slot; attempt++) {
      if (attempt > 0) {
        const { data: fresh, error: freshErr } = await client
          .from("access_codes")
          .select("*")
          .eq("id", codeId)
          .maybeSingle();
        if (freshErr) throw freshErr;
        if (!fresh) return fail("অ্যাক্সেস কোডটি পাওয়া যায়নি", 404);
        current = fresh;
      }

      if (current.status === "revoked") {
        return fail("এই কোডটি বাতিল করা আছে — আগে কোডটি চালু করুন, তারপর ইউজার যোগ করুন", 409);
      }
      if (current.status === "expired" || (current.expires_at && new Date(current.expires_at) < now)) {
        return fail("কোডটির মেয়াদ শেষ — নতুন কোড দিন", 410);
      }

      const extra = parseExtraRedeemers(current.meta);
      if (current.user_id === userId || extra.some((item) => item.user_id === userId)) {
        return fail("এই ইউজার আগেই এই কোডে যুক্ত আছেন", 409);
      }

      const limit = parseMaxUses(current.meta);
      const count = computeCodeRedeemedCount(current);
      if (count >= limit) {
        return fail(
          `এই কোডের সর্বোচ্চ ${toBn(limit)} জন ইতিমধ্যে যুক্ত — আগে ব্যবহারের সীমা বাড়ান`,
          409
        );
      }
      const nextStatus = codeStatusForCount(current.status, count + 1, limit);

      if (!current.user_id) {
        const { data: claimed, error: claimErr } = await client
          .from("access_codes")
          .update({ status: nextStatus, user_id: userId, used_at: nowIso })
          .eq("id", codeId)
          .eq("status", current.status)
          .is("user_id", null)
          .select("id")
          .maybeSingle();
        if (claimErr) throw claimErr;
        if (claimed) slot = "primary";
        continue;
      }

      const rawMeta = parseMetaObject(current.meta);
      const prevRev =
        typeof rawMeta._rev === "number" && Number.isFinite(rawMeta._rev) ? Math.floor(rawMeta._rev) : null;
      const nextMeta = buildMetaWithExtraRedeemers(current.meta, [
        ...extra,
        { user_id: userId, subscription_id: null, redeemed_at: nowIso, source: "admin" as const },
      ]);
      const base = client
        .from("access_codes")
        .update({ status: nextStatus, meta: nextMeta as Json })
        .eq("id", codeId)
        .eq("status", current.status);
      const guarded = prevRev === null ? base.is("meta->>_rev", null) : base.eq("meta->>_rev", String(prevRev));
      const { data: claimed, error: claimErr } = await guarded.select("id").maybeSingle();
      if (claimErr) throw claimErr;
      if (claimed) {
        slot = "extra";
        claimedMeta = nextMeta;
      }
    }

    if (!slot) return fail("কোডটি এই মুহূর্তে অন্য কেউ বদলাচ্ছে — আবার চেষ্টা করুন", 409);

    /** Undo just this user's slot (other redeemers stay intact). */
    const releaseSlot = async () => {
      if (slot === "primary") {
        await client
          .from("access_codes")
          .update({ status: "unused", user_id: null, used_at: null })
          .eq("id", codeId)
          .eq("user_id", userId);
        return;
      }
      await updateExtraRedeemers(client, codeId, (list) => list.filter((e) => e.user_id !== userId), true);
    };

    const settings = await getPremiumSettings();
    const plan = current.plan_id
      ? (await client.from("plans").select("*").eq("id", current.plan_id).maybeSingle()).data
      : null;

    const duration = parseAccessDuration(claimedMeta);
    const deviceLimit = parseDeviceLimit(claimedMeta) ?? plan?.max_devices ?? settings.default_device_limit;
    const fallbackDays = plan?.duration_days ?? 30;
    const expires = computeAccessExpiry(now, duration, fallbackDays);
    const planLabel = duration
      ? `${plan?.name_bn ?? "অ্যাক্সেস কোড"} (${formatAccessDurationBn(duration)})`
      : (plan?.name_bn ?? "অ্যাক্সেস কোড প্ল্যান");

    const { data: sub, error: subErr } = await client
      .from("user_subscriptions")
      .insert({
        sub_no: `PC-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
        user_id: userId,
        plan_id: plan?.id ?? null,
        plan_name_bn: planLabel,
        tier: plan?.tier ?? "full",
        status: "active",
        amount: 0,
        payment_method: "code",
        platform: "web",
        payment_ref: current.code,
        started_at: nowIso,
        expires_at: expires.toISOString(),
        device_limit: deviceLimit,
        auto_renew: false,
      })
      .select("id")
      .single();

    if (subErr) {
      await releaseSlot().catch(() => undefined);
      throw subErr;
    }

    await grantPremiumProfile(userId, expires);

    /* Link the subscription to the claimed slot. */
    if (slot === "primary") {
      const { error: linkErr } = await client
        .from("access_codes")
        .update({ subscription_id: sub.id })
        .eq("id", codeId)
        .eq("user_id", userId);
      if (linkErr) throw linkErr;
    } else {
      await updateExtraRedeemers(client, codeId, (list) =>
        list.map((e) => (e.user_id === userId ? { ...e, subscription_id: sub.id } : e))
      );
    }

    const { data: finalRow, error: finalErr } = await client
      .from("access_codes")
      .select("*")
      .eq("id", codeId)
      .single();
    if (finalErr) throw finalErr;
    const updatedRaw = finalRow as RawAccessCode;

    await recordAudit({
      actor,
      action: "update",
      entity: "access_codes",
      entityId: codeId,
      diff: {
        event: "add_user",
        code: current.code,
        user_id: userId,
        subscription_id: sub.id,
        access_duration: duration ?? null,
        device_limit: deviceLimit,
        expires_at: expires.toISOString(),
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    const [hydrated] = await hydrateAccessCodes([updatedRaw]);
    return created({ row: hydrated });
  } catch (error) {
    return handleError(error);
  }
}

/** PATCH /api/foisal/codes — update limits, remove a redeemer, or toggle status */
export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("premium.manage");
    const body = patchSchema.parse(await req.json());
    const client = db();

    const { data: row, error } = await client
      .from("access_codes")
      .select("*")
      .eq("id", body.codeId)
      .maybeSingle();

    if (error) throw error;
    if (!row) return fail("অ্যাক্সেস কোডটি পাওয়া যায়নি", 404);

    if (body.action === "update_limits") {
      const nextMeta = buildMetaWithLimits(row.meta, {
        max_uses: body.maxUses,
        device_limit: body.deviceLimit,
      });
      const currentCount = computeCodeRedeemedCount(row);
      const nextStatus = codeStatusForCount(row.status, currentCount, body.maxUses);

      const { data: updated, error: updErr } = await client
        .from("access_codes")
        .update({ meta: nextMeta as Json, status: nextStatus })
        .eq("id", body.codeId)
        .select("*")
        .single();
      if (updErr) throw updErr;

      let syncedSubscriptions = 0;
      if (body.syncActiveDevices && body.deviceLimit !== null) {
        const subIds = [
          row.subscription_id,
          ...parseExtraRedeemers(row.meta).map((e) => e.subscription_id),
        ].filter((s): s is string => Boolean(s));
        if (subIds.length > 0) {
          const { data: synced } = await client
            .from("user_subscriptions")
            .update({ device_limit: body.deviceLimit })
            .in("id", [...new Set(subIds)])
            .in("status", ["active", "grace"])
            .select("id");
          syncedSubscriptions = (synced ?? []).length;
        }
      }

      await recordAudit({
        actor,
        action: "update",
        entity: "access_codes",
        entityId: body.codeId,
        diff: {
          event: "update_limits",
          code: row.code,
          max_uses: body.maxUses,
          device_limit: body.deviceLimit,
          status_from: row.status,
          status_to: nextStatus,
          synced_subscriptions: syncedSubscriptions,
        },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      const [hydrated] = await hydrateAccessCodes([updated as RawAccessCode]);
      return ok({ row: hydrated, syncedSubscriptions });
    }

    if (body.action === "set_status") {
      const maxUses = parseMaxUses(row.meta);
      const currentCount = computeCodeRedeemedCount(row);
      const nextStatus =
        body.status === "revoked"
          ? "revoked"
          : codeStatusForCount("unused", currentCount, maxUses);

      const { data: updated, error: updErr } = await client
        .from("access_codes")
        .update({ status: nextStatus })
        .eq("id", body.codeId)
        .select("*")
        .single();
      if (updErr) throw updErr;

      await recordAudit({
        actor,
        action: "update",
        entity: "access_codes",
        entityId: body.codeId,
        diff: { event: "status", code: row.code, from: row.status, to: nextStatus },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      const [hydrated] = await hydrateAccessCodes([updated as RawAccessCode]);
      return ok({ row: hydrated });
    }

    const extra = parseExtraRedeemers(row.meta);
    const maxUses = parseMaxUses(row.meta);
    let targetSubId: string | null = null;
    let updatedRaw: RawAccessCode;

    if (row.user_id === body.userId) {
      targetSubId = row.subscription_id ?? null;
      const [promoted, ...remaining] = extra;
      const nextMeta = buildMetaWithExtraRedeemers(row.meta, remaining);
      const remainingCount = (promoted ? 1 : 0) + remaining.length;
      const nextStatus = codeStatusForCount(row.status, remainingCount, maxUses);

      const patch = promoted
        ? {
            user_id: promoted.user_id,
            subscription_id: promoted.subscription_id,
            used_at: promoted.redeemed_at,
            status: nextStatus,
            meta: nextMeta as Json,
          }
        : {
            user_id: null,
            subscription_id: null,
            used_at: null,
            status: row.status === "revoked" ? ("revoked" as const) : ("unused" as const),
            meta: nextMeta as Json,
          };

      const { data: updated, error: updErr } = await client
        .from("access_codes")
        .update(patch)
        .eq("id", body.codeId)
        .select("*")
        .single();
      if (updErr) throw updErr;
      updatedRaw = updated as RawAccessCode;
    } else {
      const found = extra.find((item) => item.user_id === body.userId);
      if (!found) return fail("এই ইউজার এই কোডে যুক্ত নন", 404);
      targetSubId = found.subscription_id;
      const remaining = extra.filter((item) => item.user_id !== body.userId);
      const nextMeta = buildMetaWithExtraRedeemers(row.meta, remaining);
      const remainingCount = (row.user_id ? 1 : 0) + remaining.length;
      const nextStatus = codeStatusForCount(row.status, remainingCount, maxUses);

      const { data: updated, error: updErr } = await client
        .from("access_codes")
        .update({ meta: nextMeta as Json, status: nextStatus })
        .eq("id", body.codeId)
        .select("*")
        .single();
      if (updErr) throw updErr;
      updatedRaw = updated as RawAccessCode;
    }

    if (body.revokeSubscription && targetSubId) {
      await client
        .from("user_subscriptions")
        .update({ status: "cancelled" })
        .eq("id", targetSubId);
      await syncProfilePremium(body.userId);
    }

    await recordAudit({
      actor,
      action: "update",
      entity: "access_codes",
      entityId: body.codeId,
      diff: {
        event: "remove_user",
        code: row.code,
        user_id: body.userId,
        revoked_subscription: body.revokeSubscription ? targetSubId : null,
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    const [hydrated] = await hydrateAccessCodes([updatedRaw]);
    return ok({ row: hydrated });
  } catch (error) {
    return handleError(error);
  }
}

/** DELETE /api/foisal/codes?id=<uuid>&revokeSubscriptions=1 */
export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("premium.manage");
    if (!(await canDeleteRecords(actor))) {
      return fail("অ্যাক্সেস কোড ডিলিট করার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }
    const url = new URL(req.url);
    const id = url.searchParams.get("id") ?? "";
    const revokeSubs = url.searchParams.get("revokeSubscriptions") !== "0";

    if (!z.string().uuid().safeParse(id).success) {
      return fail("সঠিক কোড আইডি প্রয়োজন", 400);
    }

    const client = db();
    const { data: row, error } = await client
      .from("access_codes")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!row) return fail("অ্যাক্সেস কোডটি পাওয়া যায়নি", 404);

    let cancelledSubscriptions = 0;
    if (revokeSubs) {
      const entries: Array<{ userId: string; subId: string | null }> = [];
      if (row.user_id) entries.push({ userId: row.user_id, subId: row.subscription_id ?? null });
      for (const extra of parseExtraRedeemers(row.meta)) {
        entries.push({ userId: extra.user_id, subId: extra.subscription_id });
      }

      const subIds = [...new Set(entries.map((e) => e.subId).filter((s): s is string => Boolean(s)))];
      if (subIds.length > 0) {
        const { data: cancelled } = await client
          .from("user_subscriptions")
          .update({ status: "cancelled" })
          .in("id", subIds)
          .select("id");
        cancelledSubscriptions = (cancelled ?? []).length;
      }

      const affectedUsers = [...new Set(entries.map((e) => e.userId))];
      for (const uid of affectedUsers) {
        await syncProfilePremium(uid);
      }
    }

    const { error: delErr } = await client.from("access_codes").delete().eq("id", id);
    if (delErr) throw delErr;

    await recordAudit({
      actor,
      action: "delete",
      entity: "access_codes",
      entityId: id,
      diff: { code: row.code, cancelledSubscriptions },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok({ id, cancelledSubscriptions });
  } catch (error) {
    return handleError(error);
  }
}
