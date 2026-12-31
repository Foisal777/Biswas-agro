import { db, isDbConfigured } from "@/lib/db";
import { SellerReviewManager, type SellerRow } from "@/components/admin/seller-review-manager";
import { getSessionUser } from "@/lib/supabase/server";
import { getRoleOverrides } from "@/lib/role-access";
import { canReadSellerPrivate, redactSellerRows } from "@/lib/admin-sellers";

export const dynamic = "force-dynamic";

/* ==========================================================================
   /foisal/sellers — review seller applications
   --------------------------------------------------------------------------
   The rows are passed through untouched: an earlier version decorated each
   row with a display-only `contact` key, and the generic PATCH then sent that
   key to Supabase, so every approval failed with "column contact does not
   exist". Anything computed for display now lives inside the component.
   ========================================================================== */

export default async function AdminSellersPage() {
  let rows: SellerRow[] = [];
  let dbReady = isDbConfigured();

  if (isDbConfigured()) {
    try {
      const { data } = await db()
        .from("sellers")
        .select("*")
        .order("created_at", { ascending: false });
      rows = (data ?? []) as unknown as SellerRow[];
      /* NID and payout/bank details need sellers.approve or payouts.read —
         a default staff account only sees the shop (audit F3). */
      const user = await getSessionUser();
      const overrides = user && user.role !== "admin" ? await getRoleOverrides() : null;
      if (!canReadSellerPrivate(user, overrides)) {
        rows = redactSellerRows(rows as unknown as Record<string, unknown>[]) as unknown as SellerRow[];
      }
    } catch {
      dbReady = false;
    }
  }

  return <SellerReviewManager rows={rows} dbReady={dbReady} />;
}
