import { revalidatePath } from "next/cache";
import { invalidateCatalogue } from "@/lib/catalogue-cache";
import { db } from "@/lib/db";
import { canDeleteRecords, created, fail, handleError, ok, requirePermission } from "@/lib/api";
import { diffOf, recordAudit } from "@/lib/audit";
import { clientIp } from "@/lib/api";
import { productSchema } from "@/lib/validation";
import { isFallbackId } from "@/lib/fallback-catalog";

/* Demo catalogue rows (lib/fallback-catalog.ts) live in the bundle, not in the
   database: PATCH/DELETE on a "fallback-*" id cannot match any row. Explain
   that instead of letting PostgREST answer with PGRST116. */
const DEMO_ROW_MESSAGE =
  "এটি ডেমো পণ্য — আগে অ্যাডমিন প্যানেলের পণ্য পেজে “ডেমো ক্যাটালগ ডেটাবেসে আনুন” চাপুন।";

export const dynamic = "force-dynamic";

function refreshStorefront() {
  invalidateCatalogue();
  revalidatePath("/");
  revalidatePath("/products");
  revalidatePath("/products/[slug]", "page");
  revalidatePath("/categories/[slug]", "page");
  revalidatePath("/market/[slug]", "page");
  revalidatePath("/combos");
  revalidatePath("/combos/[slug]", "page");
  revalidatePath("/sitemap.xml");
}

function payload(input: ReturnType<typeof productSchema.parse>) {
  return {
    slug: input.slug,
    category_id: input.category_id,
    name_bn: input.name_bn,
    name_en: input.name_en,
    description_bn: input.description_bn || null,
    unit: input.unit,
    unit_en: input.unit_en || "kg",
    price: input.price,
    compare_price: input.compare_price ?? null,
    stock: input.stock,
    image: input.image || null,
    farm_source_bn: input.farm_source_bn || null,
    harvest_date: input.harvest_date || null,
    badge_bn: input.badge_bn || null,
    is_featured: input.is_featured,
    is_active: input.is_active,
    is_preorder: input.is_preorder,
    preorder_note_bn: input.preorder_note_bn || null,
    preorder_available_from: input.preorder_available_from || null,
  };
}

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("products.write");
    const data = productSchema.parse(await req.json());

    const { data: product, error } = await db().from("products").insert(payload(data)).select().single();
    if (error) throw error;

    await recordAudit({
      actor,
      action: "create",
      entity: "products",
      entityId: (product as { id?: string })?.id ?? null,
      diff: diffOf(null, payload(data)),
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    refreshStorefront();
    return created(product);
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401) return fail("অনুমতি নেই", 401);
    if (status === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("products.write");
    const body = await req.json();
    /* Check the demo id BEFORE schema validation: `productSchema` demands a
       UUID, so a "fallback-*" id was rejected as "Invalid uuid" — technically
       true, but it hides the real reason and the fix (import the demo rows). */
    if (isFallbackId((body as { id?: unknown }).id as string | undefined)) {
      return fail(DEMO_ROW_MESSAGE, 409);
    }
    const data = productSchema.parse(body);
    if (!data.id) return fail("পণ্যের আইডি দিন", 422);
    const { data: before } = await db().from("products").select("*").eq("id", data.id).maybeSingle();

    const { data: product, error } = await db()
      .from("products")
      .update(payload(data))
      .eq("id", data.id)
      .select()
      .single();

    if (error) throw error;

    await recordAudit({
      actor,
      action: "update",
      entity: "products",
      entityId: data.id,
      diff: diffOf(before as Record<string, unknown> | null, payload(data)),
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    refreshStorefront();
    return ok(product);
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401) return fail("অনুমতি নেই", 401);
    if (status === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("products.write");
    if (!(await canDeleteRecords(actor))) {
      return fail("পণ্য মুছে ফেলার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }

    const searchParams = new URL(req.url).searchParams;

    /* Bulk purge for already-deactivated (`is_active = false`) products so the
       owner can clean up previously soft-deleted rows in one click. */
    if (searchParams.get("inactive") === "true") {
      const { data: removed, error } = await db()
        .from("products")
        .delete()
        .eq("is_active", false)
        .select("id, slug");
      if (error) throw error;

      const count = removed?.length ?? 0;
      await recordAudit({
        actor,
        action: "delete",
        entity: "products",
        entityId: null,
        diff: {
          bulk_inactive_deleted: {
            from: count,
            to: 0,
            slugs: (removed ?? []).map((r) => r.slug),
          },
        },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      });

      refreshStorefront();
      return ok({ deletedCount: count });
    }

    const id = searchParams.get("id");
    if (!id) return fail("পণ্যের আইডি দিন", 422);
    if (isFallbackId(id)) return fail(DEMO_ROW_MESSAGE, 409);

    const { data: before } = await db().from("products").select("*").eq("id", id).maybeSingle();
    if (!before) return fail("পণ্য পাওয়া যায়নি", 404);

    /* Real permanent delete. All referencing FKs on public.products are either
       ON DELETE SET NULL (order_items, complaints, pre_orders) or CASCADE
       (cart/wishlist/product_images/reviews/combo_items/site_presence), so
       past order records remain intact. Admins who only want to hide a product
       temporarily can uncheck "সক্রিয়" inside the Edit modal. */
    const { error } = await db().from("products").delete().eq("id", id);
    if (error) throw error;

    await recordAudit({
      actor,
      action: "delete",
      entity: "products",
      entityId: id,
      diff: { deleted: { from: before, to: null } },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    refreshStorefront();
    return ok({ id, deleted: true });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401) return fail("অনুমতি নেই", 401);
    if (status === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}
