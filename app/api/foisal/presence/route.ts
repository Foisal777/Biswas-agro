import { NextResponse } from "next/server";
import { handleError, ok, requirePermission } from "@/lib/api";
import { db, isDbConfigured } from "@/lib/db";

export const dynamic = "force-dynamic";

type PresenceRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

export type LiveProductViewerRow = {
  product_id: string;
  slug: string;
  name_bn: string;
  name_en: string | null;
  image: string | null;
  price: number;
  viewers: number;
  mobile_viewers: number;
};

export type LivePageViewerRow = {
  path: string;
  viewers: number;
};

export type LivePresenceSnapshot = {
  siteViewers: number;
  mobileViewers: number;
  desktopViewers: number;
  productPageViewers: number;
  windowSeconds: number;
  products: LiveProductViewerRow[];
  pages: LivePageViewerRow[];
  updatedAt: string;
};

function emptySnapshot(): LivePresenceSnapshot {
  return {
    siteViewers: 0,
    mobileViewers: 0,
    desktopViewers: 0,
    productPageViewers: 0,
    windowSeconds: 90,
    products: [],
    pages: [],
    updatedAt: new Date().toISOString(),
  };
}

export async function GET() {
  try {
    await requirePermission("reports.view");

    if (!isDbConfigured()) {
      const res = ok(emptySnapshot());
      res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
      return res;
    }

    const client = db() as unknown as PresenceRpcClient;
    const { data, error } = await client.rpc("presence_snapshot", { p_window_seconds: 90 });

    if (error) {
      throw new Error(error.message);
    }

    const raw = (data ?? {}) as {
      site_viewers?: number;
      mobile_viewers?: number;
      desktop_viewers?: number;
      product_page_viewers?: number;
      window_seconds?: number;
      products?: LiveProductViewerRow[];
      pages?: LivePageViewerRow[];
    };

    const payload: LivePresenceSnapshot = {
      siteViewers: Number(raw.site_viewers ?? 0),
      mobileViewers: Number(raw.mobile_viewers ?? 0),
      desktopViewers: Number(raw.desktop_viewers ?? 0),
      productPageViewers: Number(raw.product_page_viewers ?? 0),
      windowSeconds: Number(raw.window_seconds ?? 90),
      products: Array.isArray(raw.products) ? raw.products : [],
      pages: Array.isArray(raw.pages) ? raw.pages : [],
      updatedAt: new Date().toISOString(),
    };

    const res: NextResponse = ok(payload);
    res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res;
  } catch (error) {
    return handleError(error);
  }
}
