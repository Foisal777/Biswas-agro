import type { StorageBucket } from "./storage-buckets";

/* ==========================================================================
   Own-storage URL checks for user-supplied image links
   --------------------------------------------------------------------------
   Sellers and customers upload pictures through /api/upload, which returns a
   public URL on this project's Supabase storage. Routes that later store such
   a link (seller logo/banner, product gallery, farm cover) must refuse any
   other URL: an external link would make every visitor's or staff member's
   browser call a server the uploader controls (IP / read-receipt leak) and
   would skip the magic-byte checks done at upload time.

   Accepted: https://<NEXT_PUBLIC_SUPABASE_URL host>/storage/v1/object/public/<bucket>/<path>
   where <bucket> is one of the buckets the caller passes in.
   ========================================================================== */

function storageOrigin(): URL | null {
  const raw = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
  if (!raw) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** Object path segment: no traversal, no query/fragment, no backslashes. */
const OBJECT_PATH = /^[A-Za-z0-9._\-]+(\/[A-Za-z0-9._\-]+)*$/;

/**
 * Parse an own-storage public URL. Returns the bucket and object path when
 * `value` is https://<our supabase host>/storage/v1/object/public/<bucket>/<path>
 * with <bucket> in `buckets`; null otherwise.
 */
export function parseOwnStoragePublicUrl(
  value: unknown,
  buckets: readonly StorageBucket[]
): { bucket: StorageBucket; path: string } | null {
  if (typeof value !== "string" || !value || value.length > 600) return null;
  const origin = storageOrigin();
  if (!origin) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  // https only, except a plain-http local Supabase (supabase start) in dev.
  if (url.protocol !== "https:" && !(origin.protocol === "http:" && url.protocol === "http:")) return null;
  if (url.username || url.password) return null;
  if (url.host.toLowerCase() !== origin.host.toLowerCase()) return null;
  if (url.search || url.hash) return null;

  const prefix = "/storage/v1/object/public/";
  if (!url.pathname.startsWith(prefix)) return null;
  const rest = url.pathname.slice(prefix.length);
  const slash = rest.indexOf("/");
  if (slash <= 0) return null;
  const bucket = rest.slice(0, slash);
  const objectPath = rest.slice(slash + 1);
  if (!(buckets as readonly string[]).includes(bucket)) return null;
  if (!OBJECT_PATH.test(objectPath)) return null;
  if (objectPath.split("/").some((part) => part === "." || part === "..")) return null;
  return { bucket: bucket as StorageBucket, path: objectPath };
}

export function isOwnStoragePublicUrl(value: unknown, buckets: readonly StorageBucket[]): boolean {
  return parseOwnStoragePublicUrl(value, buckets) !== null;
}

/**
 * True when `value` is an own-storage URL in one of `buckets`, or is exactly
 * one of `keep` (a value already stored on the row — e.g. an admin-set cover
 * or a seeded image — which a seller may re-send unchanged).
 */
export function isAllowedImage(
  value: unknown,
  buckets: readonly StorageBucket[],
  keep: readonly (string | null | undefined)[] = []
): boolean {
  if (typeof value === "string" && keep.some((k) => k && k === value)) return true;
  return isOwnStoragePublicUrl(value, buckets);
}
