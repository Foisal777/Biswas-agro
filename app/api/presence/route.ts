import { NextResponse } from "next/server";
import { z } from "zod";
import { clientKey, handleError, ok, rateLimit, tooMany } from "@/lib/api";
import { db, isDbConfigured } from "@/lib/db";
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

type PresenceRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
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
      await client.rpc("presence_leave", { p_session_id: parsed.data.sessionId });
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
