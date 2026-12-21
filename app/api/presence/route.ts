import { NextResponse } from "next/server";
import { z } from "zod";
import { clientKey, handleError, ok, rateLimit, tooMany } from "@/lib/api";
import { db, isDbConfigured } from "@/lib/db";
import { isSupabaseAdminConfigured, SUPABASE_SECRET_KEY, SUPABASE_URL } from "@/lib/env";
import { isAdminPath, LEGACY_ADMIN_BASE } from "@/lib/paths";

export const dynamic = "force-dynamic";

const BOT_RE =
  /bot|crawl|spider|slurp|lighthouse|headless|facebookexternalhit|bingpreview|whatsapp|telegrambot|uptimerobot/i;

const beatSchema = z.object({
  action: z.literal("beat").optional().default("beat"),
  sessionId: z.string().regex(/^[a-zA-Z0-9_-]{12,64}$/),
  productId: z.string().uuid().nullable().optional(),
  path: z.string().max(300).optional(),
  device: z.enum(["mobile", "desktop"]).optional().default("desktop"),
});

const leaveSchema = z.object({
  action: z.literal("leave"),
  sessionId: z.string().regex(/^[a-zA-Z0-9_-]{12,64}$/),
});

const payloadSchema = z.union([leaveSchema, beatSchema]);
const uuidSchema = z.string().uuid();

type PresenceRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

type BroadcastMessage = {
  topic: string;
  event: string;
  payload: Record<string, number | string>;
};

function sanitizePath(raw?: string): string {
  if (!raw) return "/";
  const trimmed = raw.trim().split(/[?#]/)[0] ?? "/";
  if (!trimmed.startsWith("/")) return "/";
  // Do not record API or panel paths even if posted here.
  if (
    trimmed.startsWith("/api/") ||
    isAdminPath(trimmed) ||
    trimmed === LEGACY_ADMIN_BASE ||
    trimmed.startsWith(`${LEGACY_ADMIN_BASE}/`)
  ) {
    return "/";
  }
  return trimmed.slice(0, 160) || "/";
}

function noStore(res: NextResponse) {
  res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
  return res;
}

/**
 * Push live count updates straight to Supabase Realtime Broadcast via HTTP
 * so every other viewer sees joins, page switches, and tab closes within
 * ~200 ms. Best-effort with a short timeout so it never slows down the API.
 */
async function broadcastPresence(messages: BroadcastMessage[]) {
  if (!messages.length || !isSupabaseAdminConfigured || !SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    return;
  }
  const headers: Record<string, string> = {
    apikey: SUPABASE_SECRET_KEY,
    "Content-Type": "application/json",
  };
  // Supabase modern `sb_secret_...` keys use `apikey` only; legacy JWT keys also accept Bearer.
  if (!SUPABASE_SECRET_KEY.startsWith("sb_")) {
    headers.Authorization = `Bearer ${SUPABASE_SECRET_KEY}`;
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages }),
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) {
      console.warn("[api/presence] broadcast status:", res.status);
    }
  } catch {
    // Non-fatal: clients still have fast fallback polling.
  }
}

export async function GET(req: Request) {
  try {
    const limited = rateLimit(clientKey(req, "presence-get"), 120, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const { searchParams } = new URL(req.url);
    const rawProductId = searchParams.get("productId");
    const productId = rawProductId && uuidSchema.safeParse(rawProductId).success ? rawProductId : null;

    if (!isDbConfigured()) {
      return noStore(ok({ siteViewers: 0, productViewers: 0 }));
    }

    const client = db() as unknown as PresenceRpcClient;
    const { data, error } = await client.rpc("presence_counts", { p_product_id: productId });
    if (error) {
      return noStore(ok({ siteViewers: 0, productViewers: 0 }));
    }

    const row = (data ?? {}) as { site_viewers?: number; product_viewers?: number };
    return noStore(
      ok({
        siteViewers: Number(row.site_viewers ?? 0),
        productViewers: Number(row.product_viewers ?? 0),
      })
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    const ua = req.headers.get("user-agent") ?? "";
    if (BOT_RE.test(ua)) {
      return noStore(ok({ siteViewers: 0, productViewers: 0, ignored: true }));
    }

    const limited = rateLimit(clientKey(req, "presence"), 90, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const rawBody = await req.json().catch(() => null);
    const parsed = payloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return noStore(ok({ siteViewers: 0, productViewers: 0 }));
    }

    if (!isDbConfigured()) {
      return noStore(ok({ siteViewers: 0, productViewers: 0 }));
    }

    const client = db() as unknown as PresenceRpcClient;

    if (parsed.data.action === "leave") {
      const { data } = await client.rpc("presence_leave", { p_session_id: parsed.data.sessionId });
      const row = (data ?? {}) as {
        left?: boolean;
        product_id?: string | null;
        site_viewers?: number;
        product_viewers?: number;
      };
      const siteViewers = Number(row.site_viewers ?? 0);
      const msgs: BroadcastMessage[] = [
        { topic: "ba:pv:admin", event: "update", payload: { ts: Date.now() } },
      ];
      if (row.product_id) {
        msgs.push({
          topic: `ba:pv:${row.product_id}`,
          event: "count",
          payload: { count: Number(row.product_viewers ?? 0), site: siteViewers },
        });
      }
      await broadcastPresence(msgs);
      return noStore(ok({ left: true }));
    }

    const { data, error } = await client.rpc("presence_heartbeat", {
      p_session_id: parsed.data.sessionId,
      p_product_id: parsed.data.productId ?? null,
      p_path: sanitizePath(parsed.data.path),
      p_device: parsed.data.device,
    });

    if (error) {
      console.warn("[api/presence] heartbeat failed:", error.message);
      return noStore(ok({ siteViewers: 0, productViewers: 0 }));
    }

    const row = (data ?? {}) as {
      site_viewers?: number;
      product_viewers?: number;
      prev_product_id?: string | null;
      prev_product_viewers?: number;
    };
    const siteViewers = Number(row.site_viewers ?? 0);
    const productViewers = Number(row.product_viewers ?? 0);

    const msgs: BroadcastMessage[] = [
      { topic: "ba:pv:admin", event: "update", payload: { ts: Date.now() } },
    ];
    if (parsed.data.productId) {
      msgs.push({
        topic: `ba:pv:${parsed.data.productId}`,
        event: "count",
        payload: { count: productViewers, site: siteViewers },
      });
    }
    if (row.prev_product_id && row.prev_product_id !== parsed.data.productId) {
      msgs.push({
        topic: `ba:pv:${row.prev_product_id}`,
        event: "count",
        payload: { count: Number(row.prev_product_viewers ?? 0), site: siteViewers },
      });
    }
    await broadcastPresence(msgs);

    return noStore(
      ok({
        siteViewers,
        productViewers,
      })
    );
  } catch (error) {
    return handleError(error);
  }
}
