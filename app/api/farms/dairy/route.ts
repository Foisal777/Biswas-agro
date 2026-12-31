import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
import { getDairyFarms } from "@/lib/farms";

export const dynamic = "force-dynamic";

/**
 * GET /api/farms/dairy
 * --------------------------------------------------------------------------
 * Live-ish production board for /live/dairy.
 *
 * `daily_output` on the farm row holds the numbers a manager updates during
 * the day; we layer today's paid milk orders on top so the "sold" figure is
 * real, not typed in. All arithmetic is done here so the client just renders.
 */
export async function GET() {
  try {
    const farms = await getDairyFarms();

    // Milk line items sold today (any non-cancelled order). "Today" is the
    // Bangladesh calendar day (UTC+6, no DST), the same day the manager's
    // daily_output numbers refer to; the server itself runs in UTC.
    const DHAKA_OFFSET_MS = 6 * 60 * 60_000;
    const dhakaNow = new Date(Date.now() + DHAKA_OFFSET_MS);
    dhakaNow.setUTCHours(0, 0, 0, 0);
    const start = new Date(dhakaNow.getTime() - DHAKA_OFFSET_MS);

    let soldToday: { farm_id: string; litres: number }[] = [];
    const farmIds = farms.map((f) => f.id).filter(Boolean);

    if (farmIds.length) {
      try {
        /* order_items has `quantity` (no `qty`, no `weight_grams`): see
           order_items in supabase/sql/ALL_IN_ONE.sql. Filtered to the dairy
           farms in SQL and paged, so PostgREST's 1000-row cap cannot
           silently truncate the total. */
        const PAGE = 1000;
        const MAX_PAGES = 20;
        const byFarm = new Map<string, number>();
        for (let page = 0; page < MAX_PAGES; page++) {
          const { data, error } = await db()
            .from("order_items")
            .select("quantity, unit, orders!inner(status, created_at), products!inner(farm_id, unit)")
            .gte("orders.created_at", start.toISOString())
            .neq("orders.status", "cancelled")
            .in("products.farm_id", farmIds)
            .order("id")
            .range(page * PAGE, page * PAGE + PAGE - 1);
          if (error) throw error;

          const rows = (data ?? []) as unknown as Array<{
            quantity: number | null;
            unit: string | null;
            products: { farm_id: string | null; unit: string | null } | null;
          }>;

          for (const row of rows) {
            const farmId = row.products?.farm_id;
            if (!farmId) continue;
            const unit = row.products?.unit || row.unit || "";
            if (!/লিটার|litre|liter|লি/i.test(unit)) continue;
            byFarm.set(farmId, (byFarm.get(farmId) ?? 0) + (Number(row.quantity) || 0));
          }
          if (rows.length < PAGE) break;
          if (page === MAX_PAGES - 1) {
            console.warn("[farms/dairy] sold-today scan hit the page limit; total may be low");
          }
        }
        soldToday = Array.from(byFarm, ([farm_id, litres]) => ({ farm_id, litres }));
      } catch (problem) {
        // The board still works from the recorded daily_output numbers, but a
        // broken query must show up in the logs instead of hiding forever.
        const e = problem as { message?: string; code?: string; details?: string };
        console.error("[farms/dairy] sold-today query failed:", e.code ?? "", e.message ?? problem, e.details ?? "");
      }
    }

    const sold = new Map(soldToday.map((s) => [s.farm_id, s.litres]));

    const board = farms.map((farm) => {
      const out = (farm.daily_output ?? {}) as Record<string, number | string>;
      const litresToday = Number(out.litres_today ?? 0);
      const soldLitres = sold.get(farm.id) ?? Number(out.sold_today ?? 0);

      return {
        id: farm.id,
        slug: farm.slug,
        name_bn: farm.name_bn,
        district: farm.district,
        cover: farm.cover,
        owner_name_bn: farm.owner_name_bn,
        cows: Number(out.cows ?? 0),
        litres_today: litresToday,
        sold_today: Math.round(soldLitres * 10) / 10,
        remaining_today: Math.max(0, Math.round((litresToday - soldLitres) * 10) / 10),
        percent_sold: litresToday > 0 ? Math.min(100, Math.round((soldLitres / litresToday) * 100)) : 0,
        note_bn: String(out.note_bn ?? ""),
        online_cameras: farm.online_cameras ?? 0,
        camera_count: farm.camera_count ?? 0,
        updated_at: String(out.updated_at ?? new Date().toISOString()),
        certifications: farm.certifications ?? [],
      };
    });

    const totals = board.reduce(
      (acc, f) => ({
        cows: acc.cows + f.cows,
        litres_today: acc.litres_today + f.litres_today,
        sold_today: acc.sold_today + f.sold_today,
        remaining_today: acc.remaining_today + f.remaining_today,
      }),
      { cows: 0, litres_today: 0, sold_today: 0, remaining_today: 0 }
    );

    return ok({ farms: board, totals, generatedAt: new Date().toISOString() });
  } catch (error) {
    return handleError(error);
  }
}
