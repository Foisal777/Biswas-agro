import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getSessionUser } from "./supabase/server";
import { getRoleOverrides } from "./role-access";
import type { SessionUser } from "./session";
import { can, isStaffRole, type Permission } from "./permissions";
import { describeError } from "./errors";

export type { SessionUser };

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, { status: 200, ...init });
}

export function created<T>(data: T) {
  return NextResponse.json({ ok: true, data }, { status: 201 });
}

export function fail(message: string, status = 400, errors?: Record<string, string>) {
  return NextResponse.json({ ok: false, message, errors }, { status });
}

export function handleError(error: unknown) {
  if (error instanceof ZodError) {
    const errors: Record<string, string> = {};
    for (const issue of error.issues) {
      const key = issue.path.join(".") || "form";
      if (!errors[key]) errors[key] = issue.message;
    }
    return NextResponse.json(
      { ok: false, message: "তথ্যগুলো সঠিকভাবে পূরণ করুন", errors },
      { status: 422 }
    );
  }
  const raw = error instanceof Error ? error.message : String(error);
  const offline = /fetch failed|ECONNRESET|ENOTFOUND|ETIMEDOUT|socket hang up/i.test(raw);

  // Offline/DB-unreachable is an ops problem, not a code bug — log it quietly
  // and give the visitor an actionable Bangla message.
  if (offline) {
    console.warn("[api] database unreachable:", raw);
    return NextResponse.json(
      {
        ok: false,
        message: "ডেটাবেসে সংযোগ করা যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন অথবা আমাদের হটলাইনে কল করুন।",
        code: "DB_UNREACHABLE",
      },
      { status: 503 }
    );
  }

  // requireUser / requireStaff / requirePermission throw errors carrying a
  // status. Without this branch every guard failure became a 500, which hid the
  // real reason from the client and made the logs look like a code bug.
  const status = (error as { status?: number } | null)?.status;
  if (status === 401) {
    return NextResponse.json(
      { ok: false, message: "এই কাজটি করতে আগে লগইন করুন", code: "UNAUTHORIZED" },
      { status: 401 }
    );
  }
  if (status === 403) {
    return NextResponse.json(
      { ok: false, message: "এই কাজের অনুমতি আপনার নেই", code: "FORBIDDEN" },
      { status: 403 }
    );
  }

  /* Log the real reason, every time. This is the only place a server failure
     is recorded, so it must never be swallowed. */
  console.error("[api]", raw, (error as { details?: string })?.details ?? "", error);

  // Turn the driver's message into something the owner can act on: a missing
  // column, a missing GRANT, a missing bucket, a duplicate slug …
  const described = describeError(error);
  if (described.code && described.code !== "UNKNOWN") {
    return NextResponse.json(
      { ok: false, message: described.message, code: described.code },
      { status: described.status }
    );
  }
  return NextResponse.json({ ok: false, message: described.message }, { status: described.status });
}

/**
 * Current logged-in user, read from the Supabase session cookies.
 *
 * `getSessionUser()` validates the JWT with Supabase (`auth.getUser()`, never
 * `getSession()`) and joins the caller's own `profiles` row for the role, then
 * caches the result for the rest of this request.
 */
export async function currentUser(): Promise<SessionUser | null> {
  return getSessionUser();
}

export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) {
    const err = new Error("UNAUTHORIZED") as Error & { status?: number };
    err.status = 401;
    throw err;
  }
  return user;
}

/**
 * Staff gate — staff, manager or admin. The panel is no longer admin-only: a
 * staff account may curate the catalogue. Individual screens still call
 * `requirePermission()` for the actions that matter (money, team, settings).
 */
export async function requireStaff(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user || !isStaffRole(user.role, user.customRole)) {
    const err = new Error("FORBIDDEN") as Error & { status?: number };
    err.status = user ? 403 : 401;
    throw err;
  }
  return user;
}

/** Permission gate. Throws 401 when logged out, 403 when the role is too low. */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) {
    const err = new Error("UNAUTHORIZED") as Error & { status?: number };
    err.status = 401;
    throw err;
  }

  /* The admin may have changed what this role holds (migration 30). Reading it
     HERE — the one gate every mutating route goes through — means a route
     cannot accidentally enforce the built-in defaults while the panel shows the
     configured ones. Cached per request; an admin short-circuits inside can(). */
  const overrides = user.role === "admin" ? null : await getRoleOverrides();

  if (!can(user, permission, overrides)) {
    const err = new Error("FORBIDDEN") as Error & { status?: number; permission?: string };
    err.status = 403;
    err.permission = permission;
    throw err;
  }
  return user;
}

/**
 * Delete gate: main `admin` can always delete; other panel roles may delete
 * only when the admin has explicitly granted `records.delete` in /foisal/access.
 */
export async function canDeleteRecords(actor: SessionUser): Promise<boolean> {
  if (actor.role === "admin") return true;
  const overrides = await getRoleOverrides();
  return can(actor, "records.delete", overrides);
}

/**
 * Strict admin gate. Kept for the handful of surfaces that are genuinely
 * admin-only (settings, destructive maintenance). Everything else uses
 * `requirePermission()` so managers and staff can do their jobs.
 */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user || user.role !== "admin") {
    const err = new Error("FORBIDDEN") as Error & { status?: number };
    err.status = user ? 403 : 401;
    throw err;
  }
  return user;
}

/* -------------------------------------------------------------- rate limiting */
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

/**
 * Fixed-window in-memory rate limiter.
 * Good enough for a single Vercel region / small storefront. For multi-region
 * scale, swap the Map for Upstash Redis using the same signature.
 */
export function rateLimit(key: string, limit = 10, windowMs = 60_000): { ok: boolean; remaining: number; retryAfter: number } {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfter: 0 };
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    return { ok: false, remaining: 0, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { ok: true, remaining: limit - bucket.count, retryAfter: 0 };
}

/**
 * Client IP from headers the hosting platform sets, not the visitor.
 * (Production runs on Vercel, which overwrites x-vercel-forwarded-for,
 * x-real-ip and x-forwarded-for. cf-connecting-ip is NOT read: without
 * Cloudflare in front it is just another client-supplied header.)
 *
 * The first `X-Forwarded-For` entry is whatever the client sent: on a proxy
 * that APPENDS to the header (Railway, Caddy, nginx) a visitor can put any
 * value there and get a fresh rate-limit bucket per request. Platform headers
 * win; otherwise the LAST X-Forwarded-For entry, which is the address our own
 * edge proxy saw. On Vercel the header is overwritten, so first == last.
 */
export function clientIp(req: Request): string | null {
  const h = req.headers;
  const platform =
    h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim();
  if (platform) return platform;
  const chain = (h.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return chain.length ? chain[chain.length - 1] : null;
}

/** Derive a stable client key from trusted proxy headers. */
export function clientKey(req: Request, scope: string): string {
  return `${scope}:${clientIp(req) ?? "unknown"}`;
}

/**
 * Rate limiter shared by every server instance (Postgres-backed,
 * public.rate_limit_hit). Use this on anything worth abusing: login, signup,
 * guest orders, contact/newsletter/chat, trial. Same return shape as
 * rateLimit(). If the database call fails it falls back to the in-memory
 * limiter rather than locking everyone out.
 */
export async function rateLimitShared(
  key: string,
  limit = 10,
  windowMs = 60_000
): Promise<{ ok: boolean; remaining: number; retryAfter: number }> {
  try {
    const { db } = await import("./db");
    const { data, error } = await db().rpc("rate_limit_hit" as never, {
      p_key: key,
      p_limit: limit,
      p_window_seconds: Math.max(1, Math.ceil(windowMs / 1000)),
    } as never);
    if (error) throw error;
    const r = data as { ok?: boolean; remaining?: number; retry_after?: number } | null;
    if (!r || typeof r.ok !== "boolean") throw new Error("rate_limit_hit returned no result");
    return { ok: r.ok, remaining: r.remaining ?? 0, retryAfter: r.retry_after ?? 0 };
  } catch (problem) {
    console.warn("[rate-limit] shared limiter unavailable, using in-memory:", (problem as Error).message);
    return rateLimit(key, limit, windowMs);
  }
}

/**
 * One-liner guard for API routes:
 *   const guard = limitGuard(req, "scope", 10, 60_000);
 *   if (guard) return guard;
 */
export function limitGuard(req: Request, scope: string, limit = 10, windowMs = 60_000) {
  const result = rateLimit(clientKey(req, scope), limit, windowMs);
  return result.ok ? null : tooMany(result.retryAfter);
}

/** Shared-store version of limitGuard(): `const g = await limitGuardShared(...)`. */
export async function limitGuardShared(req: Request, scope: string, limit = 10, windowMs = 60_000) {
  const result = await rateLimitShared(clientKey(req, scope), limit, windowMs);
  return result.ok ? null : tooMany(result.retryAfter);
}

export function tooMany(retryAfter: number) {
  return NextResponse.json(
    { ok: false, message: "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।" },
    { status: 429, headers: { "Retry-After": String(retryAfter) } }
  );
}

/** Clean user text before storing (defence in depth — never trust client HTML). */
export function sanitizeText(input: unknown, max = 500): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/<\/?[^>]*>/g, "")
    .trim()
    .slice(0, max);
}
