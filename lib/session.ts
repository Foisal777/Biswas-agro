import type { UserRole } from "./types";

/* ==========================================================================
   lib/session.ts — the shape of "who is signed in"
   --------------------------------------------------------------------------
   Derived from the Supabase session + the caller's own `profiles` row. There
   is no app-minted JWT any more: the id is the Supabase auth user id, which is
   also `profiles.id`. Anything that needs a role reads it from the database,
   never from a token.
   ========================================================================== */

export type SessionUser = {
  /** auth.users.id === profiles.id */
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: UserRole;
  /** Optional admin-created role slug from `public.custom_roles`. When set (and role !== 'admin'),
   *  permission checks evaluate against this custom role slug instead of the base role defaults. */
  customRole?: string | null;
  /** Display labels for `customRole` (loaded from `public.custom_roles`). */
  customRoleLabelBn?: string | null;
  customRoleLabelEn?: string | null;
  /** True when this account may open the management panel (/foisal). */
  canAccessPanel?: boolean;
  avatarUrl?: string | null;
  /** profiles.is_seller — has a seller application (any status). Drives the
   *  "সেলার ড্যাশবোর্ড" entry in the header menu. */
  isSeller?: boolean;
};

/** Safe slug check for admin-defined custom roles (lowercase snake_case, 2-32 chars). */
export function normalizeCustomRole(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,31}$/.test(trimmed)) return null;
  if (["admin", "customer", "premium", "staff", "manager", "seller"].includes(trimmed)) return null;
  return trimmed;
}

const ROLES: readonly UserRole[] = ["customer", "premium", "seller", "staff", "manager", "admin"];

/** Fail closed: an unknown/absent role is a plain customer. */
export function normalizeRole(value: unknown): UserRole {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value)
    ? (value as UserRole)
    : "customer";
}

export function isAdminRole(role: UserRole | null | undefined): boolean {
  return role === "admin";
}

/**
 * Only same-site, path-shaped redirects are allowed (`/account`, `/checkout`).
 * `//evil.com`, `https://evil.com`, `/\evil.com` and control characters are all
 * rejected — this closes the open-redirect hole in `?next=`.
 */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  const next = value.trim();
  if (!next.startsWith("/")) return fallback;
  if (next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(next)) return fallback;
  // never bounce straight back into another auth screen — including the
  // admin door (/{admin-path}/login), which used to survive this check and
  // could park a successful admin login right back on the login page.
  if (/^\/(login|reset-password|auth)(\/|$|\?)/.test(next)) return fallback;
  if (/^\/[^/?]+\/login(\/|$|\?)/.test(next)) return fallback;
  return next;
}
