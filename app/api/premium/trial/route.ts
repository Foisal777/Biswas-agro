import { db } from "@/lib/db";
import { ok, fail, handleError, currentUser, clientIp, clientKey, rateLimitShared } from "@/lib/api";
import { deviceFingerprint, hashIp } from "@/lib/stream-auth";
import { resolvePremiumState, startTrial, getPremiumSettings } from "@/lib/premium";

export const dynamic = "force-dynamic";

/**
 * GET  /api/premium/trial   → entitlement for the current visitor
 * POST /api/premium/trial   → start the one-time free trial
 */

export async function GET() {
  try {
    const user = await currentUser();
    const state = await resolvePremiumState(user?.id ?? null, user?.role ?? null);
    const settings = await getPremiumSettings();

    return ok({
      ...state,
      // The client must never see internal ids it cannot use.
      subscription: state.subscription
        ? {
            id: state.subscription.id,
            plan_id: state.subscription.plan_id,
            tier: state.subscription.tier,
            status: state.subscription.status,
            started_at: state.subscription.started_at,
            expires_at: state.subscription.expires_at,
            device_limit: state.subscription.device_limit,
          }
        : null,
      trial_minutes: settings.trial_minutes,
      signedIn: Boolean(user),
      name: user?.name ?? null,
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    /* Shared (Postgres-backed) limiter, keyed on the trusted client IP, so
       it holds across server instances. 5 starts per IP per hour still lets a
       household or an office start one trial per account. */
    const limited = await rateLimitShared(clientKey(req, "premium-trial"), 5, 60 * 60_000);
    if (!limited.ok) {
      return fail("অনেকবার চেষ্টা করা হয়েছে — এক ঘণ্টা পর আবার দিন", 429);
    }

    /* A trial belongs to an ACCOUNT: one per account, never restartable. It
       used to be anonymous, keyed by a fingerprint that included a
       browser-supplied "hint", so a visitor could mint unlimited trials.
       Requiring a session is what makes "one trial per account" meaningful.
       The device/IP hash no longer blocks a second account on the same phone:
       every new account gets its own trial (owner's rule). */
    const user = await currentUser();
    if (!user) {
      return fail("ফ্রি ট্রায়াল নিতে লগইন করুন", 401);
    }

    // Body is ignored on purpose: nothing the browser sends may influence the
    // identity. Reading it would only invite the old `hint` back.
    const ip = clientIp(req) ?? "";
    const deviceHash = deviceFingerprint(req, clientIp(req));

    const state = await resolvePremiumState(user.id, user.role);

    // Already has full access — nothing to start.
    if (state.isPremium) {
      return ok({ started: false, already: "premium", expiresAt: state.subscription?.expires_at ?? null });
    }

    if (state.reason === "trial" && state.trial?.active) {
      return ok({ started: false, already: "trial", expiresAt: state.trial.expiresAt });
    }

    if (state.trial && state.trial.expiresAt && !state.trial.active) {
      // A grant exists and has run out — no second trial, ever.
      return fail("আপনার ফ্রি ট্রায়াল শেষ হয়েছে। চালিয়ে যেতে প্রিমিয়াম প্ল্যান নিন।", 403);
    }

    const grant = await startTrial({
      deviceHash,
      userId: user.id,
      ip: hashIp(ip),
    });

    // Analytics + notification are best-effort: never fail the trial on them.
    const client = db();
    try {
      await client.from("camera_view_logs").insert({
        camera_id: null,
        user_id: user.id,
        fingerprint: deviceHash,
        minutes: grant.minutes,
      });
    } catch {
      /* ignore */
    }

    try {
      await client.from("notifications").insert({
        user_id: user.id,
        title_bn: `${toBnDigits(grant.minutes)} মিনিটের ফ্রি ট্রায়াল শুরু হয়েছে`,
        body_bn:
          "খামারের লাইভ ক্যামেরা এখন দেখতে পারবেন। ট্রায়াল শেষ হলে প্রিমিয়াম প্ল্যান নিতে পারবেন।",
        link: "/live",
        kind: "premium",
      });
    } catch {
      /* ignore */
    }

    return ok({
      started: true,
      minutes: grant.minutes,
      expiresAt: grant.expires_at,
    });
  } catch (error) {
    return handleError(error);
  }
}

function toBnDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
}
