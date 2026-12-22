import { db, isDbConfigured } from "@/lib/db";
import type { Json } from "@/lib/database.types";
import {
  ACCESS_CODE_MAX_DEVICES_LIMIT,
  ACCESS_CODE_MAX_USES_LIMIT,
} from "@/lib/access-code-limits";

export { ACCESS_CODE_MAX_DEVICES_LIMIT, ACCESS_CODE_MAX_USES_LIMIT };

/* ==========================================================================
   lib/access-codes.ts — shared helpers for /foisal/codes & /api/foisal/codes
   --------------------------------------------------------------------------
   No DB migration required:
     • primary redeemer lives in `access_codes.user_id` + `subscription_id`
     • additional redeemers (self-redeemed or admin-assigned) live in
       `meta.extra_redeemers`
     • per-code redemption cap lives in `meta.max_uses` (default: 1)
     • per-user mobile/device cap lives in `meta.device_limit` (nullable →
       inherits plan's `max_devices` or settings.default_device_limit)
   ========================================================================== */

export type ExtraRedeemer = {
  user_id: string;
  subscription_id: string | null;
  redeemed_at: string;
  source: "admin" | "redeemed";
};

export type CodeRedeemer = {
  user_id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  subscription_id: string | null;
  redeemed_at: string | null;
  source: "redeemed" | "admin";
};

export type AccessCodeItem = {
  id: string;
  code: string;
  status: string;
  plan_id: string | null;
  user_id: string | null;
  subscription_id: string | null;
  note: string | null;
  expires_at: string | null;
  used_at: string | null;
  issued_at: string | null;
  meta: Record<string, unknown>;
  redeemers: CodeRedeemer[];
  /** Maximum distinct user accounts that may redeem this code (>= 1). */
  max_uses: number;
  /** How many user accounts have already redeemed / been assigned this code. */
  used_count: number;
  /** Remaining redemption slots (`max(0, max_uses - used_count)`). */
  remaining_uses: number;
  /** Optional per-code mobile/device limit override (null = inherit plan). */
  device_limit: number | null;
};

export type RawAccessCode = {
  id: string;
  code: string;
  status: string;
  plan_id: string | null;
  user_id: string | null;
  subscription_id: string | null;
  note: string | null;
  expires_at: string | null;
  used_at: string | null;
  issued_at: string | null;
  meta: Json | null;
};

type ProfileLite = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
};

export function parseMetaObject(meta: unknown): Record<string, unknown> {
  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    return { ...(meta as Record<string, unknown>) };
  }
  return {};
}

export function parseMaxUses(meta: unknown): number {
  const obj = parseMetaObject(meta);
  const raw = Number(obj.max_uses);
  if (!Number.isFinite(raw) || raw < 1) return 1;
  return Math.min(ACCESS_CODE_MAX_USES_LIMIT, Math.floor(raw));
}

export function parseDeviceLimit(meta: unknown): number | null {
  const obj = parseMetaObject(meta);
  if (obj.device_limit === null || obj.device_limit === undefined || obj.device_limit === "") {
    return null;
  }
  const raw = Number(obj.device_limit);
  if (!Number.isFinite(raw) || raw < 1) return null;
  return Math.min(ACCESS_CODE_MAX_DEVICES_LIMIT, Math.floor(raw));
}

export function parseExtraRedeemers(meta: unknown): ExtraRedeemer[] {
  const obj = parseMetaObject(meta);
  const raw = obj.extra_redeemers;
  if (!Array.isArray(raw)) return [];
  const out: ExtraRedeemer[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const userId = typeof entry.user_id === "string" ? entry.user_id : "";
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);
    out.push({
      user_id: userId,
      subscription_id: typeof entry.subscription_id === "string" ? entry.subscription_id : null,
      redeemed_at:
        typeof entry.redeemed_at === "string" ? entry.redeemed_at : new Date().toISOString(),
      source: entry.source === "redeemed" ? "redeemed" : "admin",
    });
  }
  return out;
}

export function buildMetaWithExtraRedeemers(
  meta: unknown,
  extra: ExtraRedeemer[]
): Record<string, unknown> {
  const base = parseMetaObject(meta);
  if (extra.length === 0) {
    delete base.extra_redeemers;
  } else {
    base.extra_redeemers = extra;
  }
  const prevRev =
    typeof base._rev === "number" && Number.isFinite(base._rev) ? Math.floor(base._rev) : 0;
  base._rev = prevRev + 1;
  return base;
}

export function buildMetaWithLimits(
  meta: unknown,
  limits: { max_uses?: number; device_limit?: number | null }
): Record<string, unknown> {
  const base = parseMetaObject(meta);
  if (limits.max_uses !== undefined) {
    const clean = Math.max(1, Math.min(ACCESS_CODE_MAX_USES_LIMIT, Math.floor(limits.max_uses)));
    base.max_uses = clean;
  }
  if (limits.device_limit !== undefined) {
    if (limits.device_limit === null) {
      delete base.device_limit;
    } else {
      const clean = Math.max(
        1,
        Math.min(ACCESS_CODE_MAX_DEVICES_LIMIT, Math.floor(limits.device_limit))
      );
      base.device_limit = clean;
    }
  }
  return base;
}

export function computeCodeRedeemedCount(row: { user_id: string | null; meta: unknown }): number {
  const extra = parseExtraRedeemers(row.meta);
  const seen = new Set<string>();
  if (row.user_id) seen.add(row.user_id);
  for (const e of extra) seen.add(e.user_id);
  return seen.size;
}

export function codeStatusForCount(
  currentStatus: string,
  redeemedCount: number,
  maxUses: number
): "unused" | "used" | "revoked" | "expired" {
  if (currentStatus === "revoked") return "revoked";
  if (currentStatus === "expired") return "expired";
  return redeemedCount >= maxUses ? "used" : "unused";
}

export async function hydrateAccessCodes(rows: RawAccessCode[]): Promise<AccessCodeItem[]> {
  if (rows.length === 0) return [];

  const userIds = new Set<string>();
  for (const row of rows) {
    if (row.user_id) userIds.add(row.user_id);
    for (const extra of parseExtraRedeemers(row.meta)) {
      userIds.add(extra.user_id);
    }
  }

  const profileMap = new Map<string, ProfileLite>();
  if (userIds.size > 0 && isDbConfigured()) {
    const ids = [...userIds];
    const { data: profiles } = await db()
      .from("profiles")
      .select("id, full_name, email, phone")
      .in("id", ids);
    for (const p of (profiles ?? []) as ProfileLite[]) {
      profileMap.set(p.id, p);
    }
  }

  return rows.map((row) => {
    const redeemers: CodeRedeemer[] = [];
    const seen = new Set<string>();

    if (row.user_id) {
      const p = profileMap.get(row.user_id);
      seen.add(row.user_id);
      redeemers.push({
        user_id: row.user_id,
        full_name: p?.full_name ?? null,
        email: p?.email ?? null,
        phone: p?.phone ?? null,
        subscription_id: row.subscription_id ?? null,
        redeemed_at: row.used_at ?? null,
        source: "redeemed",
      });
    }

    for (const extra of parseExtraRedeemers(row.meta)) {
      if (seen.has(extra.user_id)) continue;
      const p = profileMap.get(extra.user_id);
      seen.add(extra.user_id);
      redeemers.push({
        user_id: extra.user_id,
        full_name: p?.full_name ?? null,
        email: p?.email ?? null,
        phone: p?.phone ?? null,
        subscription_id: extra.subscription_id,
        redeemed_at: extra.redeemed_at,
        source: extra.source,
      });
    }

    const metaObj = parseMetaObject(row.meta);
    const maxUses = parseMaxUses(metaObj);
    const deviceLimit = parseDeviceLimit(metaObj);
    const usedCount = redeemers.length;

    return {
      id: row.id,
      code: row.code,
      status: row.status,
      plan_id: row.plan_id,
      user_id: row.user_id,
      subscription_id: row.subscription_id,
      note: row.note,
      expires_at: row.expires_at,
      used_at: row.used_at,
      issued_at: row.issued_at,
      meta: metaObj,
      redeemers,
      max_uses: maxUses,
      used_count: usedCount,
      remaining_uses: Math.max(0, maxUses - usedCount),
      device_limit: deviceLimit,
    };
  });
}

/**
 * Recompute `profiles.premium_until` (and revert `role` from "premium" to
 * "customer") after cancelling a code-granted subscription so other live plans
 * and staff/manager/admin/seller roles are never disrupted.
 */
export async function syncProfilePremium(userId: string): Promise<void> {
  const client = db();
  const nowIso = new Date().toISOString();

  const { data: liveSubs } = await client
    .from("user_subscriptions")
    .select("expires_at")
    .eq("user_id", userId)
    .in("status", ["active", "grace"])
    .gt("expires_at", nowIso)
    .order("expires_at", { ascending: false })
    .limit(1);

  const latestExpiry = liveSubs?.[0]?.expires_at ?? null;

  if (latestExpiry) {
    await client.from("profiles").update({ premium_until: latestExpiry }).eq("id", userId);
    return;
  }

  await client.from("profiles").update({ premium_until: null }).eq("id", userId);
  await client
    .from("profiles")
    .update({ role: "customer" })
    .eq("id", userId)
    .eq("role", "premium");
}
