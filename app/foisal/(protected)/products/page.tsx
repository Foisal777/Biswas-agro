import { db, isDbConfigured } from "@/lib/db";
import { getCategories, getProducts } from "@/lib/data";
import { ProductManager, type FarmRef, type SellerRef } from "@/components/admin/product-manager";

export const dynamic = "force-dynamic";

/**
 * /foisal/products — সাধারণ পণ্য ব্যবস্থাপনা (is_preorder = false only).
 * Pre-order products live separately under /foisal/pre-orders?tab=products.
 */
export default async function AdminProductsPage() {
  const [categories, products] = await Promise.all([
    getCategories(false),
    getProducts({ excludePreorder: true }),
  ]);

  const dbReady = isDbConfigured();
  let initial = products;
  let stored = 0;
  let sellers: SellerRef[] = [];
  let farms: FarmRef[] = [];

  if (dbReady) {
    try {
      const [prodRes, sellerRes, farmRes] = await Promise.all([
        db()
          .from("products")
          .select("*", { count: "exact" })
          .eq("is_preorder", false)
          .order("created_at", { ascending: false }),
        db().from("sellers").select("id, name_bn, farm_id, status").order("name_bn"),
        db().from("farms").select("id, name_bn").order("name_bn"),
      ]);
      if (!prodRes.error) {
        stored = prodRes.count ?? prodRes.data?.length ?? 0;
        initial = prodRes.data ?? [];
      }
      if (!sellerRes.error) sellers = (sellerRes.data ?? []) as SellerRef[];
      if (!farmRes.error) farms = (farmRes.data ?? []) as FarmRef[];
    } catch {
      /* fall back to the active catalogue */
    }
  }

  return (
    <ProductManager
      mode="regular"
      initial={initial}
      categories={categories.map((c) => ({ id: c.id, name_bn: c.name_bn }))}
      sellers={sellers}
      farms={farms}
      dbReady={dbReady}
      stored={stored}
    />
  );
}
