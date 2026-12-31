import { invalidateCatalogue } from "@/lib/catalogue-cache";
import { db, isDbConfigured } from "@/lib/db";
import { clientIp, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { can } from "@/lib/permissions";
import { getRoleOverrides } from "@/lib/role-access";
import {
  FALLBACK_CATEGORIES,
  FALLBACK_COMBOS,
  FALLBACK_PACKAGES,
  FALLBACK_PRODUCTS,
} from "@/lib/fallback-catalog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/* ==========================================================================
   POST /api/foisal/products/import-demo
   --------------------------------------------------------------------------
   "ডেমো পণ্যগুলো আমি এডিট করতে চাই" — the request this route answers.

   The storefront never ships an empty shop: when the database has no
   catalogue (no Supabase project yet, SQL not run, or a brand-new project),
   lib/data.ts serves the built-in demo catalogue from lib/fallback-catalog.ts.
   Those rows are DEMO data — they exist only in the bundle, so the admin
   panel can list them but cannot save an edit (there is no row to update).

   This route copies that demo catalogue into the database ONCE, using the
   normal tables, so every product becomes a real, editable row:

     fallback categories        → public.categories
     fallback products          → public.products      (category_id resolved)
     fallback combos            → public.combos        (contents as jsonb)
     fallback monthly packages  → public.subscription_plans

   Rules that make it safe to press twice (or ten times):

     • Idempotent by SLUG. Only rows whose slug is missing are inserted; a
       price the owner already changed is never overwritten.
     • Nothing is deleted, nothing is deactivated.
     • `products.write` is required (staff/manager/admin) and the run is
       written to audit_log.
     • If one insert fails, the rest still run and the response reports what
       succeeded and what did not — the owner is never left guessing.

   A SQL twin exists for people who prefer the SQL editor:
   supabase/sql/11_seed_sample_data.sql (same catalogue, richer demo data).
   ========================================================================== */

type ImportCounts = {
  categories: number;
  products: number;
  combos: number;
  plans: number;
  skipped: number;
};

type Failures = string[];

/** The tables this import writes to (typed, so a typo cannot reach Supabase). */
type ImportTable = "products" | "combos" | "subscription_plans";

/** Which of `slugs` already exist? Drives the idempotency rule. */
async function existingSlugs(table: ImportTable, slugs: string[]): Promise<Set<string>> {
  if (!slugs.length) return new Set();
  const { data, error } = await db().from(table).select("slug").in("slug", slugs);
  if (error) throw error;
  return new Set(
    ((data ?? []) as unknown as { slug: string }[]).map((row) => row.slug)
  );
}

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("products.write");
    /* Monthly food plans carry prices customers pay every month — the generic
       route reserves them for settings.write (admin). products.write alone
       must not publish them through the demo import (audit F9). */
    const overrides = actor.role === "admin" ? null : await getRoleOverrides();
    const mayImportPlans = can(actor, "settings.write", overrides);

    /* Nothing to import INTO: answer with instructions instead of the generic
       "Supabase is not configured" 500. */
    if (!isDbConfigured()) {
      return fail(
        "ডেটাবেস সংযুক্ত নেই — আগে Supabase env vars (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY) বসান।",
        409
      );
    }

    const counts: ImportCounts = { categories: 0, products: 0, combos: 0, plans: 0, skipped: 0 };
    const failures: Failures = [];

    /* ── 1. categories ─────────────────────────────────────────────────────
       Products reference a category UUID, so the map has to be slug → id for
       BOTH the rows that already existed and the ones inserted here. */
    const categoryIdBySlug = new Map<string, string>();
    try {
      const { data: current, error } = await db().from("categories").select("id, slug");
      if (error) throw error;
      for (const row of (current ?? []) as { id: string; slug: string }[]) {
        categoryIdBySlug.set(row.slug, row.id);
      }

      const missing = FALLBACK_CATEGORIES.filter((c) => !categoryIdBySlug.has(c.slug));
      counts.skipped += FALLBACK_CATEGORIES.length - missing.length;

      if (missing.length) {
        const { data, error: insertError } = await db()
          .from("categories")
          .insert(
            missing.map((c) => ({
              slug: c.slug,
              name_bn: c.name_bn,
              name_en: c.name_en,
              description_bn: c.description_bn,
              icon: c.icon,
              image: c.image,
              sort_order: c.sort_order,
              is_active: c.is_active,
            }))
          )
          .select("id, slug");
        if (insertError) throw insertError;
        for (const row of (data ?? []) as { id: string; slug: string }[]) {
          categoryIdBySlug.set(row.slug, row.id);
        }
        counts.categories = (data ?? []).length;
      }
    } catch (error) {
      failures.push(`ক্যাটাগরি: ${(error as Error).message}`);
    }

    /* ── 2. products ─────────────────────────────────────────────────────── */
    try {
      const known = await existingSlugs(
        "products",
        FALLBACK_PRODUCTS.map((p) => p.slug)
      );
      counts.skipped += FALLBACK_PRODUCTS.filter((p) => known.has(p.slug)).length;

      const rows = FALLBACK_PRODUCTS.filter((p) => !known.has(p.slug)).map((p) => ({
        slug: p.slug,
        /* The demo product's category_id is the demo category SLUG. A product
           whose category could not be created lands in "no category" rather
           than failing the whole import — it stays visible and editable. */
        category_id: (p.category_id ? categoryIdBySlug.get(p.category_id) : null) ?? null,
        name_bn: p.name_bn,
        name_en: p.name_en ?? "",
        description_bn: p.description_bn,
        unit: p.unit,
        unit_en: p.unit_en ?? "kg",
        price: p.price,
        compare_price: p.compare_price,
        stock: p.stock,
        image: p.image,
        images: [],
        farm_source_bn: p.farm_source_bn,
        harvest_date: p.harvest_date,
        badge_bn: p.badge_bn,
        rating: p.rating ?? 0,
        review_count: p.review_count ?? 0,
        is_featured: p.is_featured,
        is_active: p.is_active,
        /* The seed is trustworthy content, not a seller submission. */
        approval_status: "approved" as const,
      }));

      if (rows.length) {
        const { error } = await db().from("products").insert(rows);
        if (error) throw error;
        counts.products = rows.length;
      }
    } catch (error) {
      failures.push(`পণ্য: ${(error as Error).message}`);
    }

    /* ── 3. combos ───────────────────────────────────────────────────────── */
    try {
      const known = await existingSlugs(
        "combos",
        FALLBACK_COMBOS.map((c) => c.slug)
      );
      counts.skipped += FALLBACK_COMBOS.filter((c) => known.has(c.slug)).length;

      const rows = FALLBACK_COMBOS.filter((c) => !known.has(c.slug)).map((c) => ({
        slug: c.slug,
        name_bn: c.name_bn,
        name_en: c.name_en ?? null,
        description_bn: c.description_bn,
        kind: c.kind,
        price: c.price,
        original_price: c.original_price,
        contents: c.contents,
        image: c.image,
        is_active: c.is_active,
        sort_order: c.sort_order ?? 0,
      }));

      if (rows.length) {
        const { error } = await db().from("combos").insert(rows);
        if (error) throw error;
        counts.combos = rows.length;
      }
    } catch (error) {
      failures.push(`কম্বো: ${(error as Error).message}`);
    }

    /* ── 4. monthly packages (ফুড প্ল্যান) ───────────────────────────────── */
    let plansSkippedForPermission = false;
    if (!mayImportPlans) {
      plansSkippedForPermission = true;
    } else try {
      const known = await existingSlugs(
        "subscription_plans",
        FALLBACK_PACKAGES.map((p) => p.slug)
      );
      counts.skipped += FALLBACK_PACKAGES.filter((p) => known.has(p.slug)).length;

      const rows = FALLBACK_PACKAGES.filter((p) => !known.has(p.slug)).map((p) => ({
        slug: p.slug,
        name_bn: p.name_bn,
        name_en: p.name_en ?? null,
        members_label: p.members_label,
        members_min: p.members_min,
        members_max: p.members_max,
        price_monthly: p.price_monthly,
        saving_label: p.saving_label,
        features: p.features,
        image: p.image,
        is_popular: p.is_popular,
        is_active: p.is_active,
        sort_order: p.sort_order ?? 0,
      }));

      if (rows.length) {
        const { error } = await db().from("subscription_plans").insert(rows);
        if (error) throw error;
        counts.plans = rows.length;
      }
    } catch (error) {
      failures.push(`ফুড প্ল্যান: ${(error as Error).message}`);
    }

    invalidateCatalogue();

    const imported =
      counts.categories + counts.products + counts.combos + counts.plans;

    await recordAudit({
      actor,
      action: "create",
      entity: "products",
      entityId: null,
      diff: { demoImport: { from: null, to: counts } },
      meta: { source: "fallback-catalog", failures },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    if (!imported && failures.length) {
      return fail(
        `ডেমো ক্যাটালগ আমদানি করা যায়নি — ${failures.join(" · ")}`,
        500
      );
    }

    const planNote = plansSkippedForPermission
      ? " ফুড প্ল্যান যোগ করা হয়নি — দাম ঠিক করা অ্যাডমিনের কাজ।"
      : "";
    return ok({
      ...counts,
      imported,
      failures,
      plansSkipped: plansSkippedForPermission,
      message:
        (imported
          ? `${imported}টি সারি ডেটাবেসে যোগ হয়েছে — এখন সবগুলো এডিট করা যাবে।`
          : "সব ডেমো সারি আগেই ডেটাবেসে আছে — কিছু যোগ করার দরকার হয়নি।") + planNote,
    });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401) return fail("অনুমতি নেই", 401);
    if (status === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}
