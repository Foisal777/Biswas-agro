import type { UserRole } from "./types";
import type { SessionUser } from "./session";

/* ==========================================================================
   Scoped permissions (section F)
   --------------------------------------------------------------------------
   One source of truth for "may this person do X". The UI hides what a role
   cannot do, but the API is what actually enforces it — every mutating route
   calls `requirePermission()` / `can()`, never a bare `role === "admin"`.

     customer  buy, review, complain
     premium   + livestream
     seller    own products + own orders only (never global money/team)
     staff     content, catalogue, reviews, FAQ, media — no money, no team
     manager   staff + orders, sellers, payouts, reports, coupons
     admin     everything, including team and settings

   Adding a permission = adding a key here and one line in ROLES. Adding a
   route that forgets the check is caught by scripts/audit-permissions.mjs.
   ========================================================================== */

export const PERMISSIONS = [
  /* ---- housekeeping: what each role can see in the admin shell ---- */
  "admin.access", // may open the panel at all
  "dashboard.view",
  "reports.view",

  /* ---- catalogue ---- */
  "products.read",
  "products.write",
  "categories.write",
  "combos.write",
  "inventory.write",

  /* ---- orders & money ---- */
  "orders.read",
  "orders.write",
  "orders.refund",
  "orders.lookup",
  "subscriptions.manage",
  "coupons.write",
  "payouts.read",
  "payouts.write",
  /** Managing the payment receiving methods (numbers, names, instructions).
   *  Deliberately admin-only: these are the numbers customers send money to. */
  "payments.manage",

  /* ---- people ---- */
  "customers.read",
  "sellers.read",
  "sellers.approve",
  "team.read",
  "team.invite",
  "team.role", // change someone else's role
  "team.suspend",

  /* ---- content ---- */
  "content.write", // blog, CMS pages, banners, FAQ
  "seo.write",
  "media.write",
  /** homepage section order + hero slides */
  "content.layout",
  /** social links in the header/footer/contact */
  "content.social",

  /* ---- moderation & premium ---- */
  "reviews.moderate",
  "complaints.handle",
  /** Live chat: see every incoming chat, claim one, reply to it. Read is open
   *  to all staff — the claim is what decides who may type (see chat_claim()). */
  "chats.handle",
  "cams.manage",
  "premium.manage",

  /* ---- dangerous ---- */
  "records.delete",
  "settings.write",
  "audit.read",
  "data.export",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Built-in roles whose panel permissions an admin may configure. `admin` is never configurable. */
export const CONFIGURABLE_ROLES = ["staff", "manager", "seller"] as const;
export type ConfigurableRole = (typeof CONFIGURABLE_ROLES)[number];

/** Safe regex matching any valid role slug stored in `custom_roles` or `role_permissions`. */
export const ROLE_SLUG_RE = /^[a-z][a-z0-9_]{1,31}$/;
export const RESERVED_ROLE_SLUGS = ["admin", "customer", "premium", "staff", "manager", "seller"] as const;

export function isValidRoleSlug(slug: string | null | undefined): boolean {
  return typeof slug === "string" && slug !== "admin" && ROLE_SLUG_RE.test(slug);
}

/**
 * Custom role metadata stored in `public.custom_roles`.
 */
export type CustomRoleRecord = {
  slug: string;
  label_bn: string;
  label_en: string | null;
  description_bn: string | null;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
};

/**
 * What the admin has changed, as stored in `public.role_permissions`.
 *
 * For built-in `staff` / `manager`, only the DIFFERENCES from the defaults
 * below are present. For `seller` and custom roles (e.g. `delivery_man`),
 * defaults are EMPTY — only explicit `true` entries grant panel access.
 *
 *   {
 *     staff: { "settings.write": true, "products.write": false },
 *     delivery_man: { "orders.read": true, "orders.write": true },
 *   }
 */
export type RolePermissionOverrides = Record<string, Partial<Record<Permission, boolean>>>;

const STAFF: Permission[] = [
  "admin.access",
  "dashboard.view",
  "products.read",
  "products.write",
  "categories.write",
  "combos.write",
  "inventory.write",
  "orders.read",
  "content.write",
  "seo.write",
  "media.write",
  "reviews.moderate",
  "complaints.handle",
  "chats.handle",
  "customers.read",
  "sellers.read",
  "cams.manage",
  "content.layout",
  "content.social",
];

const MANAGER: Permission[] = [
  ...STAFF,
  "reports.view",
  "orders.write",
  "orders.refund",
  "orders.lookup",
  "subscriptions.manage",
  "coupons.write",
  "payouts.read",
  "payouts.write",
  "sellers.approve",
  "premium.manage",
  "team.read",
  "audit.read",
  "data.export",
  "content.layout",
  "content.social",
];

const ADMIN: Permission[] = [
  ...MANAGER,
  // Managing the payment receiving numbers is the single highest-value action
  // in the panel — only an admin holds it.
  "payments.manage",
  "team.invite",
  "team.role",
  "team.suspend",
  "settings.write",
];

/** What each role may do. Keyed by role so a typo in a role string fails closed. */
const ROLE_PERMISSIONS: Record<string, ReadonlySet<Permission>> = {
  admin: new Set(ADMIN),
  manager: new Set(MANAGER),
  staff: new Set(STAFF),
};

export const STAFF_ROLES: UserRole[] = ["staff", "manager", "admin"];

export function isStaffRole(role: UserRole | null | undefined, customRole?: string | null): boolean {
  if (role && STAFF_ROLES.includes(role)) return true;
  if (role === "seller") return true;
  return Boolean(customRole && isValidRoleSlug(customRole));
}

/** Determine which permission key applies for this user (`customRole` replaces base defaults). */
export function effectiveRoleKey(
  role: UserRole | null | undefined,
  customRole?: string | null
): string | null {
  if (!role) return null;
  if (role === "admin") return "admin";
  if (customRole && isValidRoleSlug(customRole)) return customRole;
  return role;
}

/**
 * Does this session hold the permission? Unknown roles get nothing.
 *
 * `overrides` is the admin's configuration from `role_permissions`. It applies
 * to staff, manager, seller, and custom roles — an admin's answer is always yes,
 * so a stray row for 'admin' could never lock the owner out of their own panel.
 * Custom roles and `seller` have NO built-in panel defaults (fail closed).
 */
export function can(
  user: SessionUser | null | undefined,
  permission: Permission,
  overrides?: RolePermissionOverrides | null
): boolean {
  if (!user) return false;
  return canForRole(user.role, permission, overrides, user.customRole);
}

export function isConfigurableRole(role: string | null | undefined): role is ConfigurableRole {
  return role === "staff" || role === "manager" || role === "seller";
}

export function canAny(
  user: SessionUser | null | undefined,
  permissions: Permission[],
  overrides?: RolePermissionOverrides | null
): boolean {
  return permissions.some((permission) => can(user, permission, overrides));
}

/**
 * Same question as `can()`, asked with a bare role (+ optional customRole slug).
 *
 * middleware runs on the Edge with only `profiles.role` and `profiles.custom_role`
 * in hand. Unknown roles and unconfigured custom roles get nothing — fail closed.
 */
export function canForRole(
  role: UserRole | null | undefined,
  permission: string,
  overrides?: RolePermissionOverrides | null,
  customRole?: string | null
): boolean {
  if (!role) return false;
  if (role === "admin") return true;

  const key = effectiveRoleKey(role, customRole);
  if (!key || key === "admin") return false;

  const decided = overrides?.[key]?.[permission as Permission];
  if (typeof decided === "boolean") return decided;

  /* Custom roles and `seller` NEVER inherit built-in staff defaults —
     only permissions explicitly toggled on by the admin apply. */
  if (customRole && isValidRoleSlug(customRole)) return false;

  const set = ROLE_PERMISSIONS[key];
  return !!set && set.has(permission as Permission);
}

/**
 * The built-in defaults, as data — the TypeScript twin of the SQL function
 * `public.role_permission_defaults()`. `seller` defaults to empty so nothing
 * opens in the admin panel for sellers until an admin explicitly grants it.
 */
export function rolePermissionDefaults(): Record<ConfigurableRole, Permission[]> {
  return { staff: [...STAFF], manager: [...MANAGER], seller: [] };
}

/** Bangla label for the role — used in the team table and the audit log. */
export function roleLabelBn(
  role: UserRole | string,
  customRole?: string | null,
  customRoles?: readonly CustomRoleRecord[]
): string {
  if (customRole) {
    const match = customRoles?.find((r) => r.slug === customRole);
    if (match) return match.label_bn;
    return customRole;
  }
  const directCustom = customRoles?.find((r) => r.slug === role);
  if (directCustom) return directCustom.label_bn;
  switch (role) {
    case "admin":
      return "অ্যাডমিন";
    case "manager":
      return "ম্যানেজার";
    case "staff":
      return "স্টাফ";
    case "seller":
      return "সেলার";
    case "premium":
      return "প্রিমিয়াম";
    default:
      return "কাস্টমার";
  }
}

/** English label for the role — matches `roleLabelBn`. */
export function roleLabelEn(
  role: UserRole | string,
  customRole?: string | null,
  customRoles?: readonly CustomRoleRecord[]
): string {
  const formatSlug = (slug: string) =>
    slug
      .split("_")
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");

  if (customRole) {
    const match = customRoles?.find((r) => r.slug === customRole);
    if (match) return match.label_en ?? match.label_bn;
    return formatSlug(customRole);
  }
  const directCustom = customRoles?.find((r) => r.slug === role);
  if (directCustom) return directCustom.label_en ?? directCustom.label_bn;
  switch (role) {
    case "admin":
      return "Admin";
    case "manager":
      return "Manager";
    case "staff":
      return "Staff";
    case "seller":
      return "Seller";
    case "premium":
      return "Premium";
    default:
      return "Customer";
  }
}

/** True for built-in team roles (`admin`, `manager`, `staff`) and any custom team role.
 *  Plain customers, premium subscribers, and default sellers (who use `/seller`) return false. */
export function hasPanelShortcut(
  role: UserRole | null | undefined,
  customRole?: string | null
): boolean {
  if (role && STAFF_ROLES.includes(role)) return true;
  return Boolean(customRole && isValidRoleSlug(customRole));
}

/** Localized panel title matching the account's role / custom designation.
 *  Examples: "অ্যাডমিন প্যানেল", "ম্যানেজার প্যানেল", "স্টাফ প্যানেল", "ডেলিভারি ম্যান প্যানেল". */
export function panelLabel(
  role: UserRole | string,
  customRole?: string | null,
  customRoles?: readonly CustomRoleRecord[]
): { bn: string; en: string } {
  const bnRole = roleLabelBn(role, customRole, customRoles);
  const enRole = roleLabelEn(role, customRole, customRoles);
  return {
    bn: `${bnRole} প্যানেল`,
    en: `${enRole} panel`,
  };
}

/** Resolve the panel title directly from a `SessionUser` (using hydrated custom-role
 *  labels when present, or looking up `customRoles` on the server). */
export function userPanelLabel(
  user: SessionUser,
  customRoles?: readonly CustomRoleRecord[]
): { bn: string; en: string } {
  if (user.customRole && user.customRoleLabelBn) {
    const enRole = user.customRoleLabelEn ?? user.customRoleLabelBn;
    return {
      bn: `${user.customRoleLabelBn} প্যানেল`,
      en: `${enRole} panel`,
    };
  }
  return panelLabel(user.role, user.customRole, customRoles);
}

/** Human-readable description shown in the role picker. */
export const ROLE_DESCRIPTIONS: { role: UserRole; label: string; hint: string }[] = [
  { role: "seller", label: "সেলার", hint: "অ্যাডমিন যে অনুমতি দেবেন শুধু সেগুলোই (ডিফল্টে বন্ধ)" },
  { role: "staff", label: "স্টাফ", hint: "কনটেন্ট, পণ্য, রিভিউ — টাকা বা টিম নয়" },
  { role: "manager", label: "ম্যানেজার", hint: "স্টাফ + অর্ডার, পেমেন্ট, সেলার, রিপোর্ট" },
  { role: "admin", label: "অ্যাডমিন", hint: "সব কিছু, টিম ও সেটিংস সহ" },
];
