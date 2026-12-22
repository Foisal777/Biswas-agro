import { db, isDbConfigured } from "@/lib/db";
import { getCategories } from "@/lib/data";
import { listAllMethods } from "@/lib/payment-methods";
import { defaultPaymentSettings, getPaymentSettings } from "@/lib/site-settings";
import { PreOrderManager } from "@/components/admin/preorder-manager";
import { PreOrderSectionTabs } from "@/components/admin/preorder-section-tabs";
import { ProductManager, type FarmRef, type SellerRef } from "@/components/admin/product-manager";
import type { PreOrder, Product } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AdminPreOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const activeTab: "orders" | "products" = sp.tab === "products" ? "products" : "orders";

  let rows: PreOrder[] = [];
  let preorderProducts: Product[] = [];
  let methodNames: Record<string, string> = {};
  let maxRejectAttempts = defaultPaymentSettings.max_reject_attempts;
  let sellers: SellerRef[] = [];
  let farms: FarmRef[] = [];

  const [categories] = await Promise.all([getCategories(false).catch(() => [])]);

  if (isDbConfigured()) {
    try {
      const [orderRes, prodRes, sellerRes, farmRes, methods, paySettings] = await Promise.all([
        db().from("pre_orders").select("*").order("created_at", { ascending: false }).limit(300),
        db().from("products").select("*").eq("is_preorder", true).order("created_at", { ascending: false }),
        db().from("sellers").select("id, name_bn, farm_id, status").order("name_bn"),
        db().from("farms").select("id, name_bn").order("name_bn"),
        listAllMethods().catch(() => []),
        getPaymentSettings().catch(() => defaultPaymentSettings),
      ]);
      rows = (orderRes.data ?? []) as unknown as PreOrder[];
      preorderProducts = (prodRes.data ?? []) as Product[];
      if (!sellerRes.error) sellers = (sellerRes.data ?? []) as SellerRef[];
      if (!farmRes.error) farms = (farmRes.data ?? []) as FarmRef[];
      methodNames = Object.fromEntries(methods.map((m) => [m.code, m.name_bn]));
      maxRejectAttempts = paySettings.max_reject_attempts;
    } catch {
      rows = [];
      preorderProducts = [];
    }
  }

  return (
    <div>
      <PreOrderSectionTabs
        activeTab={activeTab}
        ordersCount={rows.length}
        productsCount={preorderProducts.length}
      />

      {activeTab === "products" ? (
        <ProductManager
          mode="preorder"
          initial={preorderProducts}
          categories={categories.map((c) => ({ id: c.id, name_bn: c.name_bn }))}
          sellers={sellers}
          farms={farms}
          dbReady={isDbConfigured()}
          stored={preorderProducts.length}
        />
      ) : (
        <PreOrderManager
          initial={rows}
          dbReady={isDbConfigured()}
          paymentMethodNames={methodNames}
          maxRejectAttempts={maxRejectAttempts}
        />
      )}
    </div>
  );
}
