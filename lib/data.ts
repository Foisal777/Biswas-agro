/**
 * Storefront data facade.
 *
 * Every page/route imports from here instead of lib/queries.ts directly.
 * This layer has ONE job on top of the typed queries: make a page render even
 * when the database is empty, slow or unreachable.
 *
 *   • no rows          → an empty array / null  (the page shows its empty state)
 *   • database offline → the same empty shape, instantly (the breaker is open)
 *   • slow database    → the read is ABORTED at `READ_TIMEOUT_MS`, not just
 *                        raced, so the server stops waiting on the socket
 *   • never            → a thrown error that reaches a customer
 *
 * Writes never come through here — they live in the route handlers, which do
 * surface errors (in Bangla) because the person must know a save failed.
 *
 * ── WHAT WAS BROKEN, AND WHY THE FIX LOOKS LIKE THIS ──────────────────────
 * This file used to wrap each read in `safe(fn, empty)` and rely on
 * `unstable_cache` for sharing. Three failures compounded:
 *
 *   1. No deadline. A stalled query held the render for the socket's full
 *      timeout (8 s), and eleven of them ran "in parallel", so the page took
 *      as long as the slowest one plus everything it blocked after it.
 *   2. A race is not a cancellation. When a `Promise.race` gave up, the query
 *      stayed in flight; the server could not finish the response until the
 *      socket closed anyway. Measured: the log said "timeout at 4 s" and the
 *      page arrived at 39 s.
 *   3. The breaker never opened, because the failure surfaced as a resolved
 *      empty array rather than a transport error. Every page view repeated the
 *      whole sequence.
 *
 * The fix is one mechanism, `lib/read-deadline.ts`: it passes an AbortSignal
 * into the query, aborts the socket at the deadline, opens the breaker the
 * instant it fires, and never throws. Everything below is a thin adapter over
 * it, plus the three things this layer adds: in-flight de-duplication, cache
 * keys, and the empty-vs-unavailable distinction for 404 callers.
 */
import { cachedRead, invalidateCatalogue } from "./catalogue-cache";
import { isDbConfigured } from "./db";
import {
  FALLBACK_CATEGORIES,
  FALLBACK_COMBOS,
  FALLBACK_PACKAGES,
  FALLBACK_PRODUCTS,
} from "./fallback-catalog";
import { normalizeImage } from "./remote-images";
import * as q from "./queries";
import { readWithOutcome, READ_TIMEOUT_MS } from "./read-deadline";
import { logReadOk } from "./log";
import type {
  Banner,
  BlogPost,
  Category,
  Combo,
  Coupon,
  DeliveryZone,
  Farmer,
  Package,
  Product,
  Review,
} from "./types";

/** Re-exported so callers keep one import for the read budget. */
export { READ_TIMEOUT_MS };

const warned = new Set<string>();

/**
 * A read that can distinguish "nothing matched" from "the database did not
 * answer". Callers that answer 404 / not-found on a null have to use this:
 * `safe(..., null)` turns a transient outage into a permanent-looking 404.
 * That is exactly how every /products/<slug> started 404-ing in production
 * while the catalogue itself looked healthy.
 */
export class DataUnavailableError extends Error {
  constructor(readonly key: string, cause?: unknown) {
    super(`database unavailable while reading "${key}"`);
    this.name = "DataUnavailableError";
    this.cause = cause;
  }
}

/**
 * Reads already in flight, by cache key.
 *
 * The homepage asks for `categories` twice — once for the category grid, once
 * for the product ring's filter chips — and `products` three times with
 * different filters. `unstable_cache` de-duplicates a *resolved* entry, but two
 * concurrent requests both miss and both hit Supabase: on a cold instance that
 * is two identical round-trips, and on a slow database two identical waits.
 * This shares the pending promise so the second caller joins the first.
 *
 * Cleared in `finally`, success or failure — a failed read must not be sticky.
 */
const inflight = new Map<string, Promise<{ value: unknown; ok: boolean }>>();

/**
 * Run a read, degrade to `empty` instead of throwing.
 *
 * `cacheKey` opts the read into the shared catalogue cache (off by default —
 * see lib/catalogue-cache.ts) and into in-flight de-duplication. It MUST
 * include every argument that changes the result: two different filters
 * sharing one key means one of them silently shows the other's rows. Reads
 * without a key stay direct, and that is the right default — anything scoped
 * to a signed-in visitor must never be shared between visitors.
 */
async function safe<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  empty: T,
  key = "catalogue",
  cacheKey?: (string | number | boolean)[]
): Promise<T> {
  return (await safeOutcome(fn, empty, key, cacheKey)).value;
}

/** Like `safe`, but also reports whether the database actually answered. */
async function safeOutcome<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  empty: T,
  key = "catalogue",
  cacheKey?: (string | number | boolean)[]
): Promise<{ value: T; ok: boolean }> {
  const dedupeKey = cacheKey?.join(":") ?? null;

  let pending = dedupeKey ? (inflight.get(dedupeKey) as Promise<{ value: T; ok: boolean }> | undefined) : undefined;
  if (pending) {
    /* Joining an existing read: it is already bounded and already logged. */
    const outcome = await pending;
    return { value: outcome.value ?? empty, ok: outcome.ok };
  }

  pending = readWithOutcome(
    "data",
    key,
    (signal) => (cacheKey ? cachedRead(cacheKey, () => fn(signal)) : fn(signal)),
    empty,
    READ_TIMEOUT_MS
  );

  if (dedupeKey) {
    inflight.set(dedupeKey, pending as Promise<{ value: unknown; ok: boolean }>);
    void pending.finally(() => inflight.delete(dedupeKey));
  }

  const outcome = await pending;
  if (!outcome.ok && !warned.has(key)) {
    warned.add(key);
    /* Kept because operators grep for it; lib/log.ts records every occurrence
       with a duration and a failure kind. Once per key per process. */
    console.warn(`[data] "${key}" read failed — serving the fallback catalogue`);
  }
  return { value: outcome.value ?? empty, ok: outcome.ok };
}

/* ------------------------------------------------------- fallback catalogue
 * A fresh deploy with no Supabase env vars, an unseeded database, RLS denying
 * reads, or a Supabase outage must NEVER render a blank shop. Callers inspect
 * whether the rows they actually received carry `fallback-*` ids (via
 * `isFallbackId`) instead of relying on a process-global latch — a single
 * earlier empty read on a warm serverless container used to keep the demo
 * banner stuck on even after real products were added. */
export function catalogFallbackActive(): boolean {
  return !isDbConfigured();
}

function serveFallback<T>(rows: T): T {
  return rows;
}

export { normalizeImage };

function normalizeProduct(product: Product): Product {
  const image = normalizeImage(product.image);
  const images = product.images
    ? product.images.map((item) => normalizeImage(item)).filter((item): item is string => Boolean(item))
    : product.images;
  const imagesChanged =
    images !== product.images &&
    (!images ||
      !product.images ||
      images.length !== product.images.length ||
      images.some((v, i) => v !== product.images![i]));
  return image === product.image && !imagesChanged ? product : { ...product, image, images };
}

function normalizeBlogPost(post: BlogPost): BlogPost {
  const cover = normalizeImage(post.cover);
  return cover === post.cover ? post : { ...post, cover };
}

function filterFallbackProducts(filters: ProductFilters): Product[] {
  let rows = [...FALLBACK_PRODUCTS];
  if (filters.categorySlug) rows = rows.filter((p) => p.category_id === filters.categorySlug);
  if (filters.categoryId) rows = rows.filter((p) => p.category_id === filters.categoryId);
  if (filters.featuredOnly) rows = rows.filter((p) => p.is_featured);
  if (filters.preorderOnly) rows = rows.filter((p) => p.is_preorder);
  if (filters.excludePreorder) rows = rows.filter((p) => !p.is_preorder);
  if (filters.inStockOnly) rows = rows.filter((p) => p.stock > 0);
  if (filters.minPrice != null) rows = rows.filter((p) => p.price >= (filters.minPrice as number));
  if (filters.maxPrice != null) rows = rows.filter((p) => p.price <= (filters.maxPrice as number));
  if (filters.search) {
    const term = filters.search.trim().toLowerCase();
    if (term) {
      rows = rows.filter(
        (p) =>
          p.name_bn.toLowerCase().includes(term) ||
          p.name_en.toLowerCase().includes(term) ||
          (p.description_bn ?? "").toLowerCase().includes(term)
      );
    }
  }
  switch (filters.sort) {
    case "price_asc":
      rows.sort((a, b) => a.price - b.price);
      break;
    case "price_desc":
      rows.sort((a, b) => b.price - a.price);
      break;
    case "rating":
      rows.sort((a, b) => b.rating - a.rating);
      break;
    default:
      rows.sort((a, b) => Number(b.is_featured) - Number(a.is_featured));
  }
  if (filters.limit) rows = rows.slice(0, filters.limit);
  return rows;
}

/** True when the database has no catalogue at all (unseeded / unreachable). */
export async function dbCatalogueEmpty(): Promise<boolean> {
  if (!isDbConfigured()) return true;
  const outcome = await safeOutcome(
    (signal) => q.getCategories(true, signal),
    [] as Category[],
    "categories",
    ["categories", true]
  );
  return !outcome.ok || outcome.value.length === 0;
}

/**
 * Like `safe`, but hands the caller a tri-state:
 *
 *   ok    — a row was found, or the query genuinely matched nothing
 *   error — the read failed; the caller must NOT claim "not found"
 */
export type Lookup<T> = { state: "ok"; value: T } | { state: "error"; error: unknown };

async function lookup<T>(fn: (signal: AbortSignal) => Promise<T>, key = "row"): Promise<Lookup<T>> {
  const outcome = await readWithOutcome("data", `lookup:${key}`, fn, undefined as unknown as T, READ_TIMEOUT_MS);
  if (outcome.ok) {
    logReadOk("data", `lookup:${key}`, 0);
    return { state: "ok", value: outcome.value };
  }
  if (!warned.has(`lookup:${key}`)) {
    warned.add(`lookup:${key}`);
    console.warn(`[data] "${key}" lookup failed — not reporting "not found"`);
  }
  return { state: "error", error: new DataUnavailableError(key) };
}

/**
 * No database configured at all (local demo mode, first deploy before the env
 * vars are set): the built-in demo catalogue IS the entire catalogue. So a slug
 * that is not in it is a genuine 404 — not an outage. Without this branch every
 * unknown /products/<slug>, /combos/<slug>, /categories/<slug> and /blog/<slug>
 * answered 500 instead of the not-found page the caller renders.
 */
function offlineLookup<T>(value: T): Lookup<T> {
  return { state: "ok", value };
}

function normalizeCategory(c: Category): Category {
  const icon = c.icon?.trim() ?? null;
  const isIconUrl = Boolean(icon && /^(https?:\/\/|\/)/i.test(icon));
  return {
    ...c,
    image: normalizeImage(c.image),
    banner: normalizeImage(c.banner ?? null),
    icon: isIconUrl ? normalizeImage(icon) : icon,
  };
}

/* --------------------------------------------------------------- categories */
export async function getCategories(activeOnly = true): Promise<Category[]> {
  const outcome = await safeOutcome(
    (signal) => q.getCategories(activeOnly, signal),
    [] as Category[],
    "categories",
    ["categories", activeOnly]
  );
  if (outcome.ok && outcome.value.length) {
    return outcome.value.map(normalizeCategory);
  }
  return serveFallback(FALLBACK_CATEGORIES.filter((c) => !activeOnly || c.is_active));
}

export async function getCategoryBySlug(slug: string): Promise<Category | null> {
  const outcome = await safeOutcome(
    (signal) => q.getCategoryBySlug(slug, signal),
    null as Category | null,
    "category",
    ["category", slug]
  );
  if (outcome.value) return normalizeCategory(outcome.value);
  const fallback = FALLBACK_CATEGORIES.find((c) => c.slug === slug);
  if (fallback && (!outcome.ok || (await dbCatalogueEmpty()))) return serveFallback(fallback);
  return null;
}

/**
 * A stable cache key for a filter object. Object key order in JS is insertion
 * order, so two call sites writing `{limit, sort}` and `{sort, limit}` would
 * produce different keys for the same query — same data fetched twice.
 */
function filtersKey(filters: ProductFilters): string {
  return Object.entries(filters)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${String(v)}`)
    .join("&");
}

/* ----------------------------------------------------------------- products */
export type ProductFilters = q.ProductFilters;

export async function getProducts(filters: ProductFilters = {}): Promise<Product[]> {
  const outcome = await safeOutcome(
    (signal) => q.getProducts(filters, signal),
    [] as Product[],
    "products",
    ["products", filtersKey(filters)]
  );
  if (outcome.value.length) return outcome.value.map(normalizeProduct);
  /* Zero rows. A search/price filter matching nothing in a healthy database
     is a legitimate empty result — respect it. Anything else (database down,
     unseeded, RLS denying reads) serves the fallback catalogue so the shop
     is never blank after a deploy. */
  const isNarrowSearch = Boolean(filters.search || filters.minPrice != null || filters.maxPrice != null);
  if (outcome.ok && isNarrowSearch) return [];
  if (!outcome.ok) return serveFallback(filterFallbackProducts(filters));
  /* Healthy DB returned zero matching products. Only serve the built-in demo
     catalogue when the whole database catalogue is unseeded (no categories).
     When real categories exist (e.g. owner deleted demo products to add real
     ones), honestly return an empty list instead of resurrecting demo rows. */
  if (await dbCatalogueEmpty()) return serveFallback(filterFallbackProducts(filters));
  return [];
}

function isPublicProduct(product: Product | null | undefined): product is Product {
  return Boolean(
    product &&
      product.is_active !== false &&
      (!product.approval_status || product.approval_status === "approved")
  );
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const outcome = await safeOutcome(
    (signal) => q.getProductBySlug(slug, signal),
    null as Product | null,
    "product",
    ["product", slug]
  );
  if (outcome.value) return isPublicProduct(outcome.value) ? normalizeProduct(outcome.value) : null;
  const fallback = FALLBACK_PRODUCTS.find((p) => p.slug === slug);
  if (fallback && (!outcome.ok || (await dbCatalogueEmpty()))) return serveFallback(fallback);
  return null;
}

/** Slug lookups whose caller renders a 404 — never confuse outage with absence. */
export async function lookupProductBySlug(slug: string): Promise<Lookup<Product | null>> {
  const result = await lookup((signal) => q.getProductBySlug(slug, signal), "product");
  if (result.state === "ok" && result.value) {
    return isPublicProduct(result.value)
      ? { state: "ok", value: normalizeProduct(result.value) }
      : { state: "ok", value: null };
  }
  const fallback = FALLBACK_PRODUCTS.find((p) => p.slug === slug);
  if (fallback && (result.state === "error" || (await dbCatalogueEmpty()))) {
    return { state: "ok", value: serveFallback(fallback) };
  }
  if (result.state === "error" && !isDbConfigured()) return offlineLookup(null);
  return result;
}

export async function lookupComboBySlug(slug: string): Promise<Lookup<Combo | null>> {
  const result = await lookup((signal) => q.getComboBySlug(slug, signal), "combo");
  if (result.state === "ok" && result.value) {
    return result.value.is_active === false ? { state: "ok", value: null } : result;
  }
  const fallback = FALLBACK_COMBOS.find((c) => c.slug === slug);
  if (fallback && (result.state === "error" || (await dbCatalogueEmpty()))) {
    return { state: "ok", value: serveFallback(fallback) };
  }
  if (result.state === "error" && !isDbConfigured()) return offlineLookup(null);
  return result;
}

export async function lookupCategoryBySlug(slug: string): Promise<Lookup<Category | null>> {
  const result = await lookup((signal) => q.getCategoryBySlug(slug, signal), "category");
  if (result.state === "ok" && result.value) {
    if (result.value.is_active === false) return { state: "ok", value: null };
    return { state: "ok", value: normalizeCategory(result.value) };
  }
  const fallback = FALLBACK_CATEGORIES.find((c) => c.slug === slug);
  if (fallback && (result.state === "error" || (await dbCatalogueEmpty()))) {
    return { state: "ok", value: serveFallback(fallback) };
  }
  if (result.state === "error" && !isDbConfigured()) return offlineLookup(null);
  return result;
}

/* ==========================================================================
   Category aliases — English "shop" slugs used by the marketing components
   --------------------------------------------------------------------------
   The hero ring and the /live/dairy CTA link to /categories/vegetables,
   /categories/fruits, … — readable URLs that were hard-coded before the
   catalogue existed. The catalogue itself uses transliterated Bengali slugs
   (shakshobji, folmul, dudh-dudhgiyo, deshi-dim, mach, modhu-organic …), so
   those links answered 404 on every visit.

   The alias table is the bridge, and it is checked LAST — an owner who has a
   real category called "vegetables" keeps it, because the normal slug lookup
   runs first. Unknown aliases still 404.

   Adding a category with a new English slug? Add one line here.
   ========================================================================== */
const CATEGORY_ALIASES: Record<string, string[]> = {
  vegetables: ["shakshobji", "sobji"],
  fruits: ["folmul", "fol"],
  dairy: ["dudh-dudhgiyo", "dudh"],
  eggs: ["deshi-dim", "dim"],
  fish: ["mach"],
  meat: ["mangsho"],
  honey: ["modhu-organic", "modhu"],
  organic: ["modhu-organic"],
  staples: ["chal-dal-mosla"],
  agri: ["krishi-upokoron"],
};

/**
 * Resolve an English alias to a slug that really exists in the catalogue.
 * Returns null when the alias is unknown or its target is not in the catalogue.
 */
export async function resolveCategoryAlias(slug: string): Promise<string | null> {
  const candidates = CATEGORY_ALIASES[slug.toLowerCase()];
  if (!candidates?.length) return null;
  const categories = await getCategories(false);
  const known = new Set(categories.map((c) => c.slug));
  return candidates.find((candidate) => known.has(candidate)) ?? null;
}

/* ==========================================================================
   Product aliases — old/English slugs for products whose catalogue slug
   changed. Same contract as the category aliases above: checked LAST (the
   product page only consults this after a real slug lookup misses, so a
   product genuinely named "milk" would still win), and a candidate only
   counts when it exists in the live catalogue — so the redirect target can
   never be a 404 of its own.
   --------------------------------------------------------------------------
   Why this exists (GSC, Dec 2026): next.config used to hard-redirect
   /products/milk → /products/khanti-gorur-dudh. That target is the
   FALLBACK catalogue's slug; the production product is `dudh`, so Google
   and customers were sent to a 404 and the milk product stayed
   "Discovered – currently not indexed". Which slug is correct depends on
   the catalogue actually serving traffic, which is exactly what this
   lookup checks. The alias groups mirror the slug spellings the seed SQL
   (supabase/sql/ALL_IN_ONE.sql) already treats as the same product.
   ========================================================================== */
const PRODUCT_ALIASES: Record<string, string[]> = {
  milk: ["dudh", "khanti-gorur-dudh"],
  "khanti-gorur-dudh": ["dudh"],
  "sundarban-honey": ["sundarban-modhu"],
  "deshi-ghi": ["gawa-ghee"],
  ghee: ["gawa-ghee"],
  "organic-gur": ["khejur-gur"],
  "khejur-gud": ["khejur-gur"],
};

/**
 * Resolve a legacy product slug to a slug that really exists in the
 * catalogue. Returns null when the alias is unknown or none of its
 * candidates are in the catalogue (the page then answers a real 404).
 */
export async function resolveProductAlias(slug: string): Promise<string | null> {
  const candidates = PRODUCT_ALIASES[slug.toLowerCase()];
  if (!candidates?.length) return null;
  const products = await getProducts({ limit: 500 });
  const known = new Set(products.map((p) => p.slug));
  return candidates.find((candidate) => known.has(candidate)) ?? null;
}

export async function lookupBlogPost(slug: string): Promise<Lookup<BlogPost | null>> {
  const result = await lookup((signal) => q.getBlogPost(slug, signal), "post");
  if (result.state === "ok" && result.value) {
    return { state: "ok", value: normalizeBlogPost(result.value) };
  }
  /* No DB at all → the post does not exist (there is no demo blog), so the
     page can render its not-found state instead of a 500. */
  if (result.state === "error" && !isDbConfigured()) return offlineLookup(null);
  return result;
}

export async function getRelatedProducts(product: Product, limit = 4): Promise<Product[]> {
  if (product.id.startsWith("fallback-")) {
    return FALLBACK_PRODUCTS.filter((p) => p.category_id === product.category_id && p.id !== product.id).slice(0, limit);
  }
  const outcome = await safeOutcome(
    (signal) => q.getRelatedProducts(product, limit, signal),
    [] as Product[],
    "related",
    ["related", product.id, limit]
  );
  if (outcome.value.length) return outcome.value.map(normalizeProduct);
  if (!outcome.ok || (await dbCatalogueEmpty())) {
    return serveFallback(
      FALLBACK_PRODUCTS.filter((p) => p.category_id === product.category_id && p.id !== product.id).slice(0, limit)
    );
  }
  return [];
}

/* ------------------------------------------------------- combos & packages */
export async function getCombos(kind?: Combo["kind"]): Promise<Combo[]> {
  const outcome = await safeOutcome(
    (signal) => q.getCombos(kind, signal),
    [] as Combo[],
    "combos",
    ["combos", kind ?? "all"]
  );
  if (outcome.value.length) {
    return outcome.value.map((c) => ({ ...c, image: normalizeImage(c.image) }));
  }
  if (!outcome.ok || (await dbCatalogueEmpty())) {
    return serveFallback(FALLBACK_COMBOS.filter((c) => !kind || c.kind === kind));
  }
  return [];
}

export async function getComboBySlug(slug: string): Promise<Combo | null> {
  const outcome = await safeOutcome(
    (signal) => q.getComboBySlug(slug, signal),
    null as Combo | null,
    "combo",
    ["combo", slug]
  );
  if (outcome.value) {
    return outcome.value.is_active === false ? null : { ...outcome.value, image: normalizeImage(outcome.value.image) };
  }
  const fallback = FALLBACK_COMBOS.find((c) => c.slug === slug);
  if (fallback && (!outcome.ok || (await dbCatalogueEmpty()))) return serveFallback(fallback);
  return null;
}

export async function getPackages(): Promise<Package[]> {
  const outcome = await safeOutcome(
    (signal) => q.getPackages(signal),
    [] as Package[],
    "packages",
    ["packages"]
  );
  if (outcome.value.length) {
    return outcome.value.map((p) => ({ ...p, image: normalizeImage(p.image) }));
  }
  if (!outcome.ok || (await dbCatalogueEmpty())) return serveFallback(FALLBACK_PACKAGES);
  return [];
}

/* ------------------------------------------------------------------ content */
export async function getBlogPosts(limit = 12): Promise<BlogPost[]> {
  const rows = await safe((signal) => q.getBlogPosts(limit, signal), [], "blog", ["blog", limit]);
  return rows.map(normalizeBlogPost);
}

export async function getBlogPost(slug: string): Promise<BlogPost | null> {
  const post = await safe((signal) => q.getBlogPost(slug, signal), null, "post", ["post", slug]);
  return post ? normalizeBlogPost(post) : null;
}

export function getFarmers(): Promise<Farmer[]> {
  return safe((signal) => q.getFarmers(signal), [], "farmers", ["farmers"]);
}

export function getBanners(placement = "home_hero"): Promise<Banner[]> {
  return safe((signal) => q.getBanners(placement, signal), [], "banners", ["banners", placement]);
}

export function getApprovedReviews(productId?: string, limit = 8): Promise<Review[]> {
  return safe(
    (signal) => q.getApprovedReviews(productId, limit, signal),
    [],
    "reviews",
    ["reviews", productId ?? "all", limit]
  );
}

/* Re-exported so write paths have one import for "forget the catalogue". */
export { invalidateCatalogue };

/* ---------------------------------------------------------------- logistics */
export function getDeliveryZones(): Promise<DeliveryZone[]> {
  return safe((signal) => q.getDeliveryZones(signal), [], "zones", ["zones"]);
}

export function getCouponByCode(code: string): Promise<Coupon | null> {
  return safe((signal) => q.getCouponByCode(code, signal), null, "coupon");
}

/* ------------------------------------------------------------------- orders */
export const getOrderByNo = q.getOrderByNo;
export const getOrdersForUser = q.getOrdersForUser;

/** Cart re-pricing: only consult demo rows when DB is absent/unseeded or failed. */
export async function getProductsByIds(ids: string[]): Promise<Product[]> {
  if (!isDbConfigured()) {
    return serveFallback(FALLBACK_PRODUCTS.filter((p) => ids.includes(p.id)));
  }
  try {
    const rows = await q.getProductsByIds(ids);
    if (rows.length) return rows.map(normalizeProduct);
    if (await dbCatalogueEmpty()) {
      return serveFallback(FALLBACK_PRODUCTS.filter((p) => ids.includes(p.id)));
    }
    return [];
  } catch {
    return serveFallback(FALLBACK_PRODUCTS.filter((p) => ids.includes(p.id)));
  }
}
