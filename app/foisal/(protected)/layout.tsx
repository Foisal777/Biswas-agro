import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getSessionUser } from "@/lib/supabase/server";
import { AdminShell } from "@/components/admin/admin-shell";
import { can, isStaffRole, type Permission as Perm } from "@/lib/permissions";
import { ADMIN_BASE, adminBaseOf, canOpenPanelPath } from "@/lib/paths";
import { getCustomRoles, getRoleOverrides } from "@/lib/role-access";
import { isDevAuthEnabled } from "@/lib/dev-auth";

/* ==========================================================================
   Admin panel shell — /foisal
   --------------------------------------------------------------------------
   The real gate is here, on the server: role is read from `profiles.role` for
   the CURRENT Supabase session. middleware.ts applies the same rule before this
   layout runs, so a customer never even reaches the render.

   Two tiers, by permission:
     • admin          → the whole panel
     • staff/manager  → the pages their own permissions cover
       (PANEL_PAGE_PERMISSIONS in lib/paths.ts). A staff account gets the
       catalogue, media and content it can already edit through the API; a
       manager additionally gets orders, customers, reports and payouts.
       Money, team and settings pages stay admin-only, and every page's own
       API re-checks the permission — this layout only decides which door opens.
   ========================================================================== */

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  const pathname = (await headers()).get("x-pathname") ?? ADMIN_BASE;
  const visitedBase = adminBaseOf(pathname) ?? ADMIN_BASE;

  if (!user)
    redirect(
      `${visitedBase}/login?error=session_expired&next=${encodeURIComponent(pathname)}`
    );

  /* The admin's configuration (migration 30) applies to staff and manager only.
     An admin never needs it, so an admin request does not pay for the query.
     Same cached read as middleware, so the two guards cannot disagree about
     which door opens. */
  const [overrides, customRoles] = await Promise.all([
    user.role === "admin" ? Promise.resolve(null) : getRoleOverrides(),
    getCustomRoles(),
  ]);

  if (user.role !== "admin") {
    const hold = (permission: Perm) => can(user, permission, overrides);
    const allowedRole = isStaffRole(user.role, user.customRole);
    if (!(allowedRole && canOpenPanelPath(pathname, hold)))
      redirect(
        `${visitedBase}/login?error=${allowedRole ? "no_permission" : "not_admin"}&next=${encodeURIComponent(pathname)}`
      );
  }

  return (
    <AdminShell user={user} overrides={overrides} customRoles={customRoles} devMode={isDevAuthEnabled()}>
      {children}
    </AdminShell>
  );
}
