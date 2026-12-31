import { z } from "zod";
import { db, dbDynamic } from "@/lib/db";
import { clientIp, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";
import {
  CONFIGURABLE_ROLES,
  PERMISSIONS,
  RESERVED_ROLE_SLUGS,
  ROLE_SLUG_RE,
  isValidRoleSlug,
  type Permission,
} from "@/lib/permissions";
import { getRoleAccessSummary } from "@/lib/role-access";
import { syncAuthRoleMetadata } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   /api/foisal/access — dynamic roles + per-role permissions
   --------------------------------------------------------------------------
   GET     catalog + defaults + overrides + built-in & custom roles summary
   POST    create a new custom role (admin only, team.role)
   PATCH   rename / update description of a custom role (admin only, team.role)
   PUT     save permission grants/revokes for staff, manager, seller, or custom role
   DELETE  ?deleteRole=<slug>  → delete custom role & demote assigned accounts
           ?role=<slug>        → reset role permissions to default (or empty)
   ========================================================================== */

const saveSchema = z.object({
  role: z.string().trim().toLowerCase().min(2).max(32),
  grants: z.array(z.string()).max(PERMISSIONS.length).default([]),
  revokes: z.array(z.string()).max(PERMISSIONS.length).default([]),
});

const createRoleSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  label_bn: z.string().trim().min(2, "রোলের বাংলা নাম লিখুন").max(60),
  label_en: z
    .string()
    .trim()
    .max(60)
    .optional()
    .or(z.literal("")),
  description_bn: z
    .string()
    .trim()
    .max(200)
    .optional()
    .or(z.literal("")),
  clone_from: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .or(z.literal("")),
});

const updateRoleSchema = z.object({
  slug: z.string().trim().toLowerCase().min(2).max(32),
  label_bn: z.string().trim().min(2, "রোলের বাংলা নাম লিখুন").max(60),
  label_en: z.string().trim().max(60).optional().or(z.literal("")),
  description_bn: z.string().trim().max(200).optional().or(z.literal("")),
});

type CatalogRow = {
  permission: string;
  group_key: string;
  group_bn: string;
  label_bn: string;
  hint_bn: string | null;
  is_sensitive: boolean;
  sort_order: number;
};

type OverrideRow = { role: string; permission: string; is_granted: boolean };

function slugifyRole(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^[0-9]+/, "")
    .slice(0, 32);
  if (ascii.length >= 2 && ROLE_SLUG_RE.test(ascii) && !(RESERVED_ROLE_SLUGS as readonly string[]).includes(ascii)) {
    return ascii;
  }
  return `role_${Date.now().toString(36).slice(-6)}`;
}

/** The built-in defaults, straight from the database. */
async function defaults(): Promise<Record<string, string[]>> {
  const { data, error } = await db().rpc("role_permission_defaults" as never);
  if (error) throw error;

  const out: Record<string, string[]> = { staff: [], manager: [], seller: [] };
  for (const row of (data ?? []) as { role: string; permission: string }[]) {
    (out[row.role] ??= []).push(row.permission);
  }
  return out;
}

async function catalogKeys(): Promise<Set<string>> {
  const { data } = await db().from("permission_catalog").select("permission");
  return new Set((data ?? []).map((r) => String(r.permission)));
}

async function isKnownConfigurableRole(slug: string): Promise<boolean> {
  if (!isValidRoleSlug(slug)) return false;
  if ((CONFIGURABLE_ROLES as readonly string[]).includes(slug)) return true;
  const { data } = await dbDynamic()
    .from("custom_roles")
    .select("slug")
    .eq("slug", slug)
    .maybeSingle();
  return Boolean(data);
}

export async function GET() {
  try {
    await requirePermission("team.read");

    const [{ data: catalog, error: catalogError }, { data: overrides, error: overrideError }, base, roles] =
      await Promise.all([
        db()
          .from("permission_catalog")
          .select("permission, group_key, group_bn, label_bn, hint_bn, is_sensitive, sort_order")
          .order("group_key")
          .order("sort_order"),
        db().from("role_permissions").select("role, permission, is_granted"),
        defaults(),
        getRoleAccessSummary(),
      ]);

    if (catalogError) throw catalogError;
    if (overrideError) throw overrideError;

    return ok({
      catalog: (catalog ?? []) as CatalogRow[],
      defaults: base,
      overrides: (overrides ?? []) as OverrideRow[],
      roles,
      configurable: CONFIGURABLE_ROLES,
    });
  } catch (error) {
    return handleError(error);
  }
}

/** Create a brand-new custom role (optionally cloning permissions from another role). */
export async function POST(req: Request) {
  try {
    const actor = await requirePermission("team.role");
    const parsed = createRoleSchema.parse(await req.json());

    const slug = parsed.slug ? parsed.slug.replace(/[^a-z0-9_]/g, "_").replace(/^_+|_+$/g, "") : slugifyRole(parsed.label_en || parsed.label_bn);

    if (!ROLE_SLUG_RE.test(slug)) {
      return fail("রোল স্লাগ ছোট হাতের ইংরেজি অক্ষর, সংখ্যা বা _ দিয়ে ২–৩২ অক্ষরের হতে হবে (যেমন: delivery_man)", 422);
    }
    if ((RESERVED_ROLE_SLUGS as readonly string[]).includes(slug)) {
      return fail("এই রোল নামটি সিস্টেমে সংরক্ষিত — অন্য একটি নাম দিন", 422);
    }

    const { data: existing } = await dbDynamic()
      .from("custom_roles")
      .select("slug")
      .eq("slug", slug)
      .maybeSingle();
    if (existing) {
      return fail("এই নামের রোল ইতিমধ্যেই আছে", 409);
    }

    const { data: createdRole, error: insertError } = await dbDynamic()
      .from("custom_roles")
      .insert({
        slug,
        label_bn: parsed.label_bn,
        label_en: parsed.label_en || null,
        description_bn: parsed.description_bn || null,
        sort_order: 100,
        created_by: actor.id,
      })
      .select("slug, label_bn, label_en, description_bn, sort_order")
      .single();

    if (insertError) throw insertError;

    /* Optionally clone permissions from an existing role (`staff`, `manager`, `seller`, or custom role). */
    let clonedPermissions: string[] = [];
    let cloneError: string | null = null;
    if (parsed.clone_from && parsed.clone_from !== "none" && isValidRoleSlug(parsed.clone_from)) {
      const [{ data: base }, { data: ov }, validCatalog] = await Promise.all([
        db().rpc("role_permission_defaults" as never),
        db().from("role_permissions").select("permission, is_granted").eq("role", parsed.clone_from),
        catalogKeys(),
      ]);
      const effective = new Set<string>();
      for (const row of (base ?? []) as { role: string; permission: string }[]) {
        if (row.role === parsed.clone_from && validCatalog.has(row.permission)) effective.add(row.permission);
      }
      for (const row of (ov ?? []) as { permission: string; is_granted: boolean }[]) {
        if (!validCatalog.has(row.permission)) continue;
        if (row.is_granted) effective.add(row.permission);
        else effective.delete(row.permission);
      }
      clonedPermissions = [...effective];

      if (clonedPermissions.length > 0) {
        const { error: permError } = await db().rpc("role_permissions_set" as never, {
          p_role: slug,
          p_grants: clonedPermissions,
          p_revokes: [],
          p_actor: actor.id,
        } as never);
        if (permError) {
          /* Surface it: the role exists but holds nothing, and the editor must
             say so instead of showing the cloned set as saved. */
          console.warn("[access] clone permissions failed:", permError.message);
          cloneError = "রোল তৈরি হয়েছে, কিন্তু অনুমতি কপি করা যায়নি — নিচে থেকে অনুমতি দিয়ে সেভ করুন";
          clonedPermissions = [];
        }
      }
    }

    await recordAudit({
      actor,
      action: "create",
      entity: "custom_roles",
      entityId: slug,
      diff: { label_bn: parsed.label_bn, label_en: parsed.label_en || null, clonedPermissions, cloneError },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok({ role: createdRole, effective: clonedPermissions, cloneError }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

/** Rename / update label or description of a custom role. */
export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("team.role");
    const parsed = updateRoleSchema.parse(await req.json());

    if ((RESERVED_ROLE_SLUGS as readonly string[]).includes(parsed.slug)) {
      return fail("সিস্টেম রোলের নাম বদলানো যায় না", 422);
    }

    const { data, error } = await dbDynamic()
      .from("custom_roles")
      .update({
        label_bn: parsed.label_bn,
        label_en: parsed.label_en || null,
        description_bn: parsed.description_bn || null,
        updated_at: new Date().toISOString(),
      })
      .eq("slug", parsed.slug)
      .select("slug, label_bn, label_en, description_bn")
      .maybeSingle();

    if (error) throw error;
    if (!data) return fail("রোলটি পাওয়া যায়নি", 404);

    await recordAudit({
      actor,
      action: "update",
      entity: "custom_roles",
      entityId: parsed.slug,
      diff: { label_bn: parsed.label_bn, label_en: parsed.label_en || null, description_bn: parsed.description_bn || null },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function PUT(req: Request) {
  try {
    const actor = await requirePermission("team.role");
    const parsed = saveSchema.parse(await req.json());

    if (parsed.role === "admin") {
      return fail("অ্যাডমিন রোল বদলানো যায় না", 422);
    }
    if (!(await isKnownConfigurableRole(parsed.role))) {
      return fail("রোলটি পাওয়া যায়নি", 404);
    }

    const validCatalog = await catalogKeys();
    const knownAll = new Set<string>(PERMISSIONS);
    const unknown = [...parsed.grants, ...parsed.revokes].filter((p) => !knownAll.has(p));
    if (unknown.length) {
      return fail(`অজানা অনুমতি: ${unknown.join(", ")}`, 422);
    }

    const grants = parsed.grants.filter((p) => validCatalog.has(p));
    const revokes = parsed.revokes.filter((p) => validCatalog.has(p));

    const { data, error } = await db().rpc("role_permissions_set" as never, {
      p_role: parsed.role,
      p_grants: grants,
      p_revokes: revokes,
      p_actor: actor.id,
    } as never);

    if (error) {
      const message = error.message ?? "";
      if (/PERMISSION_BAD_ROLE/.test(message)) return fail("অ্যাডমিন রোল বা অজানা রোল বদলানো যায় না", 422);
      if (/PERMISSION_ADMIN_ONLY/.test(message)) return fail("শুধু অ্যাডমিন এই সেটিং বদলাতে পারে", 403);
      if (/PERMISSION_UNKNOWN/.test(message)) return fail("অজানা অনুমতি পাঠানো হয়েছে", 422);
      if (/PERMISSION_CONFLICT/.test(message)) return fail("একই অনুমতি দেওয়া ও কাড়া — একটাই বেছে নিন", 422);
      throw error;
    }

    await recordAudit({
      actor,
      action: "update",
      entity: "role_permissions",
      entityId: parsed.role,
      diff: {
        grants,
        revokes,
        effective: (data as { effective?: string[] } | null)?.effective ?? null,
      },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok(data);
  } catch (error) {
    return handleError(error);
  }
}

/**
 * DELETE:
 *   ?deleteRole=<slug>  → permanently delete a custom role & demote affected users to customer
 *   ?role=<slug>        → reset a role's permissions to defaults (or empty for seller/custom)
 */
export async function DELETE(req: Request) {
  try {
    const actor = await requirePermission("team.role");
    if (actor.role !== "admin") {
      return fail("রোল বা পারমিশন ডিলিট/রিসেট করার অনুমতি শুধু মেইন অ্যাডমিনের।", 403);
    }
    const params = new URL(req.url).searchParams;
    const deleteRole = (params.get("deleteRole") ?? "").trim().toLowerCase();

    if (deleteRole) {
      if ((RESERVED_ROLE_SLUGS as readonly string[]).includes(deleteRole)) {
        return fail("সিস্টেম রোল (admin, staff, manager, seller) মুছে ফেলা যাবে না", 422);
      }

      const { data: existing } = await dbDynamic()
        .from("custom_roles")
        .select("slug, label_bn")
        .eq("slug", deleteRole)
        .maybeSingle();
      if (!existing) return fail("রোলটি পাওয়া যায়নি", 404);

      /* Safety first: demote anyone holding this custom role to `customer` BEFORE deleting
         so nobody silently falls back to default `staff` permissions! */
      const { data: affected } = await dbDynamic()
        .from("profiles")
        .select("id")
        .eq("custom_role", deleteRole);

      const affectedIds = ((affected ?? []) as { id: string }[]).map((r) => r.id);
      if (affectedIds.length > 0) {
        const { error: demoteError } = await dbDynamic()
          .from("profiles")
          .update({ role: "customer", custom_role: null })
          .in("id", affectedIds);
        if (demoteError) throw demoteError;
      }

      /* The members were given app_metadata.role = "staff" when the custom
         role was assigned. Clear it too, so no fallback path can ever read
         them as plain staff again (audit F1). */
      const syncFailures: string[] = [];
      for (const id of affectedIds) {
        const syncError = await syncAuthRoleMetadata(id, "customer", null);
        if (syncError) syncFailures.push(id);
      }
      if (syncFailures.length) {
        console.error("[access] app_metadata reset failed for", syncFailures.length, "user(s)");
      }

      await db().from("role_permissions").delete().eq("role", deleteRole);
      const { error: delError } = await dbDynamic()
        .from("custom_roles")
        .delete()
        .eq("slug", deleteRole);
      if (delError) throw delError;

      await recordAudit({
        actor,
        action: "delete",
        entity: "custom_roles",
        entityId: deleteRole,
        diff: {
          label_bn: (existing as { label_bn?: string }).label_bn,
          demotedUsers: affectedIds.length,
          metadataSyncFailed: syncFailures,
        },
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      }).catch(() => undefined);

      return ok({ deleted: deleteRole, demotedUsers: affectedIds.length, metadataSyncFailed: syncFailures.length });
    }

    const role = (params.get("role") ?? "").trim().toLowerCase();
    if (!(await isKnownConfigurableRole(role))) {
      return fail("রোল সঠিক নয়", 422);
    }

    const { data, error } = await db().rpc("role_permissions_reset" as never, {
      p_role: role,
      p_actor: actor.id,
    } as never);
    if (error) throw error;

    await recordAudit({
      actor,
      action: "update",
      entity: "role_permissions",
      entityId: role,
      diff: { reset: true, effective: (data as { effective?: string[] } | null)?.effective ?? null },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    }).catch(() => undefined);

    return ok(data);
  } catch (error) {
    return handleError(error);
  }
}

export type AccessPayload = {
  catalog: (CatalogRow & { permission: Permission })[];
  defaults: Record<string, string[]>;
  overrides: OverrideRow[];
};
