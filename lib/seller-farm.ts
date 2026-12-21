import { db, isDbConfigured } from "./db";
import type { TablesInsert } from "./database.types";
import type { FarmType, Seller } from "./types";
import { slugifyAscii, toBn } from "./format";

/* ==========================================================================
   Seller → farm onboarding & multi-farm management
   --------------------------------------------------------------------------
   A seller's public life happens on `farms`: the "আমাদের খামার" strip (/farm),
   the live-camera directory (/live/farms) and the store page all read it, and
   cameras hang off a farm, not a seller.

   - ensureSellerFarm() idempotently links or creates the seller's primary farm
     using every field the seller submitted on /seller/apply (owner name,
     phone, type, upazila, address, description, established year) so admins
     do not have to re-type farm details in /foisal/farms.
   - listSellerFarms() returns every farm owned by this seller (primary + any
     extra farms registered from /seller dashboard).
   - provisionRequestCameras() turns "ইনস্টল সম্পন্ন" on a camera request into
     real `cameras` rows.
   ========================================================================== */

export type SellerFarmLink = { id: string; slug: string; name_bn: string };

export type SellerFarmRow = {
  id: string;
  slug: string;
  name_bn: string;
  name_en: string | null;
  type: FarmType;
  owner_name_bn: string | null;
  owner_phone: string | null;
  division: string;
  district: string;
  upazila: string | null;
  address_bn: string | null;
  description_bn: string | null;
  established_year: number | null;
  cover: string | null;
  is_active: boolean;
  is_premium: boolean;
  created_at: string;
};

export type FarmSeedOverrides = {
  name_en?: string | null;
  type?: FarmType;
  owner_name_bn?: string | null;
  owner_phone?: string | null;
  upazila?: string | null;
  description_bn?: string | null;
  established_year?: number | null;
};

const SELLER_FARM_COLS =
  "id, slug, name_bn, name_en, type, owner_name_bn, owner_phone, division, district, upazila, address_bn, description_bn, established_year, cover, is_active, is_premium, created_at" as const;

/** The apply form's product-type ids → the farm_type enum. Unknown → vegetables. */
const FARM_TYPE_BY_PRODUCT: Record<string, FarmType> = {
  vegetables: "vegetables",
  fruits: "fruits",
  dairy: "dairy",
  poultry: "poultry",
  fish: "fish",
  rice: "vegetables",
  honey: "fruits",
  spices: "vegetables",
  agri: "vegetables",
};

export function farmTypeFor(productTypes: string[] | null | undefined): FarmType {
  for (const t of productTypes ?? []) {
    const hit = FARM_TYPE_BY_PRODUCT[String(t).toLowerCase()];
    if (hit) return hit;
  }
  return "vegetables";
}

/** Camera zone that fits the farm — matches the admin Cameras panel's options. */
const ZONE_BY_FARM_TYPE: Record<FarmType, string> = {
  dairy: "গোয়ালঘর",
  poultry: "মুরগিঘর",
  fish: "পুকুর",
  vegetables: "জমি",
  fruits: "জমি",
};

function randomSuffix(len = 6): string {
  return Math.random().toString(36).slice(2, 2 + len);
}

/** Returns all farms owned by this seller (primary linked farm + additional farms). */
export async function listSellerFarms(seller: Pick<Seller, "user_id" | "farm_id">): Promise<SellerFarmRow[]> {
  if (!isDbConfigured()) return [];
  const client = db();
  const filters: string[] = [];
  if (seller.user_id) filters.push(`owner_user_id.eq.${seller.user_id}`);
  if (seller.farm_id) filters.push(`id.eq.${seller.farm_id}`);
  if (!filters.length) return [];

  const { data, error } = await client
    .from("farms")
    .select(SELLER_FARM_COLS)
    .or(filters.join(","))
    .order("created_at", { ascending: true });

  if (error) {
    console.warn("[seller-farm] listSellerFarms failed:", error.message);
    return [];
  }
  return (data ?? []) as unknown as SellerFarmRow[];
}

/**
 * Make sure `seller` has a farm row and `sellers.farm_id` points at it.
 * Never throws for a missing row; a DB error propagates so the caller can
 * decide whether it is fatal (approval must not fail because of it).
 */
export async function ensureSellerFarm(
  seller: Seller,
  opts: { requireApproved?: boolean; seed?: FarmSeedOverrides; activateExisting?: boolean } = {}
): Promise<SellerFarmLink | null> {
  if (!isDbConfigured()) return null;
  const requireApproved = opts.requireApproved ?? true;
  if (requireApproved && seller.status !== "approved") return null;

  const client = db();

  // 1. already linked → hand it back (optionally activating when a seller is newly approved).
  if (seller.farm_id) {
    const { data, error } = await client
      .from("farms")
      .select("id, slug, name_bn, is_active")
      .eq("id", seller.farm_id)
      .maybeSingle();
    if (error) throw error;
    if (data) {
      if (opts.activateExisting && seller.status === "approved" && !data.is_active) {
        await client.from("farms").update({ is_active: true }).eq("id", data.id);
      }
      if (opts.seed) {
        const patch: Partial<TablesInsert<"farms">> = {
          name_bn: seller.name_bn,
          division: seller.division || "ঢাকা",
          district: seller.district || "ঢাকা",
          address_bn: seller.farm_address_bn ?? null,
        };
        if (opts.seed.name_en !== undefined) patch.name_en = opts.seed.name_en || null;
        if (opts.seed.type !== undefined) patch.type = opts.seed.type;
        if (opts.seed.owner_name_bn !== undefined) patch.owner_name_bn = opts.seed.owner_name_bn || seller.name_bn;
        if (opts.seed.owner_phone !== undefined) patch.owner_phone = opts.seed.owner_phone || seller.phone || null;
        if (opts.seed.upazila !== undefined) patch.upazila = opts.seed.upazila || null;
        if (opts.seed.description_bn !== undefined) patch.description_bn = opts.seed.description_bn || null;
        if (opts.seed.established_year !== undefined) patch.established_year = opts.seed.established_year ?? null;
        await client.from("farms").update(patch).eq("id", data.id);
      }
      return { id: data.id, slug: data.slug, name_bn: data.name_bn };
    }
  }

  // 2. a farm this user already owns → relink instead of making a twin
  if (seller.user_id) {
    const { data: owned, error } = await client
      .from("farms")
      .select("id, slug, name_bn, is_active")
      .eq("owner_user_id", seller.user_id)
      .order("created_at")
      .limit(1);
    if (error) throw error;
    const first = owned?.[0];
    if (first) {
      await client.from("sellers").update({ farm_id: first.id }).eq("id", seller.id);
      if (opts.activateExisting && seller.status === "approved" && !first.is_active) {
        await client.from("farms").update({ is_active: true }).eq("id", first.id);
      }
      return { id: first.id, slug: first.slug, name_bn: first.name_bn };
    }
  }

  // 3. create from the application (including owner details submitted by seller)
  const farm = await createFarmForSeller(client, seller, seller.status === "approved", opts.seed);
  if (!farm) return null;

  const { error: linkError } = await client.from("sellers").update({ farm_id: farm.id }).eq("id", seller.id);
  if (linkError) console.warn("[seller-farm] could not link farm to seller:", linkError.message);

  return farm;
}

async function createFarmForSeller(
  client: ReturnType<typeof db>,
  seller: Seller,
  approved: boolean,
  seed?: FarmSeedOverrides
): Promise<SellerFarmLink | null> {
  const photos = Array.isArray(seller.farm_photos) ? seller.farm_photos : [];

  for (let attempt = 0; attempt < 2; attempt++) {
    const base = slugifyAscii(seed?.name_en || seller.name_bn, "farm");
    const payload: TablesInsert<"farms"> = {
      slug: `${base}-${randomSuffix()}`.slice(0, 60),
      name_bn: seller.name_bn,
      name_en: seed?.name_en || null,
      type: seed?.type ?? farmTypeFor(seller.product_types),
      owner_user_id: seller.user_id,
      owner_name_bn: seed?.owner_name_bn || seller.name_bn,
      owner_phone: seed?.owner_phone || seller.phone || null,
      division: seller.division || "ঢাকা",
      district: seller.district || "ঢাকা",
      upazila: seed?.upazila ?? seller.upazila ?? null,
      address_bn: seller.farm_address_bn ?? null,
      description_bn:
        seed?.description_bn ||
        `${seller.district} জেলার ${seller.name_bn} — বিশ্বাস এগ্রো মার্কেটপ্লেসের যাচাইকৃত বিক্রেতা।`,
      established_year: seed?.established_year ?? null,
      cover: seller.banner || photos[0] || null,
      images: seller.banner ? [seller.banner, ...photos.filter((p) => p !== seller.banner)] : photos,
      is_active: approved,
      is_premium: false,
      sort_order: 100,
    };

    const { data, error } = await client.from("farms").insert(payload).select("id, slug, name_bn").single();
    if (error) {
      if (error.code === "23505" && attempt === 0) continue;
      console.warn("[seller-farm] create failed:", error.message);
      return null;
    }
    return data as unknown as SellerFarmLink;
  }
  return null;
}

export type ProvisionResult = {
  created: number;
  farmId: string | null;
  farmSlug: string | null;
  sellerUserId: string | null;
};

/**
 * "ইনস্টল সম্পন্ন" on a camera request → `camera_count` cameras on the farm,
 * each with a MediaMTX stream key the installer can point the camera at.
 */
export async function provisionRequestCameras(request: {
  id: string;
  seller_id: string | null;
  farm_id: string | null;
  camera_count: number;
}): Promise<ProvisionResult> {
  const empty: ProvisionResult = { created: 0, farmId: request.farm_id, farmSlug: null, sellerUserId: null };
  if (!isDbConfigured()) return empty;

  const client = db();
  let farmId = request.farm_id;
  let sellerUserId: string | null = null;

  if (request.seller_id) {
    const { data: sellerRow } = await client.from("sellers").select("*").eq("id", request.seller_id).maybeSingle();
    if (sellerRow) {
      const seller = sellerRow as unknown as Seller;
      sellerUserId = seller.user_id;
      const farm = await ensureSellerFarm(seller, { requireApproved: false }).catch(() => null);
      if (farm) farmId = farm.id;
    }
  }

  if (!farmId) {
    console.warn("[seller-farm] camera request without a farm:", request.id);
    return { ...empty, sellerUserId };
  }

  const { data: farm } = await client
    .from("farms")
    .select("id, slug, type, is_active")
    .eq("id", farmId)
    .maybeSingle();
  if (!farm) return { ...empty, sellerUserId };

  const count = Math.min(Math.max(1, Number(request.camera_count) || 1), 20);
  const zone = ZONE_BY_FARM_TYPE[(farm.type as FarmType) ?? "vegetables"] ?? "জমি";
  const targetFarmId: string = farmId;

  const rows: TablesInsert<"cameras">[] = Array.from({ length: count }, (_, i) => ({
    farm_id: targetFarmId,
    name_bn: `ক্যামেরা ${toBn(i + 1)}`,
    zone_bn: zone,
    protocol: "hls",
    stream_key: `${farm.slug}-cam-${i + 1}`,
    status: "online",
    is_active: true,
    is_premium: true,
    max_viewers: 50,
    sort_order: i + 1,
  }));

  const { error } = await client.from("cameras").insert(rows);
  if (error) {
    console.warn("[seller-farm] camera provisioning failed:", error.message);
    return { created: 0, farmId, farmSlug: farm.slug, sellerUserId };
  }

  if (!farm.is_active) await client.from("farms").update({ is_active: true }).eq("id", farmId);
  await client.from("camera_requests").update({ farm_id: farmId }).eq("id", request.id);

  return { created: count, farmId, farmSlug: farm.slug, sellerUserId };
}
