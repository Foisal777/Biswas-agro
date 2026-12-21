import { z } from "zod";
import { dbDynamic } from "@/lib/db";
import { canDeleteRecords, clientIp, created, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const addSchema = z.object({
  email: z.string().trim().toLowerCase().email("সঠিক ইমেইল দিন"),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  is_active: z.boolean(),
});

export async function GET() {
  try {
    await requirePermission("content.write");
    const { data, error } = await dbDynamic()
      .from("newsletter_subscribers")
      .select("id, email, is_active, created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("content.write");
    const body = addSchema.parse(await req.json());
    const { data, error } = await dbDynamic()
      .from("newsletter_subscribers")
      .upsert({ email: body.email, is_active: true }, { onConflict: "email" })
      .select("id, email, is_active, created_at")
      .single();
    if (error) throw error;

    await recordAudit({
      actor,
      action: "create",
      entity: "newsletter_subscribers",
      entityId: String((data as { id?: string }).id ?? body.email),
      diff: { email: body.email },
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
    const actor = await requirePermission("content.write");
    const body = patchSchema.parse(await req.json());
    const { data, error } = await dbDynamic()
      .from("newsletter_subscribers")
      .update({ is_active: body.is_active })
      .eq("id", body.id)
      .select("id, email, is_active, created_at")
      .maybeSingle();
    if (error) throw error;
    if (!data) return fail("সাবস্ক্রাইবার পাওয়া যায়নি", 404);

    await recordAudit({
      actor,
      action: "update",
      entity: "newsletter_subscribers",
      entityId: body.id,
      diff: { is_active: body.is_active },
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
    const actor = await requirePermission("content.write");
    if (!(await canDeleteRecords(actor))) {
      return fail("সাবস্ক্রাইবার ডিলিট করার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!id) return fail("আইডি প্রয়োজন", 400);

    const { error } = await dbDynamic().from("newsletter_subscribers").delete().eq("id", id);
    if (error) throw error;

    await recordAudit({
      actor,
      action: "delete",
      entity: "newsletter_subscribers",
      entityId: id,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok({ id });
  } catch (error) {
    return handleError(error);
  }
}
