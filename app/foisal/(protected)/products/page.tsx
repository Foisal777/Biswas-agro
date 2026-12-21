import { db, isDbConfigured } from "@/lib/db";
import { getCategories, getProducts } from "@/lib/data";
import { ProductManager } from "@/components/admin/product-manager";

export const dynamic = "force-dynamic";

/**
 * /foisal/products — পণ্য ব্যবস্থাপনা
 *
 * `stored` is the number of REAL rows in public.products. When it is 0 the list
 * below is the built-in demo catalogue (lib/fallback-catalog.ts): those rows
 * live in the bundle, not in the database, so they cannot be updated. The
 * manager uses this number to offer a one-click "ডেমো ক্যাটালগ ডেটাবেসে আনুন"
 * button (POST /api/foisal/products/import-demo) instead of letting the owner
 * edit a row that does not exist.
 */
export default async function AdminProductsPage() {
  const [categories, products] = await Promise.all([getCategories(false), getProducts({})]);

  const dbReady = isDbConfigured();
  let initial = products;
  let stored = 0;

  // Admin needs inactive products too — read directly when the DB is available.
  // When the DB query succeeds with 0 rows, keep `initial = []` so deleting the
  // last real product never resurrects the built-in demo catalogue.
  if (dbReady) {
    try {
      const { data, count, error } = await db()
        .from("products")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false });
      if (!error) {
        stored = count ?? data?.length ?? 0;
        initial = data ?? [];
      }
    } catch {
      /* fall back to the active catalogue */
    }
  }

  return (
    <ProductManager
      initial={initial}
      categories={categories.map((c) => ({ id: c.id, name_bn: c.name_bn }))}
      dbReady={dbReady}
      stored={stored}
    />
  );
}
