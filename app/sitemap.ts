import type { MetadataRoute } from "next";
import {
  getBlogPosts,
  getCategories,
  getCombos,
  getProducts,
} from "@/lib/data";
import { site } from "@/lib/site";

/* ==========================================================================
   /sitemap.xml — generated at build time, regenerated every hour
   --------------------------------------------------------------------------
   Covers every public, indexable URL:
     home · static pages · categories · products · combos · packages ·
     farms · sellers (marketplace) · blog

   Excluded on purpose (also blocked in robots.ts):
     /foisal (the panel), /account, /api, /cart, /checkout, /payment, /login, /track…

   `priority` and `changeFrequency` are hints only — Google ignores them for
   ranking, but they help a crawler decide where to spend its budget first.
   ========================================================================== */

export const revalidate = 3600;

const BASE = site.url.replace(/\/+$/, "");

const STATIC_ROUTES: { path: string; priority: number; freq: MetadataRoute.Sitemap[number]["changeFrequency"] }[] = [
  { path: "/", priority: 1, freq: "daily" },
  { path: "/products", priority: 0.95, freq: "daily" },
  { path: "/categories", priority: 0.9, freq: "weekly" },
  { path: "/combos", priority: 0.85, freq: "weekly" },
  { path: "/combos/build", priority: 0.75, freq: "weekly" },
  { path: "/offers", priority: 0.8, freq: "daily" },
  { path: "/subscription", priority: 0.85, freq: "weekly" },
  { path: "/market", priority: 0.8, freq: "daily" },
  { path: "/farm", priority: 0.8, freq: "monthly" },
  { path: "/live", priority: 0.75, freq: "weekly" },
  { path: "/live/farms", priority: 0.75, freq: "weekly" },
  { path: "/live/dairy", priority: 0.7, freq: "weekly" },
  { path: "/live/plans", priority: 0.7, freq: "weekly" },
  { path: "/seller/apply", priority: 0.65, freq: "monthly" },
  { path: "/blog", priority: 0.8, freq: "weekly" },
  { path: "/about", priority: 0.6, freq: "monthly" },
  { path: "/contact", priority: 0.6, freq: "monthly" },
  { path: "/faq", priority: 0.55, freq: "monthly" },
  { path: "/policies/privacy", priority: 0.3, freq: "yearly" },
  { path: "/policies/terms", priority: 0.3, freq: "yearly" },
  { path: "/policies/refund", priority: 0.3, freq: "yearly" },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const [categories, products, combos, posts] = await Promise.all([
    getCategories().catch(() => []),
    getProducts({ limit: 500 }).catch(() => []),
    getCombos().catch(() => []),
    getBlogPosts(100).catch(() => []),
  ]);

  /* No lastModified for routes whose real change date we do not know:
     stamping "now" on every hourly regeneration teaches Google to ignore
     the field entirely. Blog posts below carry their real publish date. */
  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${BASE}${route.path}`,
    changeFrequency: route.freq,
    priority: route.priority,
  }));

  // ── categories (only stocked ones — empty categories are noindex)
  const stockedCategoryIds = new Set(products.map((p) => p.category_id));
  for (const category of categories.filter((c) => stockedCategoryIds.has(c.id))) {
    entries.push({
      url: `${BASE}/categories/${category.slug}`,
      changeFrequency: "daily",
      priority: 0.85,
    });
  }

  // ── products (the bulk of the index)
  for (const product of products) {
    entries.push({
      url: `${BASE}/products/${product.slug}`,
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }

  // ── combos + subscription packages
  for (const combo of combos) {
    entries.push({
      url: `${BASE}/combos/${combo.slug}`,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  // ── live farm pages (the farm directory's own rows have no slug, so the
  //    canonical farm URLs come from the live-farm source of truth)
  const farmSlugs = await getFarmSlugs();
  for (const slug of farmSlugs) {
    entries.push({
      url: `${BASE}/live/farms/${slug}`,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  const sellers = await getSellerSlugs();
  for (const slug of sellers) {
    entries.push({
      url: `${BASE}/market/${slug}`,
      changeFrequency: "daily",
      priority: 0.7,
    });
  }

  // ── watch pages for hero banner videos (only slides with a video)
  const watchIds = await getWatchSlideIds();
  for (const id of watchIds) {
    entries.push({
      url: `${BASE}/watch/${id}`,
      changeFrequency: "weekly",
      priority: 0.6,
    });
  }

  // ── blog: real publish dates so Google can judge freshness
  for (const post of posts) {
    entries.push({
      url: `${BASE}/blog/${post.slug}`,
      lastModified: post.published_at ? new Date(post.published_at) : now,
      changeFrequency: "monthly",
      priority: 0.65,
    });
  }

  // de-duplicate (a few seed products share a slug with a combo)
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (seen.has(entry.url)) return false;
    seen.add(entry.url);
    return true;
  });
}

/** Farm slugs that have a public /live/farms/[slug] page. */
async function getFarmSlugs(): Promise<string[]> {
  try {
    const { listFarms } = await import("@/lib/farms");
    const farms = await listFarms();
    return farms.map((farm) => farm.slug).filter(Boolean);
  } catch {
    return [];
  }
}

/** Hero slides that have a video and therefore a /watch/[id] page. */
async function getWatchSlideIds(): Promise<string[]> {
  try {
    const { getHeroSlides } = await import("@/lib/content");
    const slides = await getHeroSlides();
    return slides.filter((slide) => slide.video_url).map((slide) => slide.id);
  } catch {
    return [];
  }
}

/** Public, approved sellers only — never a suspended shop. */
async function getSellerSlugs(): Promise<string[]> {
  try {
    const { db, dbUsable } = await import("@/lib/db");
    if (!dbUsable()) return [];
    const { data, error } = await db().from("public_sellers").select("slug").limit(500);
    if (error) return [];
    return (data ?? []).map((row) => row.slug as string).filter(Boolean);
  } catch {
    return [];
  }
}
