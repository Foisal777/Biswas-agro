import { db, dbUsable, markDbUnreachable } from "./db";
import type {
  PremiumPlan,
  PremiumState,
  PremiumSubscription,
  Subscription,
  UserRole,
} from "./types";

/* ==========================================================================
   Premium entitlement engine
   --------------------------------------------------------------------------
   Single source of truth for "may this person watch a live camera?".
   Every check is server-side. The client renders whatever we return.
   ========================================================================== */

export const PREMIUM_SETTINGS_KEY = "premium";

export type PremiumSettings = {
  trial_minutes: number;
  grace_days: number;
  default_device_limit: number;
  max_viewers_per_camera: number;
};

export const defaultPremiumSettings: PremiumSettings = {
  trial_minutes: 10,
  grace_days: 3,
  default_device_limit: 2,
  max_viewers_per_camera: 50,
};

export async function getPremiumSettings(): Promise<PremiumSettings> {
  try {
    const { data } = await db()
      .from("site_settings")
      .select("value")
      .eq("key", PREMIUM_SETTINGS_KEY)
      .maybeSingle();
    if (!data?.value) return defaultPremiumSettings;
    return { ...defaultPremiumSettings, ...(data.value as Partial<PremiumSettings>) };
  } catch {
    return defaultPremiumSettings;
  }
}

export async function updatePremiumSettings(patch: Partial<PremiumSettings>): Promise<PremiumSettings> {
  const current = await getPremiumSettings();
  const next = { ...current, ...patch };
  await db()
    .from("site_settings")
    .upsert({ key: PREMIUM_SETTINGS_KEY, value: next }, { onConflict: "key" });
  return next;
}

/** The user's most relevant subscription: active first, then grace, then latest. */
export async function getActiveSubscription(userId: string): Promise<PremiumSubscription | null> {
  const rank: Record<string, number> = { active: 0, grace: 1, pending: 2, expired: 3, cancelled: 4 };

  const { data, error } = await db()
    .from("user_subscriptions")
    .select("*")
    .eq("user_id", userId)
    .in("status", ["active", "grace", "pending"])
    .order("expires_at", { ascending: false })
    .limit(10);

  if (error) throw error;
  const rows = (data ?? []) as PremiumSubscription[];
  if (!rows.length) return null;

  return rows.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9))[0];
}

function hoursBetween(from: Date, to: Date): number {
  return Math.max(0, (to.getTime() - from.getTime()) / 3_600_000);
}

/**
 * Resolve a user's premium state, including an in-flight free trial.
 *
 * Access rules (owner's decision):
 *   • any paid subscription (any plan, any tier) → every channel and camera,
 *     until `expires_at`. Not one second longer: the grace window after expiry
 *     only drives the "renew" banner, it does NOT keep the cameras on.
 *   • every account gets ONE free trial (settings.trial_minutes, default 10),
 *     covering every channel and camera, never restartable. The trial belongs
 *     to the account, not the device: a second account on the same phone gets
 *     its own trial.
 */
export { premiumCancelPatch } from "./premium-cancel";
export type { PremiumCancelPatch } from "./premium-cancel";

/** Stored in `trials.fingerprint` (NOT NULL UNIQUE) for account-keyed trials. */
export function trialAccountKey(userId: string): string {
  return `user:${userId}`;
}

export async function resolvePremiumState(
  userId: string | null,
  role: UserRole | null,
  /** Ignored. Trials are per account now; kept so older callers still compile. */
  _deviceHash?: string
): Promise<PremiumState> {
  void _deviceHash;
  const settings = await getPremiumSettings();
  const now = new Date();

  /* A lapsed plan in its grace window. It is carried into the result so the
     account page can show "expired, renew now", but it never grants access. */
  let lapsed: PremiumSubscription | null = null;

  if (userId) {
    const sub = await getActiveSubscription(userId);

    const usable =
      sub &&
      (sub.status === "active" || sub.status === "grace") &&
      sub.expires_at &&
      new Date(sub.expires_at) > now;

    if (usable && sub) {
      const expires = new Date(sub.expires_at!);
      return {
        isPremium: true,
        role: role ?? "customer",
        subscription: sub,
        daysLeft: Math.floor(hoursBetween(now, expires) / 24),
        hoursLeft: Math.floor(hoursBetween(now, expires)),
        trial: null,
        canWatch: true,
        reason: "premium",
        deviceLimit: sub.device_limit || settings.default_device_limit,
      };
    }

    /* Grace window after expiry: renew banner only, no watching. It used to
       return canWatch: true for grace_days (3 by default), which meant a plan
       kept working for 3 days after it ended. */
    if (sub?.status === "grace" && sub.grace_until && new Date(sub.grace_until) > now) {
      lapsed = sub;
    }
  }

  /* -------- free trial — logged in only, one per ACCOUNT -----------------
     Looked up by user id only. It used to be "user id OR device hash", which
     blocked a second account on the same phone or the same IP (a family, an
     office, a mobile carrier's shared NAT) from ever getting its own trial. */
  if (userId) {
    const { data: trials, error: trialError } = await db()
      .from("trials")
      .select("*")
      .eq("user_id", userId)
      .order("started_at", { ascending: true })
      .limit(1);
    if (trialError) throw trialError;

    const trial = trials?.[0] ?? null;

    if (trial) {
      const expires = new Date(trial.expires_at);
      const active = expires > now;
      return {
        isPremium: false,
        role: role ?? "customer",
        subscription: lapsed,
        daysLeft: lapsed ? 0 : null,
        hoursLeft: Math.floor(hoursBetween(now, expires)),
        trial: { active, expiresAt: trial.expires_at, minutes: trial.minutes },
        canWatch: active,
        reason: active ? "trial" : "locked",
        deviceLimit: settings.default_device_limit,
      };
    }

    // No grant yet — return the length so the UI can offer a one-tap start.
    return {
      isPremium: false,
      role: role ?? "customer",
      subscription: lapsed,
      daysLeft: lapsed ? 0 : null,
      hoursLeft: null,
      trial: { active: false, expiresAt: null, minutes: settings.trial_minutes },
      canWatch: false,
      reason: "locked",
      deviceLimit: settings.default_device_limit,
    };
  }

  return {
    isPremium: false,
    role: role ?? "customer",
    subscription: null,
    daysLeft: null,
    hoursLeft: null,
    trial: null,
    canWatch: false,
    reason: "anonymous",
    deviceLimit: settings.default_device_limit,
  };
}

/**
 * Start the account's one free trial, or return the one it already has.
 *
 * Race-safe: two parallel POSTs cannot both create a row, because
 * `trials.fingerprint` is UNIQUE and is written as `user:<uuid>` (and the
 * 40_stream_infra.sql migration adds a unique index on `trials.user_id`). The
 * loser of the race gets a unique violation (23505) and reads the winner's row.
 * The device hash is still recorded for analytics; it no longer blocks anyone.
 */
export async function startTrial(opts: {
  /** Server-computed (IP + UA + language). Stored, not used as identity. */
  deviceHash: string;
  /** Required — the trial belongs to an account, not a browser. */
  userId: string;
  ip?: string;
}) {
  const settings = await getPremiumSettings();
  const now = new Date();

  const readExisting = async () => {
    const { data, error } = await db()
      .from("trials")
      .select("*")
      .eq("user_id", opts.userId)
      .order("started_at", { ascending: true })
      .limit(1);
    if (error) throw error;
    return data?.[0] ?? null;
  };

  // A trial is once per account, ever. No restarts.
  const existing = await readExisting();
  if (existing) return existing;

  const minutes = Math.max(1, Math.round(Number(settings.trial_minutes) || defaultPremiumSettings.trial_minutes));
  const expires = new Date(now.getTime() + minutes * 60_000);
  const { data, error } = await db()
    .from("trials")
    .insert({
      fingerprint: trialAccountKey(opts.userId),
      device_hash: opts.deviceHash,
      user_id: opts.userId,
      minutes,
      ip_hash: opts.ip ?? null,
      started_at: now.toISOString(),
      expires_at: expires.toISOString(),
    })
    .select()
    .single();

  if (error) {
    // Lost the race against a parallel request: the other row is the trial.
    if ((error as { code?: string }).code === "23505") {
      const winner = await readExisting();
      if (winner) return winner;
    }
    throw error;
  }
  return data;
}

/**
 * Mirror a paid plan onto the profile. The `role` is only changed for an
 * ordinary customer: writing "premium" over seller/staff/manager used to strip
 * their panel access the moment they bought a plan.
 */
export async function grantPremiumProfile(userId: string, until: Date) {
  const premium_until = until.toISOString();
  const { error } = await db().from("profiles").update({ premium_until }).eq("id", userId);
  if (error) throw error;
  const { error: roleError } = await db()
    .from("profiles")
    .update({ role: "premium" })
    .eq("id", userId)
    .eq("role", "customer");
  if (roleError) throw roleError;
}

/**
 * The date a newly approved term starts counting from: the end of whatever the
 * customer already has live, otherwise now. The pending row itself is excluded —
 * its provisional expires_at must not be added to the term a second time.
 */
export async function premiumTermBase(userId: string, pendingId: string): Promise<Date> {
  const { data, error } = await db()
    .from("user_subscriptions")
    .select("expires_at")
    .eq("user_id", userId)
    .in("status", ["active", "grace"])
    .neq("id", pendingId)
    .order("expires_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  const now = new Date();
  const current = data?.[0]?.expires_at ? new Date(data[0].expires_at) : null;
  return current && current > now ? current : now;
}

/** Housekeeping: expire trials, subscriptions and reminder flags. */
export async function sweepExpired(): Promise<{ subs: number; trials: number }> {
  const client = db();
  const now = new Date().toISOString();
  const settings = await getPremiumSettings();

  // active → grace (just expired)
  const { data: lapsing } = await client
    .from("user_subscriptions")
    .select("id, expires_at")
    .eq("status", "active")
    .lt("expires_at", now);

  let subs = 0;
  for (const row of lapsing ?? []) {
    const graceUntil = new Date(
      new Date(row.expires_at ?? now).getTime() + settings.grace_days * 86_400_000
    ).toISOString();
    await client
      .from("user_subscriptions")
      .update({ status: "grace", grace_until: graceUntil })
      .eq("id", row.id);
    subs += 1;
  }

  // grace → expired
  const { data: dead } = await client
    .from("user_subscriptions")
    .select("id")
    .eq("status", "grace")
    .lt("grace_until", now);

  for (const row of dead ?? []) {
    await client.from("user_subscriptions").update({ status: "expired" }).eq("id", row.id);
    subs += 1;
  }

  // users.premium_until hint
  await client
    .from("profiles")
    .update({ role: "customer", premium_until: null })
    .eq("role", "premium")
    .lt("premium_until", now);

  // expired access codes
  const { data: codes } = await client
    .from("access_codes")
    .select("id")
    .eq("status", "unused")
    .lt("expires_at", now);
  for (const row of codes ?? []) {
    await client.from("access_codes").update({ status: "expired" }).eq("id", row.id);
  }

  const { data: trials } = await client.from("trials").select("id").lt("expires_at", now);

  return { subs, trials: trials?.length ?? 0 };
}

export async function listPlans(activeOnly = true): Promise<PremiumPlan[]> {
  if (!dbUsable()) return [];

  try {
    let q = db().from("plans").select("*").order("sort_order");
    if (activeOnly) q = q.eq("is_active", true);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) return [];
    return data as unknown as PremiumPlan[];
  } catch (error) {
    // Build-time / offline prerender must not fail on a pricing page.
    markDbUnreachable(error);
    console.warn("[premium] plans read failed:", (error as Error).message);
    return [];
  }
}

/* ------------------------------ formatting ------------------------------ */

export const intervalLabelBn: Record<string, string> = {
  monthly: "মাসিক",
  half_yearly: "ষান্মাসিক",
  yearly: "বাৎসরিক",
};

export const tierLabelBn: Record<string, string> = {
  basic: "বেসিক",
  full: "ফুল অ্যাক্সেস",
};

export const premiumStatusLabelBn: Record<string, string> = {
  pending: "অপেক্ষমাণ",
  active: "সক্রিয়",
  grace: "গ্রেস পিরিয়ড",
  expired: "মেয়াদ শেষ",
  cancelled: "বাতিল",
};

/** Gift-card subscriptions are separate from the produce subscriptions table. */
export type ProduceSubscription = Subscription;
