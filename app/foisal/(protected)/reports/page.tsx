import { db, isDbConfigured } from "@/lib/db";
import { ReportsView } from "@/components/admin/reports-view";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  subtotal?: number | null;
  delivery_charge?: number | null;
  discount?: number | null;
  wallet_used?: number | null;
  total: number;
  status: string;
  payment_status?: string | null;
  payment_method?: string | null;
  created_at: string;
};

async function loadOrders(days: number): Promise<Row[]> {
  if (!isDbConfigured()) return [];
  try {
    const since = new Date();
    since.setDate(since.getDate() - days);
    const { data } = await db()
      .from("orders")
      .select("id, subtotal, delivery_charge, discount, wallet_used, total, status, payment_status, payment_method, created_at")
      .gte("created_at", since.toISOString())
      .order("created_at", { ascending: true });
    return (data ?? []) as Row[];
  } catch {
    return [];
  }
}

export default async function ReportsPage() {
  const orders = await loadOrders(90);
  return <ReportsView orders={orders} dbReady={isDbConfigured()} />;
}
