import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { TablesInsert, TablesUpdate } from "@/lib/database.types";
import { created, fail, handleError, limitGuard, ok, requireUser } from "@/lib/api";
import { sellerFarmSchema } from "@/lib/validation";
import { getSellerByUser } from "@/lib/sellers";
import { listSellerFarms } from "@/lib/seller-farm";
import { slugifyAscii } from "@/lib/format";
import { notifyAdmins } from "@/lib/notify";
import { ADMIN_BASE } from "@/lib/paths";
import { STORAGE_BUCKETS } from "@/lib/storage-buckets";
import { isAllowedImage } from "@/lib/storage-url";

/** Farm covers come from /api/upload: the farm manager uses product-images,
    the store banner (mirrored onto the primary farm) uses farm-images. */
const COVER_BUCKETS = [STORAGE_BUCKETS.PRODUCT_IMAGES, STORAGE_BUCKETS.FARM_IMAGES] as const;
const BAD_COVER = "কভার ছবির লিংক সঠিক নয় — ছবিটি আবার আপলোড করুন";

export const dynamic = "force-dynamic";

/**
 * Seller multi-farm management.
 * - GET   /api/sellers/farms → all farms owned by this seller (active & pending)
 * - POST  /api/sellers/farms → apply to register an additional farm (`is_active: false`
 *                              until an admin reviews & activates it in /foisal/farms)
 * - PATCH /api/sellers/farms → update details of one of the seller's own farms
 *                              (never allows modifying `is_active`, `is_premium`, or `owner_user_id`)
 */

function refreshFarms() {
  try {
    revalidatePath("/farm");
    revalidatePath("/live/farms");
    revalidatePath("/live/farms/[slug]", "page");
    revalidatePath("/sitemap.xml");
  } catch {
    /* ignore outside request context */
  }
}

async function requireApprovedSeller() {
  const user = await requireUser();
  const seller = await getSellerByUser(user.id);
  if (!seller) {
    const err = new Error("SELLER_REQUIRED") as Error & { status?: number };
    err.status = 403;
    throw err;
  }
  if (seller.status !== "approved") {
    const err = new Error("SELLER_NOT_APPROVED") as Error & { status?: number };
    err.status = 403;
    throw err;
  }
  return { user, seller };
}

export async function GET() {
  try {
    const user = await requireUser();
    const seller = await getSellerByUser(user.id);
    if (!seller) return fail("সেলার অ্যাকাউন্ট প্রয়োজন", 403);
    const farms = await listSellerFarms(seller);
    return ok(farms);
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    const guard = limitGuard(req, "seller-farm", 10, 60 * 60_000);
    if (guard) return guard;

    const { user, seller } = await requireApprovedSeller();
    const data = sellerFarmSchema.parse(await req.json());
    if (data.cover && !isAllowedImage(data.cover, COVER_BUCKETS)) return fail(BAD_COVER, 422);
    const client = db();

    const base = slugifyAscii(data.name_en || data.name_bn, "farm");
    let createdFarm = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const suffix = Math.random().toString(36).slice(2, 8);
      const payload: TablesInsert<"farms"> = {
        slug: `${base}-${suffix}`.slice(0, 60),
        name_bn: data.name_bn,
        name_en: data.name_en || null,
        type: data.type,
        owner_user_id: user.id,
        owner_name_bn: data.owner_name_bn,
        owner_phone: data.owner_phone,
        division: data.division,
        district: data.district,
        upazila: data.upazila || null,
        address_bn: data.address_bn,
        description_bn: data.description_bn || null,
        established_year: data.established_year ?? null,
        cover: data.cover || null,
        images: data.cover ? [data.cover] : [],
        // Extra farms wait for admin review before appearing publicly on /farm & /live/farms.
        is_active: false,
        is_premium: false,
        sort_order: 100,
      };
      const { data: row, error } = await client.from("farms").insert(payload).select().single();
      if (error) {
        if (error.code === "23505" && attempt === 0) continue;
        throw error;
      }
      createdFarm = row;
      break;
    }

    if (!createdFarm) return fail("খামার নিবন্ধন করা যায়নি", 500);

    // If this seller somehow had no primary farm linked yet, link it.
    if (!seller.farm_id) {
      await client.from("sellers").update({ farm_id: createdFarm.id }).eq("id", seller.id);
    }

    refreshFarms();

    await notifyAdmins({
      kind: "seller",
      title: "নতুন খামার নিবন্ধনের আবেদন",
      body: `${data.name_bn} · ${data.district} (${seller.name_bn})`,
      link: `${ADMIN_BASE}/farms`,
    }).catch(() => undefined);

    return created(createdFarm);
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if ((error as { message?: string }).message === "SELLER_NOT_APPROVED") {
      return fail("আপনার সেলার অ্যাকাউন্ট এখনো অনুমোদিত নয়", 403);
    }
    if (code === 403) return fail("সেলার অ্যাকাউন্ট প্রয়োজন", 403);
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, seller } = await requireApprovedSeller();
    const body = await req.json();
    const data = sellerFarmSchema.parse(body);
    if (!data.id) return fail("খামারের আইডি দিন", 422);

    const client = db();
    const { data: existing } = await client
      .from("farms")
      .select("id, owner_user_id, cover")
      .eq("id", data.id)
      .maybeSingle();

    const ownsFarm =
      existing && (existing.owner_user_id === user.id || existing.id === seller.farm_id);
    if (!ownsFarm) return fail("খামার পাওয়া যায়নি", 404);
    // An unchanged cover (possibly set by an admin) may be re-sent as is.
    if (data.cover && !isAllowedImage(data.cover, COVER_BUCKETS, [existing?.cover])) {
      return fail(BAD_COVER, 422);
    }

    const patch: TablesUpdate<"farms"> = {
      name_bn: data.name_bn,
      name_en: data.name_en || null,
      type: data.type,
      owner_name_bn: data.owner_name_bn,
      owner_phone: data.owner_phone,
      division: data.division,
      district: data.district,
      upazila: data.upazila || null,
      address_bn: data.address_bn,
      description_bn: data.description_bn || null,
      established_year: data.established_year ?? null,
      cover: data.cover || null,
    };

    const { data: updated, error } = await client
      .from("farms")
      .update(patch)
      .eq("id", data.id)
      .select()
      .single();

    if (error) throw error;
    refreshFarms();
    return ok(updated);
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    if ((error as { message?: string }).message === "SELLER_NOT_APPROVED") {
      return fail("আপনার সেলার অ্যাকাউন্ট এখনো অনুমোদিত নয়", 403);
    }
    if (code === 403) return fail("সেলার অ্যাকাউন্ট প্রয়োজন", 403);
    return handleError(error);
  }
}
