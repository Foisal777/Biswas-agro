import { db, isDbConfigured } from "@/lib/db";
import { PreOrderManager } from "@/components/admin/preorder-manager";
import type { PreOrder } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AdminPreOrdersPage() {
  let rows: PreOrder[] = [];

  if (isDbConfigured()) {
    try {
      const { data } = await db()
        .from("pre_orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);
      rows = (data ?? []) as unknown as PreOrder[];
    } catch {
      rows = [];
    }
  }

  return <PreOrderManager initial={rows} dbReady={isDbConfigured()} />;
}
