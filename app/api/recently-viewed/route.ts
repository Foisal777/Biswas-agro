import { z } from "zod";
import { db, isDbConfigured } from "@/lib/db";
import { currentUser, fail, limitGuard, ok } from "@/lib/api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ productId: z.string().uuid() });

const PRODUCT_COLUMNS =
  "id, slug, name_bn, name_en, price, compare_price, image, unit, stock, rating, review_count, is_active, approval_status";

/**
 * GET  /api/recently-viewed  → the last 12 live, approved products this user opened
 * POST /api/recently-viewed  → { productId } upsert (called by the product page)
 *
 * Uses a two-step lookup (no PostgREST FK join dependency) and returns
 * `{ signedIn: false, items: [] }` for guests so the browser can validate
 * its localStorage list against /api/cart/validate instead of showing deleted products.
 */
export async function GET() {
  try {
    const session = await currentUser();
    if (!session) return ok({ items: [], signedIn: false });
    if (!isDbConfigured()) return ok({ items: [], signedIn: true });

    const { data: recentRows, error } = await db()
      .from("recently_viewed")
      .select("product_id, viewed_at")
      .eq("user_id", session.id)
      .order("viewed_at", { ascending: false })
      .limit(24);

    if (error) return ok({ items: [], signedIn: false });
    const ids = Array.from(new Set((recentRows ?? []).map((r) => r.product_id).filter(Boolean)));
    if (!ids.length) return ok({ items: [], signedIn: true });

    const { data: products, error: pErr } = await db()
      .from("products")
      .select(PRODUCT_COLUMNS)
      .in("id", ids)
      .eq("is_active", true)
      .eq("approval_status", "approved");

    if (pErr) return ok({ items: [], signedIn: false });

    const byId = new Map((products ?? []).map((p) => [p.id, p]));
    const items = ids
      .map((id) => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .slice(0, 12);

    return ok({ items, signedIn: true });
  } catch (error) {
    console.warn("[recently-viewed] read failed:", (error as Error).message);
    return ok({ items: [], signedIn: false });
  }
}

export async function POST(req: Request) {
  try {
    const limit = limitGuard(req, "api-recently-viewed", 30, 60_000);
    if (limit) return limit;
    const session = await currentUser();
    // Silent for guests — the client keeps its own localStorage list.
    if (!session || !isDbConfigured()) return ok({ tracked: false });

    const { productId } = schema.parse(await req.json());

    const { data: live } = await db()
      .from("products")
      .select("id")
      .eq("id", productId)
      .eq("is_active", true)
      .eq("approval_status", "approved")
      .maybeSingle();
    if (!live) return ok({ tracked: false });

    await db()
      .from("recently_viewed")
      .upsert(
        { user_id: session.id, product_id: productId, viewed_at: new Date().toISOString() },
        { onConflict: "user_id,product_id" }
      );

    // keep the table tidy: only the newest 60 rows per user matter
    const { data: stale } = await db()
      .from("recently_viewed")
      .select("product_id")
      .eq("user_id", session.id)
      .order("viewed_at", { ascending: false })
      .range(60, 200);

    if (stale?.length) {
      await db()
        .from("recently_viewed")
        .delete()
        .eq("user_id", session.id)
        .in(
          "product_id",
          stale.map((s) => s.product_id)
        );
    }

    return ok({ tracked: true });
  } catch (error) {
    // never break a product page over analytics
    if (error && typeof error === "object" && "issues" in error) return fail("পণ্য আইডি সঠিক নয়", 422);
    return ok({ tracked: false });
  }
}
