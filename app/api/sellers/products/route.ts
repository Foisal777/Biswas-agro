import { revalidatePath } from "next/cache";
import { invalidateCatalogue } from "@/lib/catalogue-cache";
import { db } from "@/lib/db";
import type { TablesInsert, TablesUpdate } from "@/lib/database.types";
import { created, fail, handleError, limitGuard, ok, requireUser } from "@/lib/api";
import { sellerProductPatchSchema, sellerProductSchema } from "@/lib/validation";
import { getSellerByUser, getSellerSettings } from "@/lib/sellers";
import { notifyAdmins } from "@/lib/notify";
import { ADMIN_BASE } from "@/lib/paths";
import { STORAGE_BUCKETS } from "@/lib/storage-buckets";
import { isAllowedImage } from "@/lib/storage-url";

export const dynamic = "force-dynamic";

/**
 * Seller product CRUD — full field parity with the admin product editor,
 * scoped strictly to the logged-in seller's own products and farms.
 * Sellers cannot set `is_featured` (that remains an admin editorial decision).
 */

function refreshStorefront(sellerSlug?: string) {
  try {
    invalidateCatalogue();
    revalidatePath("/");
    revalidatePath("/products");
    revalidatePath("/products/[slug]", "page");
    revalidatePath("/categories/[slug]", "page");
    if (sellerSlug) revalidatePath(`/market/${sellerSlug}`);
    revalidatePath("/sitemap.xml");
  } catch {
    /* outside a request context — nothing to purge */
  }
}

async function requireSeller() {
  const user = await requireUser();
  const seller = await getSellerByUser(user.id);
  if (!seller) {
    const err = new Error("SELLER_REQUIRED") as Error & { status?: number };
    err.status = 403;
    throw err;
  }
  return { user, seller };
}

async function requireApprovedSeller() {
  const { user, seller } = await requireSeller();
  if (seller.status !== "approved") {
    const err = new Error("SELLER_NOT_APPROVED") as Error & { status?: number };
    err.status = 403;
    throw err;
  }
  return { user, seller };
}

/** Verify a requested `farm_id` belongs to this seller and return its name_bn. */
async function resolveOwnedFarm(
  client: ReturnType<typeof db>,
  userId: string,
  primaryFarmId: string | null,
  requestedFarmId?: string | null
): Promise<{ id: string; name_bn: string } | null> {
  const candidate = requestedFarmId || primaryFarmId;
  if (!candidate) return null;

  const { data: farm } = await client
    .from("farms")
    .select("id, name_bn, owner_user_id")
    .eq("id", candidate)
    .maybeSingle();

  if (!farm) return null;
  if (farm.owner_user_id === userId || farm.id === primaryFarmId) {
    return { id: farm.id, name_bn: farm.name_bn };
  }
  return null;
}

export async function GET() {
  try {
    const { seller } = await requireSeller();
    const { data, error } = await db()
      .from("products")
      .select("*")
      .eq("seller_id", seller.id)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if (code === 403) return fail("সেলার অ্যাকাউন্ট প্রয়োজন", 403);
    return handleError(error);
  }
}

const PRODUCT_BUCKETS = [STORAGE_BUCKETS.PRODUCT_IMAGES] as const;
const BAD_IMAGE = "ছবির লিংক সঠিক নয় — ছবিটি আবার আপলোড করুন";

/** Every non-empty image must be our own product-images URL (or one already on the row). */
function imagesAllowed(
  values: readonly (string | null | undefined)[],
  keep: readonly (string | null | undefined)[] = []
): boolean {
  return values.every((value) => !value || isAllowedImage(value, PRODUCT_BUCKETS, keep));
}

/** Fields a customer sees; changing any of them re-opens moderation. */
const PUBLIC_FIELDS = ["name_bn", "name_en", "description_bn", "price", "compare_price", "image", "images"] as const;

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "product"}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function POST(req: Request) {
  try {
    const guard = limitGuard(req, "seller-product", 20, 60_000);
    if (guard) return guard;

    const { user, seller } = await requireSeller();
    if (seller.status !== "approved") return fail("আপনার সেলার অ্যাকাউন্ট এখনো অনুমোদিত নয়", 403);

    const data = sellerProductSchema.parse(await req.json());
    if (!imagesAllowed([data.image, ...(data.images ?? [])])) return fail(BAD_IMAGE, 422);
    const client = db();
    const settings = await getSellerSettings();

    // Never trust a foreign farm_id from the browser.
    if (data.farm_id) {
      const owned = await resolveOwnedFarm(client, user.id, seller.farm_id, data.farm_id);
      if (!owned) return fail("নির্বাচিত খামারটি আপনার অ্যাকাউন্টের সাথে যুক্ত নয়", 403);
    }
    const farm = await resolveOwnedFarm(client, user.id, seller.farm_id, data.farm_id || null);

    const customSlug = data.slug?.trim() ? data.slug.trim().toLowerCase() : "";
    const slug = customSlug || slugify(data.name_en);

    const payload: TablesInsert<"products"> = {
      seller_id: seller.id,
      farm_id: farm?.id ?? null,
      farm_source_bn: data.farm_source_bn?.trim() || farm?.name_bn || seller.name_bn || null,
      category_id: data.category_id,
      slug,
      name_bn: data.name_bn,
      name_en: data.name_en,
      description_bn: data.description_bn || null,
      unit: data.unit,
      unit_en: data.unit_en || "kg",
      price: data.price,
      compare_price: data.compare_price ?? null,
      stock: data.stock,
      image: data.images?.[0] ?? data.image ?? null,
      images: data.images?.length ? data.images : data.image ? [data.image] : [],
      weight_grams: data.weight_grams ?? null,
      harvest_date: data.harvest_date || null,
      badge_bn: data.badge_bn || null,
      is_active: data.is_active ?? true,
      is_featured: false,
      is_preorder: Boolean(data.is_preorder),
      preorder_note_bn: data.preorder_note_bn || null,
      preorder_available_from: data.preorder_available_from || null,
      approval_status: settings.auto_approve_products ? "approved" : "pending",
      rejection_reason: null,
    };

    const { data: product, error } = await client.from("products").insert(payload).select().single();
    if (error) throw error;

    refreshStorefront(seller.slug);

    await notifyAdmins({
      kind: "product",
      title: settings.auto_approve_products
        ? "নতুন পণ্য যোগ হয়েছে (স্বয়ংক্রিয় অনুমোদিত)"
        : "নতুন পণ্য অনুমোদনের অপেক্ষায়",
      body: `${data.name_bn} · ${seller.name_bn}`,
      link: `${ADMIN_BASE}/products`,
    }).catch(() => undefined);

    return created({
      product,
      note: settings.auto_approve_products
        ? "পণ্যটি এখনই স্টোরে দেখা যাচ্ছে"
        : "পণ্যটি অ্যাডমিন অনুমোদনের অপেক্ষায় আছে",
      submittedBy: user.id,
    });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if ((error as { message?: string }).message === "SELLER_NOT_APPROVED") {
      return fail("আপনার সেলার অ্যাকাউন্ট এখনো অনুমোদিত নয় — পণ্য বদলানো যাবে না", 403);
    }
    if (code === 403) return fail("সেলার অ্যাকাউন্ট প্রয়োজন", 403);
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, seller } = await requireApprovedSeller();
    const body = await req.json();
    /* The PATCH shape, not `sellerProductSchema.partial()`: in Zod 4 a
       `.default()` survives `.partial()`, so changing only the price also
       sent unit="কেজি" and unit_en="kg" and silently rewrote a product sold
       by the litre or the dozen. */
    const data = sellerProductPatchSchema.parse(body);
    const id = String(body.id ?? "");
    if (!id) return fail("পণ্যের আইডি দিন", 422);

    const client = db();
    const { data: existing } = await client
      .from("products")
      .select("id, seller_id, approval_status, name_bn, name_en, description_bn, price, compare_price, image, images")
      .eq("id", id)
      .maybeSingle();

    if (!existing || existing.seller_id !== seller.id) return fail("পণ্য পাওয়া যায়নি", 404);

    const keepImages = [existing.image, ...((existing.images as string[] | null) ?? [])];
    if (!imagesAllowed([data.image, ...(data.images ?? [])], keepImages)) return fail(BAD_IMAGE, 422);

    const patch: Record<string, unknown> = {};
    for (const key of [
      "category_id",
      "name_bn",
      "name_en",
      "description_bn",
      "unit",
      "unit_en",
      "price",
      "compare_price",
      "stock",
      "image",
      "weight_grams",
      "is_preorder",
    ] as const) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    if (data.slug !== undefined && data.slug.trim()) {
      patch.slug = data.slug.trim().toLowerCase();
    }
    if (data.farm_id !== undefined) {
      if (data.farm_id) {
        const owned = await resolveOwnedFarm(client, user.id, seller.farm_id, data.farm_id);
        if (!owned) return fail("নির্বাচিত খামারটি আপনার অ্যাকাউন্টের সাথে যুক্ত নয়", 403);
        patch.farm_id = owned.id;
        if (data.farm_source_bn === undefined) patch.farm_source_bn = owned.name_bn;
      } else {
        patch.farm_id = null;
      }
    }
    if (data.farm_source_bn !== undefined) {
      patch.farm_source_bn = data.farm_source_bn || null;
    }
    if (data.harvest_date !== undefined) {
      patch.harvest_date = data.harvest_date || null;
    }
    if (data.badge_bn !== undefined) {
      patch.badge_bn = data.badge_bn || null;
    }
    if (data.preorder_note_bn !== undefined) {
      patch.preorder_note_bn = data.preorder_note_bn || null;
    }
    if (data.preorder_available_from !== undefined) {
      patch.preorder_available_from = data.preorder_available_from || null;
    }
    if (typeof body.is_active === "boolean") patch.is_active = body.is_active;

    if (data.images !== undefined) {
      patch.images = data.images;
      patch.image = data.images[0] ?? null;
    } else if (data.image !== undefined) {
      const rest = ((existing.images as string[] | null) ?? [])
        .filter((src) => src !== existing.image)
        .slice(0, 5);
      patch.images = data.image ? [data.image, ...rest] : rest;
    }

    /* A body that carried only an id (or an empty image list) leaves nothing
       to update; PostgREST would answer an empty UPDATE with a 400. */
    if (Object.keys(patch).length === 0) {
      const { data: current, error: currentError } = await client
        .from("products")
        .select("*")
        .eq("id", id)
        .single();
      if (currentError) throw currentError;
      return ok(current);
    }

    /* Moderation (site_settings.seller.auto_approve_products = false): an
       approved product whose public content changed goes back to review, so
       approval cannot be used to publish something else afterwards. */
    const settings = await getSellerSettings();
    const publicChanged = PUBLIC_FIELDS.some(
      (key) =>
        key in patch &&
        JSON.stringify(patch[key] ?? null) !== JSON.stringify((existing as Record<string, unknown>)[key] ?? null)
    );
    const sentToReview =
      !settings.auto_approve_products && existing.approval_status === "approved" && publicChanged;
    if (sentToReview) {
      patch.approval_status = "pending";
      patch.rejection_reason = null;
    }

    const { data: product, error } = await client
      .from("products")
      .update(patch as TablesUpdate<"products">)
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    refreshStorefront(seller.slug);

    if (sentToReview) {
      await notifyAdmins({
        kind: "product",
        title: "সম্পাদিত পণ্য পুনরায় অনুমোদনের অপেক্ষায়",
        body: `${product.name_bn} · ${seller.name_bn}`,
        link: `${ADMIN_BASE}/products`,
      }).catch(() => undefined);
    }

    return ok(product);
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if ((error as { message?: string }).message === "SELLER_NOT_APPROVED") {
      return fail("আপনার সেলার অ্যাকাউন্ট এখনো অনুমোদিত নয় — পণ্য বদলানো যাবে না", 403);
    }
    if (code === 403) return fail("সেলার অ্যাকাউন্ট প্রয়োজন", 403);
    return handleError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const { seller } = await requireApprovedSeller();
    const { id } = await req.json();
    if (!id) return fail("আইডি দিন", 422);

    const { error } = await db().from("products").delete().eq("id", id).eq("seller_id", seller.id);
    if (error) throw error;
    refreshStorefront(seller.slug);
    return ok({ deleted: true });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if ((error as { message?: string }).message === "SELLER_NOT_APPROVED") {
      return fail("আপনার সেলার অ্যাকাউন্ট এখনো অনুমোদিত নয় — পণ্য বদলানো যাবে না", 403);
    }
    if (code === 403) return fail("সেলার অ্যাকাউন্ট প্রয়োজন", 403);
    return handleError(error);
  }
}
