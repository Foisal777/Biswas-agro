import { cache } from "react";
import { db, dbDynamic, isDbConfigured } from "./db";
import {
  CONFIGURABLE_ROLES,
  isValidRoleSlug,
  type ConfigurableRole,
  type CustomRoleRecord,
  type Permission,
  type RolePermissionOverrides,
} from "./permissions";

/* ==========================================================================
   lib/role-access.ts — the admin's per-role permission configuration
   --------------------------------------------------------------------------
   Reads both `public.role_permissions` (per-role overrides/grants) and
   `public.custom_roles` (admin-defined roles such as `delivery_man`,
   `accountant`, `warehouse`, etc.). `admin` is permanently immutable.
   ========================================================================== */

type RolePermissionsRow = { role: string; permission: string; is_granted: boolean };

function shape(rows: readonly RolePermissionsRow[]): RolePermissionOverrides {
  const out: RolePermissionOverrides = {};

  for (const row of rows) {
    if (!isValidRoleSlug(row.role)) continue;
    out[row.role] ??= {};
    out[row.role]![row.permission as Permission] = row.is_granted;
  }

  return out;
}

/**
 * Read the admin's configuration for every configurable role (built-in and custom).
 */
export const getRoleOverrides = cache(async (): Promise<RolePermissionOverrides> => {
  if (!isDbConfigured()) return {};

  try {
    const { data, error } = await db()
      .from("role_permissions")
      .select("role, permission, is_granted");

    if (error) {
      console.warn("[role-access] could not read role_permissions:", error.message);
      return {};
    }

    return shape((data ?? []) as RolePermissionsRow[]);
  } catch (problem) {
    console.warn("[role-access] role_permissions unavailable:", (problem as Error).message);
    return {};
  }
});

/**
 * Read all admin-created custom roles from `public.custom_roles`.
 */
export const getCustomRoles = cache(async (): Promise<CustomRoleRecord[]> => {
  if (!isDbConfigured()) return [];

  try {
    const { data, error } = await dbDynamic()
      .from("custom_roles")
      .select("slug, label_bn, label_en, description_bn, sort_order, created_at, updated_at")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) {
      console.warn("[role-access] could not read custom_roles:", error.message);
      return [];
    }

    return (data ?? []) as unknown as CustomRoleRecord[];
  } catch (problem) {
    console.warn("[role-access] custom_roles unavailable:", (problem as Error).message);
    return [];
  }
});

/**
 * Summary for /foisal/access: includes built-in configurable roles (`staff`,
 * `manager`, `seller`) plus every custom role created by the admin.
 */
export type RoleAccessSummary = {
  role: string;
  labelBn: string;
  labelEn?: string | null;
  descriptionBn?: string | null;
  isSystem: boolean;
  hasDefaults: boolean;
  memberCount: number;
  effective: Permission[];
  /** permission → true (granted on top of the default) / false (taken away) */
  overrides: Partial<Record<Permission, boolean>>;
  /** How many permissions differ from the role's default. */
  changed: number;
};

export const ROLE_LABEL_BN: Record<ConfigurableRole, string> = {
  staff: "স্টাফ",
  manager: "ম্যানেজার",
  seller: "সেলার",
};

const SYSTEM_DESC_BN: Record<ConfigurableRole, string> = {
  staff: "কনটেন্ট, পণ্য, রিভিউ ও চ্যাট — ডিফল্টে টাকা বা টিম বন্ধ",
  manager: "স্টাফ + অর্ডার, পেমেন্ট, সেলার ও রিপোর্ট",
  seller: "ডিফল্টে অ্যাডমিন প্যানেল বন্ধ — এখানে যেগুলো টিক দেবেন শুধু সেগুলোই খুলবে",
};

export async function getRoleAccessSummary(): Promise<RoleAccessSummary[]> {
  const { canForRole, rolePermissionDefaults } = await import("./permissions");
  const [overrides, customRoles] = await Promise.all([getRoleOverrides(), getCustomRoles()]);
  const defaults = rolePermissionDefaults();

  /* Count assigned members per role (best-effort; fails silently to 0). */
  const counts = new Map<string, number>();
  if (isDbConfigured()) {
    try {
      const { data } = await dbDynamic().from("profiles").select("role, custom_role");
      for (const row of (data ?? []) as Array<{ role?: string | null; custom_role?: string | null }>) {
        const key = row.custom_role || row.role;
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    } catch {
      /* ignore count read errors */
    }
  }

  const builtin: RoleAccessSummary[] = CONFIGURABLE_ROLES.map((role) => {
    const roleDefaults = defaults[role];
    const roleOverrides = overrides[role] ?? {};
    const list = roleDefaults
      .concat(Object.keys(roleOverrides) as Permission[])
      .filter((permission, index, all) => all.indexOf(permission) === index)
      .filter((permission) => canForRole(role, permission, overrides))
      .sort();

    return {
      role,
      labelBn: ROLE_LABEL_BN[role],
      labelEn: role === "staff" ? "Staff" : role === "manager" ? "Manager" : "Seller",
      descriptionBn: SYSTEM_DESC_BN[role],
      isSystem: true,
      hasDefaults: role !== "seller",
      memberCount: counts.get(role) ?? 0,
      effective: list,
      overrides: roleOverrides,
      changed: Object.keys(roleOverrides).length,
    };
  });

  const custom: RoleAccessSummary[] = customRoles.map((cr) => {
    const roleOverrides = overrides[cr.slug] ?? {};
    const list = (Object.keys(roleOverrides) as Permission[])
      .filter((permission) => roleOverrides[permission] === true)
      .sort();

    return {
      role: cr.slug,
      labelBn: cr.label_bn,
      labelEn: cr.label_en,
      descriptionBn: cr.description_bn,
      isSystem: false,
      hasDefaults: false,
      memberCount: counts.get(cr.slug) ?? 0,
      effective: list,
      overrides: roleOverrides,
      changed: list.length,
    };
  });

  return [...builtin, ...custom];
}
