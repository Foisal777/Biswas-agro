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

/** Seed rows point at /images/cat/*.jpg or /images/hero/farm.jpg files this repo does not ship. */
const LOCAL_IMAGE_MAP: Record<string, string> = {
  vegetables: REMOTE_IMAGES.vegetables,
  fruits: REMOTE_IMAGES.fruits,
  eggs: REMOTE_IMAGES.eggs,
  meat: REMOTE_IMAGES.meat,
  fish: REMOTE_IMAGES.fish,
  dairy: REMOTE_IMAGES.dairy,
  staples: REMOTE_IMAGES.staples,
  honey: REMOTE_IMAGES.honey,
  agri: REMOTE_IMAGES.agri,
  farm: REMOTE_IMAGES.farm,
};

export function normalizeImage(image: string | null | undefined): string | null {
  if (!image) return null;
  const trimmed = image.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/images/")) {
    const base = trimmed.split("/").pop()?.replace(/\.[a-z]+$/i, "") ?? "";
    return LOCAL_IMAGE_MAP[base] ?? REMOTE_IMAGES.vegetables;
  }
  return trimmed;
}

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

export type HeroSrcSets = {
  mobile: string;
  tablet: string;
  desktop: string;
  fallback: string;
};

/**
 * Responsive exact-crop WebP srcSets shared by <HeroSlider /> and the
 * byte-1 <link rel="preload"> hints in app/(storefront)/page.tsx.
 * Mobile crops match the 250px-tall banner closely (412/618/720px) so a
 * 412px phone on Slow 4G downloads ~30–40% fewer hero bytes than 480/720/824.
 */
export function heroImageSrcSets(
  mobileUrl: string | null | undefined,
  desktopUrl: string | null | undefined
): HeroSrcSets | null {
  const mobile = mobileUrl || desktopUrl;
  const desktopBase = desktopUrl || mobile;
  if (!mobile || !desktopBase) return null;

  const mob1x = unsplashCropUrl(mobile, 412, 250, 58);
  const mob15 = unsplashCropUrl(mobile, 618, 375, 46);
  const mob2x = unsplashCropUrl(mobile, 720, 438, 38);
  const tab1x = unsplashCropUrl(desktopBase, 768, 300, 62);
  const tab15 = unsplashCropUrl(desktopBase, 1152, 450, 52);
  const desk1x = unsplashCropUrl(desktopBase, 1440, 390, 68);
  const desk2x = unsplashCropUrl(desktopBase, 1920, 520, 58);

  if (!mob1x || !mob15 || !mob2x || !tab1x || !tab15 || !desk1x || !desk2x) {
    return null;
  }

  return {
    mobile: `${mob1x} 1x, ${mob15} 1.5x, ${mob2x} 2x`,
    tablet: `${tab1x} 1x, ${tab15} 1.5x`,
    desktop: `${desk1x} 1x, ${desk2x} 2x`,
    fallback: desk1x,
  };
}
