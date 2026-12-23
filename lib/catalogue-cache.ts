/**
 * Catalogue cache.
 *
 * WHY THIS FILE EXISTS
 *   Storefront pages are almost all `force-dynamic` (they read the session for
 *   wishlist / premium state), and the data layer talked to Supabase on every
 *   single render. One home-page render issued **13 queries**; the header and
 *   footer in the layout issued 5 more. A visitor on a phone in Dhaka waited for
 *   18 round-trips to Supabase before a single product card could paint — which
 *   is exactly the grey skeleton in the bug report.
 *
 *   None of that data changes per visitor. Products, categories, combos,
 *   packages, blog posts, farms, reviews, hero slides and layout rows are the
 *   same bytes for everybody, and they are edited a few times a week at most.
 *
 * WHAT THIS DOES
 *   A per-process TTL cache, keyed by the query, in front of `lib/data.ts`'s
 *   `safe()`. A cold instance's render hits Supabase; the next requests are
 *   served from memory until the entry expires or an admin write invalidates
 *   it. The deadline still sits ABOVE this call (see `lib/read-deadline.ts`):
 *   a stalled read is aborted at 4 s, the breaker opens, and the fallback is
 *   served — nothing is written to the cache.
 *
 * WHY NOT `unstable_cache`
 *   `unstable_cache` stores a promise's eventual settlement — INCLUDING a
 *   rejection. Measured on a stalling host: one timeout poisoned the entry for
 *   a minute, and every page view re-issued all eleven reads and paid the full
 *   budget again, forever. A cache that cannot be cancelled turns a bounded
 *   failure into a permanent one.
 *
 *   This cache only stores a value that RESOLVED. Every query in
 *   `lib/queries.ts` throws on `{ error }` and on an aborted fetch, so a
 *   resolution is a real database answer; a failure rejects, is never stored,
 *   and the next request retries. That is the whole safety argument.
 *
 * WHY 60 SECONDS AND NOT ISR
 *   `invalidateCatalogue` is called from every admin write that touches
 *   catalogue data (see `afterWrite` in app/api/foisal/[resource]/route.ts),
 *   so the owner sees an edit immediately on the instance that took the write.
 *   The 60 s window is the safety net for writes that bypass that route — a
 *   direct SQL edit, a Supabase table editor change, a cron job — and for
 *   other warm instances that have not seen the invalidation yet.
 *
 * WHAT IS NOT CACHED
 *   Anything that depends on who is asking: wallet balance, the viewer's saved
 *   products, premium entitlement, orders, notifications. Those stay direct.
 *   Caching them would show one customer another's data — the worst possible
 *   bug, and one that no amount of speed is worth.
 */
import { logCache } from "./log";

/** One tag for everything a customer may browse. Writes invalidate it wholesale. */
export const CATALOGUE_TAG = "catalogue";

/** How long a catalogue read may be stale if nothing invalidates it. */
export const CATALOGUE_TTL = 60;

type CacheEntry = { value: unknown; expires: number };
const entries = new Map<string, CacheEntry>();
/** Reads currently in flight, by key — concurrent callers join one load. */
const inflight = new Map<string, Promise<unknown>>();

/**
 * Wrap a read so it is cached for `CATALOGUE_TTL` seconds.
 *
 * `keyParts` must include every argument that changes the result — otherwise
 * `/products?category=fish` and `/products?category=dairy` share one cache
 * entry and one of them shows the wrong products.
 *
 * Only a resolved value is stored. A rejection (database error, abort at the
 * read deadline) propagates to `lib/read-deadline.ts`, which opens the breaker
 * and serves the fallback — and the next request retries the read.
 */
export function cachedRead<T>(keyParts: (string | number | boolean)[], fn: () => Promise<T>): Promise<T> {
  const key = keyParts.map(String).join(":");

  const hit = entries.get(key);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value as T);

  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running;

  const promise = fn().then((value) => {
    entries.set(key, { value, expires: Date.now() + CATALOGUE_TTL * 1000 });
    return value;
  });
  inflight.set(key, promise);
  void promise.finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key);
  });
  return promise;
}

/**
 * Drop the catalogue cache. Called by admin writes; safe to call when nothing
 * is cached. Other warm instances keep their entries until the 60-second TTL
 * expires — the window this design already accepts.
 */
export function invalidateCatalogue(): void {
  entries.clear();
  logCache("catalogue invalidated");
}
