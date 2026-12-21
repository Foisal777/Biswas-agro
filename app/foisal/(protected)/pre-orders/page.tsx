import { db, isDbConfigured } from "@/lib/db";
import { listAllMethods } from "@/lib/payment-methods";
import { defaultPaymentSettings, getPaymentSettings } from "@/lib/site-settings";
import { PreOrderManager } from "@/components/admin/preorder-manager";
import type { PreOrder } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AdminPreOrdersPage() {
  let rows: PreOrder[] = [];
  let methodNames: Record<string, string> = {};
  let maxRejectAttempts = defaultPaymentSettings.max_reject_attempts;

  if (isDbConfigured()) {
    try {
      const [{ data }, methods, paySettings] = await Promise.all([
        db().from("pre_orders").select("*").order("created_at", { ascending: false }).limit(300),
        listAllMethods().catch(() => []),
        getPaymentSettings().catch(() => defaultPaymentSettings),
      ]);
      rows = (data ?? []) as unknown as PreOrder[];
      methodNames = Object.fromEntries(methods.map((m) => [m.code, m.name_bn]));
      maxRejectAttempts = paySettings.max_reject_attempts;
    } catch {
      rows = [];
    }
  }

  return (
    <PreOrderManager
      initial={rows}
      dbReady={isDbConfigured()}
      paymentMethodNames={methodNames}
      maxRejectAttempts={maxRejectAttempts}
    />
  );
}
