import { cache } from "react";
import { db } from "./db";
import { readWithOutcome } from "./read-deadline";
import {
  PAGE_SETTINGS_KEY,
  normalizeAboutPage,
  normalizeFarmPage,
  type AboutPageContent,
  type EditablePageSlug,
  type FarmPageContent,
} from "./page-content-model";

/* ==========================================================================
   lib/page-content.ts — server reader for editable /farm and /about pages
   --------------------------------------------------------------------------
   Follows the same 60 s process-level memo + in-flight dedup + React cache()
   pattern as lib/site-settings.ts, and never throws on a missing row or
   offline database so the storefront always renders cleanly.
   ========================================================================== */

const TTL_MS = 60_000;
const pageCache = new Map<string, { value: Record<string, unknown> | null; at: number; updatedAt: string | null }>();
const pageInflight = new Map<string, Promise<{ value: Record<string, unknown> | null; updatedAt: string | null }>>();

export function revalidatePageContent(slug?: EditablePageSlug) {
  if (!slug) {
    pageCache.clear();
    return;
  }
  pageCache.delete(PAGE_SETTINGS_KEY[slug]);
}

async function readPageRow(
  slug: EditablePageSlug
): Promise<{ value: Record<string, unknown> | null; updatedAt: string | null }> {
  const key = PAGE_SETTINGS_KEY[slug];
  const hit = pageCache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) {
    return { value: hit.value, updatedAt: hit.updatedAt };
  }

  const running = pageInflight.get(key);
  if (running) return running;

  const promise = readWithOutcome(
    "settings",
    key,
    async (signal) => {
      const { data, error } = await db()
        .from("site_settings")
        .select("value, updated_at")
        .eq("key", key)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      if (!data) return { value: null, updatedAt: null };
      return {
        value: (data.value ?? null) as Record<string, unknown> | null,
        updatedAt: (data.updated_at as string | null) ?? null,
      };
    },
    { value: null, updatedAt: null }
  ).then((outcome) => {
    if (outcome.ok) {
      pageCache.set(key, {
        value: outcome.value.value,
        updatedAt: outcome.value.updatedAt,
        at: Date.now(),
      });
    }
    return outcome.value;
  });

  pageInflight.set(key, promise);
  void promise.finally(() => pageInflight.delete(key));
  return promise;
}

export const getFarmPageContent = cache(async (): Promise<FarmPageContent> => {
  const row = await readPageRow("farm");
  return normalizeFarmPage(row.value);
});

export const getAboutPageContent = cache(async (): Promise<AboutPageContent> => {
  const row = await readPageRow("about");
  return normalizeAboutPage(row.value);
});

export async function getEditablePageRecord(slug: EditablePageSlug): Promise<{
  content: FarmPageContent | AboutPageContent;
  updatedAt: string | null;
  isDefault: boolean;
}> {
  const key = PAGE_SETTINGS_KEY[slug];
  const { data, error } = await db()
    .from("site_settings")
    .select("value, updated_at")
    .eq("key", key)
    .maybeSingle();
  if (error) throw error;

  const raw = (data?.value ?? null) as Record<string, unknown> | null;
  return {
    content: slug === "farm" ? normalizeFarmPage(raw) : normalizeAboutPage(raw),
    updatedAt: (data?.updated_at as string | null) ?? null,
    isDefault: !raw,
  };
}
