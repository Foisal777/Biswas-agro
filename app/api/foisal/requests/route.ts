import { z } from "zod";
import { dbDynamic } from "@/lib/db";
import {
  clientIp,
  created,
  fail,
  handleError,
  ok,
  rateLimitShared,
  requireAdmin,
  requirePermission,
  tooMany,
} from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { notify, notifyAdmins } from "@/lib/notify";
import { adminHref } from "@/lib/paths";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   /api/foisal/requests — Team → Main Admin delete/change request queue
   --------------------------------------------------------------------------
   Non-admin team members cannot permanently delete records (or perform
   restricted actions like cancelling orders / resetting seller payouts). They
   submit a request here; the main admin reviews, approves, or rejects it.

   GET     admin sees all; team members see only their own requests
   POST    any staff/custom-role panel member submits a request
   PATCH   admin only — approve or reject with optional admin_note
   DELETE  admin only — remove an old/resolved request record
   ========================================================================== */

const createSchema = z.object({
  request_type: z.enum(["delete", "change"]),
  entity: z.string().trim().min(1, "ধরন নির্বাচন করুন").max(80),
  entity_id: z.string().trim().max(120).optional().nullable(),
  entity_label: z.string().trim().max(200).optional().nullable(),
  reason: z
    .string()
    .trim()
    .min(2, "কেন মুছতে বা বদলাতে চান তা লিখুন")
    .max(1000, "কারণ ১০০০ অক্ষরের মধ্যে রাখুন"),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["approved", "rejected"]),
  admin_note: z.string().trim().max(1000).optional().nullable(),
});

type RequestRow = {
  id: string;
  requester_id: string;
  requester_name: string | null;
  requester_role: string;
  request_type: "delete" | "change";
  entity: string;
  entity_id: string | null;
  entity_label: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected";
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export async function GET(req: Request) {
  try {
    const user = await requirePermission("admin.access");
    const status = new URL(req.url).searchParams.get("status");

    let query = dbDynamic()
      .from("admin_change_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);

    if (user.role !== "admin") {
      query = query.eq("requester_id", user.id);
    }
    if (status === "pending" || status === "approved" || status === "rejected") {
      query = query.eq("status", status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return ok((data ?? []) as RequestRow[]);
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    /* Panel members only (audit F8): the old staff gate also let in every
       seller, even one with no panel access. A seller the admin granted panel
       access (admin.access in /foisal/access) still uses the request modal. */
    const actor = await requirePermission("admin.access");
    /* Every request pings every admin, so cap it per account across instances. */
    const limited = await rateLimitShared(`admin-change-request:${actor.id}`, 10, 10 * 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);
    const body = createSchema.parse(await req.json());

    const roleSlug = actor.customRoleLabelBn ?? actor.customRole ?? actor.role;
    const { data, error } = await dbDynamic()
      .from("admin_change_requests")
      .insert({
        requester_id: actor.id,
        requester_name: actor.name ?? actor.email ?? "টিম সদস্য",
        requester_role: roleSlug,
        request_type: body.request_type,
        entity: body.entity,
        entity_id: body.entity_id || null,
        entity_label: body.entity_label || null,
        reason: body.reason,
        status: "pending",
      })
      .select("*")
      .single();

    if (error) throw error;
    const row = data as RequestRow;

    await notifyAdmins({
      kind: "system",
      title:
        body.request_type === "delete"
          ? `ডিলিট অনুরোধ — ${body.entity_label || body.entity}`
          : `পরিবর্তনের অনুরোধ — ${body.entity_label || body.entity}`,
      body: `${row.requester_name ?? "টিম সদস্য"} (${roleSlug}): ${body.reason.slice(0, 140)}`,
      link: adminHref("requests"),
    }).catch(() => undefined);

    await recordAudit({
      actor,
      action: "create",
      entity: "admin_change_requests",
      entityId: row.id,
      diff: {
        request_type: body.request_type,
        target_entity: body.entity,
        target_id: body.entity_id ?? null,
        target_label: body.entity_label ?? null,
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return created(row);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requireAdmin();
    const body = patchSchema.parse(await req.json());

    const { data: before, error: readErr } = await dbDynamic()
      .from("admin_change_requests")
      .select("*")
      .eq("id", body.id)
      .maybeSingle();
    if (readErr) throw readErr;
    if (!before) return fail("অনুরোধ পাওয়া যায়নি", 404);

    const prev = before as RequestRow;
    const nowIso = new Date().toISOString();
    const { data, error } = await dbDynamic()
      .from("admin_change_requests")
      .update({
        status: body.status,
        admin_note: body.admin_note?.trim() || null,
        reviewed_by: admin.id,
        reviewed_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", body.id)
      .select("*")
      .single();
    if (error) throw error;

    await notify({
      userId: prev.requester_id,
      audience: "admin",
      kind: "system",
      title:
        body.status === "approved"
          ? `অনুরোধ অনুমোদিত — ${prev.entity_label || prev.entity}`
          : `অনুরোধ প্রত্যাখ্যাত — ${prev.entity_label || prev.entity}`,
      body: body.admin_note?.trim() || (body.status === "approved" ? "মেইন অ্যাডমিন আপনার অনুরোধ অনুমোদন করেছেন।" : "মেইন অ্যাডমিন আপনার অনুরোধ প্রত্যাখ্যান করেছেন।"),
      link: adminHref("requests"),
    }).catch(() => undefined);

    await recordAudit({
      actor: admin,
      action: body.status === "approved" ? "approve" : "reject",
      entity: "admin_change_requests",
      entityId: body.id,
      diff: { status: { from: prev.status, to: body.status }, admin_note: body.admin_note ?? null },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok(data as RequestRow);
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const admin = await requireAdmin();
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!z.string().uuid().safeParse(id).success) return fail("সঠিক অনুরোধ আইডি দিন", 400);

    const { error } = await dbDynamic().from("admin_change_requests").delete().eq("id", id);
    if (error) throw error;

    await recordAudit({
      actor: admin,
      action: "delete",
      entity: "admin_change_requests",
      entityId: id,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok({ deleted: id });
  } catch (error) {
    return handleError(error);
  }
}
