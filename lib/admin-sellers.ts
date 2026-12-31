import type { Permission, RolePermissionOverrides } from "@/lib/permissions";
import { can } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";

/* ==========================================================================
   Seller fields that carry identity or money (audit F3/F4)
   --------------------------------------------------------------------------
   `sellers.read` is a default STAFF permission (content/catalogue staff need
   to see who sells what). The national ID and the account a seller is paid
   into are not part of that job, so:

     READ   nid / bank / payout fields need `sellers.approve` or
            `payouts.read` (manager-level by default)
     WRITE  the owner account, payout target, NID and commission need
            `payments.manage` (admin-only by default) — approving a seller
            must not also allow redirecting the seller's money.
   ========================================================================== */

/** Hidden from callers without SELLER_PRIVATE_READ. */
export const SELLER_PRIVATE_COLUMNS = ["nid", "payout_number", "bank_name", "bank_account"] as const;

/** Changing any of these needs SELLER_MONEY_WRITE, even for a `sellers.approve` holder. */
export const SELLER_MONEY_COLUMNS = [
  "user_id",
  "payout_method",
  "payout_number",
  "bank_name",
  "bank_account",
  "nid",
  "commission_percent",
] as const;

export const SELLER_PRIVATE_READ: Permission[] = ["sellers.approve", "payouts.read"];
export const SELLER_MONEY_WRITE: Permission = "payments.manage";

export function canReadSellerPrivate(
  user: SessionUser | null | undefined,
  overrides?: RolePermissionOverrides | null
): boolean {
  return SELLER_PRIVATE_READ.some((p) => can(user, p, overrides));
}

/** Null out the private columns on each row (keys stay so the UI shape holds). */
export function redactSellerRows<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.map((row) => {
    const copy: Record<string, unknown> = { ...row };
    for (const key of SELLER_PRIVATE_COLUMNS) if (key in copy) copy[key] = null;
    return copy as T;
  });
}

/** Money/owner columns in `patch` whose value differs from `before`. */
export function changedSellerMoneyColumns(
  patch: Record<string, unknown>,
  before: Record<string, unknown> | null
): string[] {
  const same = (a: unknown, b: unknown) => {
    if (a === b) return true;
    if ((a === null || a === undefined || a === "") && (b === null || b === undefined || b === "")) return true;
    if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
    return String(a) === String(b);
  };
  return SELLER_MONEY_COLUMNS.filter(
    (key) => key in patch && !same(patch[key], before ? before[key] : undefined)
  );
}
