import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { Json } from "@/lib/database.types";
import { canDeleteRecords, clientIp, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { getEditablePageRecord, revalidatePageContent } from "@/lib/page-content";
import {
  PAGE_SETTINGS_KEY,
  aboutPageSchema,
  defaultAboutPageContent,
  defaultFarmPageContent,
  farmPageSchema,
  type EditablePageSlug,
} from "@/lib/page-content-model";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   /api/foisal/pages/[slug] — full CRUD/reset for /farm and /about
   --------------------------------------------------------------------------
   Stored as JSONB rows in `public.site_settings` (`farm_page`, `about_page`).
   • GET    → read current saved content (or built-in defaults)
   • PUT    → validate & replace content (add/edit/reorder/hide/remove items)
   • DELETE → reset the page back to built-in defaults (requires delete perm)
   ========================================================================== */

function resolveSlug(raw: string): EditablePageSlug | null {
  if (raw === "farm" || raw === "about") return raw;
  return null;
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug: raw } = await params;
    const slug = resolveSlug(raw);
    if (!slug) return fail("অজানা পেজ", 404);

    await requirePermission("content.write");
    const record = await getEditablePageRecord(slug);
    return ok(record);
  } catch (error) {
    return handleError(error);
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug: raw } = await params;
    const slug = resolveSlug(raw);
    if (!slug) return fail("অজানা পেজ", 404);

    const actor = await requirePermission("content.write");
    const body = await req.json();
    const content = slug === "farm" ? farmPageSchema.parse(body) : aboutPageSchema.parse(body);

    const key = PAGE_SETTINGS_KEY[slug];
    const now = new Date().toISOString();
    const { data, error } = await db()
      .from("site_settings")
      .upsert(
        { key, value: content as unknown as Json, updated_at: now },
        { onConflict: "key" }
      )
      .select("updated_at")
      .single();

    if (error) throw error;

    revalidatePageContent(slug);
    revalidatePath(slug === "farm" ? "/farm" : "/about");

    await recordAudit({
      actor,
      action: "update",
      entity: "site_settings",
      entityId: key,
      diff: { page: slug },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => null);

    return ok({
      content,
      updatedAt: (data?.updated_at as string | null) ?? now,
      isDefault: false,
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug: raw } = await params;
    const slug = resolveSlug(raw);
    if (!slug) return fail("অজানা পেজ", 404);

    const actor = await requirePermission("content.write");
    if (!(await canDeleteRecords(actor))) {
      return fail(
        "ডিফল্টে রিসেট (মুছে ফেলা)-এর অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।",
        403
      );
    }

    const key = PAGE_SETTINGS_KEY[slug];
    const { error } = await db().from("site_settings").delete().eq("key", key);
    if (error) throw error;

    revalidatePageContent(slug);
    revalidatePath(slug === "farm" ? "/farm" : "/about");

    await recordAudit({
      actor,
      action: "delete",
      entity: "site_settings",
      entityId: key,
      diff: { page: slug, reset: true },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => null);

    return ok({
      content: slug === "farm" ? defaultFarmPageContent : defaultAboutPageContent,
      updatedAt: null,
      isDefault: true,
    });
  } catch (error) {
    return handleError(error);
  }
}
