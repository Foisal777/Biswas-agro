import { z } from "zod";
import { dbDynamic } from "@/lib/db";
import { canDeleteRecords, clientIp, created, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const tagSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_-]{1,39}$/, "স্লাগ শুধু ছোট ইংরেজি অক্ষর, সংখ্যা, - বা _ হতে হবে"),
  label_bn: z.string().trim().min(1, "বাংলা নাম লিখুন").max(40),
  label_en: z.string().trim().max(40).optional().or(z.literal("")),
  sentiment: z.enum(["positive", "neutral", "negative"]).default("positive"),
  sort_order: z.coerce.number().int().min(0).max(999).default(0),
});

export async function GET() {
  try {
    await requirePermission("reviews.moderate");
    const { data, error } = await dbDynamic()
      .from("review_tags")
      .select("slug, label_bn, label_en, sentiment, sort_order")
      .order("sort_order", { ascending: true })
      .order("slug", { ascending: true });
    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("reviews.moderate");
    const body = tagSchema.parse(await req.json());
    const { data, error } = await dbDynamic()
      .from("review_tags")
      .insert({
        slug: body.slug,
        label_bn: body.label_bn,
        label_en: body.label_en || "",
        sentiment: body.sentiment,
        sort_order: body.sort_order,
      })
      .select("slug, label_bn, label_en, sentiment, sort_order")
      .single();
    if (error) throw error;

    await recordAudit({
      actor,
      action: "create",
      entity: "review_tags",
      entityId: body.slug,
      diff: body,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return created(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("reviews.moderate");
    const body = tagSchema.parse(await req.json());
    const { data, error } = await dbDynamic()
      .from("review_tags")
      .update({
        label_bn: body.label_bn,
        label_en: body.label_en || "",
        sentiment: body.sentiment,
        sort_order: body.sort_order,
      })
      .eq("slug", body.slug)
      .select("slug, label_bn, label_en, sentiment, sort_order")
      .maybeSingle();
    if (error) throw error;
    if (!data) return fail("ট্যাগ পাওয়া যায়নি", 404);

    await recordAudit({
      actor,
      action: "update",
      entity: "review_tags",
      entityId: body.slug,
      diff: body,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("reviews.moderate");
    if (!(await canDeleteRecords(actor))) {
      return fail("রিভিউ ট্যাগ ডিলিট করার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }
    const slug = new URL(req.url).searchParams.get("slug") ?? "";
    if (!slug) return fail("স্লাগ প্রয়োজন", 400);

    const { error } = await dbDynamic().from("review_tags").delete().eq("slug", slug);
    if (error) throw error;

    await recordAudit({
      actor,
      action: "delete",
      entity: "review_tags",
      entityId: slug,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok({ slug });
  } catch (error) {
    return handleError(error);
  }
}
