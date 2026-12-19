/**
 * Remote imagery for the clean professional build.
 *
 * No local photo / font / icon binaries are shipped in this repo.
 * Hero, category and farm photos come from Unsplash (all URLs below
 * were checked and return HTTP 200), the logo is a local SVG, and
 * Hind Siliguri / Noto Sans Bengali load from Google Fonts.
 * Product photos themselves still come from Supabase Storage when
 * configured; these URLs are only the site's own hero / category /
 * farm / auth imagery and the Open Graph fallback.
 */
const u = (id: string, w = 1200) =>
  `https://images.unsplash.com/photo-${id}?w=${w}&q=80&auto=format&fit=crop`;

export const REMOTE_IMAGES = {
  farm: u("1500382017468-9049fed747ef", 1600),
  vegetables: u("1540420773420-3366772f4999", 1200),
  market: u("1542838132-92c53300491e", 1200),
  fruits: u("1610832958506-aa56368176cf", 1200),
  dairy: u("1550583724-b2692b85b150", 1200),
  eggs: u("1582722872445-44dc5f7e3c8f", 1200),
  fish: u("1611599537845-1c7aca0091c0", 1200),
  meat: u("1602470520998-f4a52199a3d6", 1200),
  honey: u("1587049352846-4a222e784d38", 1200),
  staples: u("1586201375761-83865001e31c", 1200),
  agri: u("1625246333195-78d9c38ad449", 1200),
  auth: u("1500937386664-56d1dfef3854", 1200),
  field: u("1464226184884-fa280b87c399", 1200),
} as const;

export const CATEGORY_IMAGES: Record<string, string> = {
  vegetables: REMOTE_IMAGES.vegetables,
  fruits: REMOTE_IMAGES.fruits,
  eggs: REMOTE_IMAGES.eggs,
  meat: REMOTE_IMAGES.meat,
  fish: REMOTE_IMAGES.fish,
  dairy: REMOTE_IMAGES.dairy,
  staples: REMOTE_IMAGES.staples,
  honey: REMOTE_IMAGES.honey,
  agri: REMOTE_IMAGES.agri,
};

export const DEFAULT_IMAGE = REMOTE_IMAGES.vegetables;
export const DEFAULT_FARM_IMAGE = REMOTE_IMAGES.farm;

/**
 * Rewrite an Unsplash URL to a tight exact-crop WebP variant.
 * Non-Unsplash URLs (e.g. Supabase Storage uploads) are returned untouched.
 */
export function unsplashCropUrl(
  url: string | null | undefined,
  width: number,
  height: number,
  quality = 62
): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "images.unsplash.com") return null;
    parsed.searchParams.set("w", String(width));
    parsed.searchParams.set("h", String(height));
    parsed.searchParams.set("fit", "crop");
    parsed.searchParams.set("fm", "webp");
    parsed.searchParams.set("q", String(quality));
    parsed.searchParams.delete("auto");
    return parsed.toString();
  } catch {
    return null;
  }
}
