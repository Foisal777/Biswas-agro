import { z } from "zod";
import { db, dbDynamic } from "@/lib/db";
import { ADMIN_LOGIN_PATH } from "@/lib/paths";
import { site } from "@/lib/site";
import { created, fail, handleError, ok, requirePermission } from "@/lib/api";
import { clientIp } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import { supabaseAdmin, syncAuthRoleMetadata } from "@/lib/supabase/server";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { isValidRoleSlug, RESERVED_ROLE_SLUGS } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const RANK: Record<string, number> = { customer: 0, premium: 0, seller: 0, staff: 1, manager: 2, admin: 3 };
const SYSTEM_ASSIGNABLE = ["customer", "seller", "staff", "manager", "admin"] as const;

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("সঠিক ইমেইল দিন"),
  full_name: z.string().trim().min(2, "নাম লিখুন").max(80),
  phone: z
    .string()
    .trim()
    .regex(/^01[3-9]\d{8}$/, "১১ ডিজিটের মোবাইল নম্বর দিন")
    .optional()
    .or(z.literal("")),
  role: z.string().trim().toLowerCase().min(2).max(32),
});

const roleSchema = z.object({
  userId: z.string().uuid(),
  role: z.string().trim().toLowerCase().min(2).max(32).optional(),
  is_active: z.boolean().optional(),
  full_name: z.string().trim().min(2, "নাম অন্তত ২ অক্ষর").max(80, "নাম ৮০ অক্ষরের মধ্যে").optional(),
});

/** Strictly higher rank is required (a manager cannot act on another
 *  manager, a staff/custom-role account cannot hand out "staff"). Only the
 *  admin may act on peers. Custom roles are stored with base role "staff",
 *  so they rank as staff here. */
function canActOn(actorRole: string, targetRole: string): boolean {
  if (actorRole === "admin") return true;
  const a = RANK[actorRole] ?? 0;
  const t = RANK[targetRole] ?? 99;
  return a > 0 && a > t;
}

/** Resolve any requested role string (`staff`, `seller`, `delivery_man`, etc.)
 *  into `{ baseRole, customRole }` stored on `public.profiles`. */
async function resolveRoleAssignment(
  requested: string,
  allowCustomer: boolean
): Promise<{ baseRole: "customer" | "seller" | "staff" | "manager" | "admin"; customRole: string | null } | null> {
  if ((SYSTEM_ASSIGNABLE as readonly string[]).includes(requested)) {
    if (requested === "customer" && !allowCustomer) return null;
    return {
      baseRole: requested as "customer" | "seller" | "staff" | "manager" | "admin",
      customRole: null,
    };
  }
  if (!isValidRoleSlug(requested) || (RESERVED_ROLE_SLUGS as readonly string[]).includes(requested)) {
    return null;
  }
  const { data } = await dbDynamic()
    .from("custom_roles")
    .select("slug")
    .eq("slug", requested)
    .maybeSingle();
  if (!data) return null;
  return { baseRole: "staff", customRole: requested };
}

export async function GET() {
  try {
    await requirePermission("team.read");
    const { data, error } = await db()
      .from("v_team_members")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("team.invite");
    const body = inviteSchema.parse(await req.json());

    const resolved = await resolveRoleAssignment(body.role, false);
    if (!resolved) return fail("সঠিক রোল নির্বাচন করুন", 422);

    if (!canActOn(actor.role, resolved.baseRole)) {
      return fail("নিজের চেয়ে বড় রোল দেওয়া যাবে না", 403);
    }

    if (!isSupabaseAdminConfigured) {
      return fail("Supabase Auth কনফিগার করা নেই — টিম মেম্বার যোগ করা যাবে না", 503);
    }

    let admin;
    try {
      admin = supabaseAdmin();
    } catch {
      return fail("সার্ভিস রোল কী নেই", 503);
    }

    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(body.email, {
      redirectTo: `${site.url}${ADMIN_LOGIN_PATH}`,
    });

    if (inviteError) {
      const duplicate = /already|exists|registered/i.test(inviteError.message);
      return fail(
        duplicate
          ? "এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট আছে — রোল পরিবর্তন করুন"
          : `ইনভাইট পাঠানো যায়নি: ${inviteError.message}`,
        409
      );
    }

    const authId = invited?.user?.id;
    if (!authId) return fail("ইনভাইট তৈরি হয়েছে কিন্তু ইউজার আইডি পাওয়া যায়নি", 500);

    const { data: profile, error: profileError } = await dbDynamic()
      .from("profiles")
      .upsert(
        {
          id: authId,
          full_name: body.full_name,
          phone: body.phone || null,
          role: resolved.baseRole,
          custom_role: resolved.customRole,
          language: "bn",
        },
        { onConflict: "id" }
      )
      .select("id, full_name, role, custom_role")
      .single();

    if (profileError) throw profileError;

    await recordAudit({
      actor,
      action: "invite",
      entity: "profiles",
      entityId: authId,
      diff: { email: body.email, role: resolved.baseRole, custom_role: resolved.customRole, full_name: body.full_name },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    return created(profile);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("team.role");
    const body = roleSchema.parse(await req.json());

    if (body.userId === actor.id) {
      return fail("নিজের রোল বা স্টেটাস নিজে বদলানো যাবে না", 403);
    }

    const { data: target, error: readError } = await dbDynamic()
      .from("profiles")
      .select("id, email, role, custom_role, is_active")
      .eq("id", body.userId)
      .maybeSingle();
    if (readError) throw readError;
    if (!target) return fail("টিম মেম্বার পাওয়া যায়নি", 404);

    const targetRow = target as {
      id: string;
      email: string | null;
      role: string | null;
      custom_role?: string | null;
      is_active: boolean | null;
    };
    const targetRole = String(targetRow.role ?? "customer");

    if (!canActOn(actor.role, targetRole)) {
      return fail("এই অ্যাকাউন্টের উপর আপনার অনুমতি নেই", 403);
    }

    const patch: {
      role?: "customer" | "seller" | "staff" | "manager" | "admin";
      custom_role?: string | null;
      is_active?: boolean;
      full_name?: string;
    } = {};

    if (body.role) {
      const resolved = await resolveRoleAssignment(body.role, true);
      if (!resolved) return fail("অজানা রোল নির্বাচন করা হয়েছে", 422);
      if (!canActOn(actor.role, resolved.baseRole)) {
        return fail("নিজের চেয়ে বড় রোল দেওয়া যাবে না", 403);
      }
      patch.role = resolved.baseRole;
      patch.custom_role = resolved.customRole;
    }

    if (typeof body.is_active === "boolean") patch.is_active = body.is_active;
    if (body.full_name) patch.full_name = body.full_name;
    if (!Object.keys(patch).length) return fail("পরিবর্তনের কিছু নেই", 400);

    const action = body.full_name && !body.role && typeof body.is_active !== "boolean" ? "rename" : body.role ? "role" : "suspend";

    /* A role change must also rewrite app_metadata.role; refuse up front when
       the service key is missing instead of leaving the two out of step. */
    if (patch.role && !isSupabaseAdminConfigured) {
      return fail("সার্ভিস রোল কী নেই — রোল বদলানো যাবে না", 503);
    }

    const { error } = await dbDynamic().from("profiles").update(patch).eq("id", body.userId);
    if (error) throw error;

    if (patch.role) {
      const syncError = await syncAuthRoleMetadata(body.userId, patch.role, patch.custom_role ?? null);
      if (syncError) {
        /* Roll the profile back so profile and auth metadata stay in step. */
        await dbDynamic()
          .from("profiles")
          .update({ role: targetRow.role ?? "customer", custom_role: targetRow.custom_role ?? null })
          .eq("id", body.userId);
        return fail(`রোল বদলানো যায়নি (লগইন তথ্য আপডেট ব্যর্থ): ${syncError}`, 502);
      }
    }

    let admin = null;
    try {
      admin = supabaseAdmin();
    } catch {
      /* ignore */
    }
    if (admin) {
      if (body.is_active === true) {
        const { error: unbanError } = await admin.auth.admin.updateUserById(body.userId, {
          ban_duration: "none",
        });
        if (unbanError) return fail(`অ্যাকাউন্ট চালু হয়েছে কিন্তু লগইন খোলা যায়নি: ${unbanError.message}`, 502);
      }
      if (body.is_active === false) {
        try {
          await admin.auth.admin.updateUserById(body.userId, { ban_duration: "876000h" });
        } catch {
          /* ignore */
        }
      }
    }

    await recordAudit({
      actor,
      action,
      entity: "profiles",
      entityId: body.userId,
      diff: {
        from: { role: targetRow.role, custom_role: targetRow.custom_role ?? null, is_active: targetRow.is_active },
        to: patch,
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    return ok(patch);
  } catch (error) {
    return handleError(error);
  }
}
