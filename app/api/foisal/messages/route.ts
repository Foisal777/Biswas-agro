import { z } from "zod";
import { dbDynamic } from "@/lib/db";
import { canDeleteRecords, clientIp, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const patchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["new", "read", "replied", "archived"]),
});

export async function GET() {
  try {
    await requirePermission("complaints.handle");
    const { data, error } = await dbDynamic()
      .from("contact_messages")
      .select("id, name, email, phone, message, status, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("complaints.handle");
    const body = patchSchema.parse(await req.json());
    const { data, error } = await dbDynamic()
      .from("contact_messages")
      .update({ status: body.status })
      .eq("id", body.id)
      .select("id, status")
      .maybeSingle();
    if (error) throw error;
    if (!data) return fail("মেসেজ পাওয়া যায়নি", 404);

    await recordAudit({
      actor,
      action: "update",
      entity: "contact_messages",
      entityId: body.id,
      diff: { status: body.status },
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
    const actor = await requirePermission("complaints.handle");
    if (!(await canDeleteRecords(actor))) {
      return fail("মেসেজ ডিলিট করার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!id) return fail("আইডি প্রয়োজন", 400);

    const { error } = await dbDynamic().from("contact_messages").delete().eq("id", id);
    if (error) throw error;

    await recordAudit({
      actor,
      action: "delete",
      entity: "contact_messages",
      entityId: id,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok({ id });
  } catch (error) {
    return handleError(error);
  }
}
