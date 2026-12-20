import { redirect } from "next/navigation";
import { currentUser } from "@/lib/api";
import { isDbConfigured } from "@/lib/db";
import { firstReachablePanelPath } from "@/lib/paths";
import { can, hasPanelShortcut, panelLabel, roleLabelBn, type Permission } from "@/lib/permissions";
import { getCustomRoles, getRoleOverrides } from "@/lib/role-access";
import { getSellerByUser } from "@/lib/sellers";
import { AccountNav } from "@/components/account-nav";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account");

  /* Every account screen reads orders / addresses / wallet from Supabase. With
     no database configured (fresh clone, demo mode) `db()` throws and the whole
     section answered 500 — explain it instead of crashing. */
  if (!isDbConfigured()) {
    return (
      <div className="container-x py-16">
        <div className="card mx-auto max-w-lg p-6 text-center">
          <h1 className="text-lg font-bold">অ্যাকাউন্ট এখনো চালু হয়নি</h1>
          <p className="mt-2 text-[12.5px] leading-relaxed text-sand-100/60">
            ডেটাবেস সংযুক্ত নেই, তাই অর্ডার, ঠিকানা ও ওয়ালেট দেখানো যাচ্ছে না। Supabase
            env vars বসানোর পর অ্যাকাউন্টের সব তথ্য এখানেই দেখা যাবে।
          </p>
        </div>
      </div>
    );
  }

  // The sellers table is the source of truth for "is a seller"; the profile
  // flag is only a hint that survives a DB blip.
  const panelCandidate = hasPanelShortcut(user.role, user.customRole) || user.role === "seller";
  const needsOverrides = panelCandidate && user.role !== "admin";
  const [seller, customRoles, overrides] = await Promise.all([
    user.isSeller ? Promise.resolve(true) : getSellerByUser(user.id).catch(() => null),
    user.customRole ? getCustomRoles().catch(() => []) : Promise.resolve([]),
    needsOverrides ? getRoleOverrides().catch(() => null) : Promise.resolve(null),
  ]);

  const canReachPanel =
    user.role === "admin" ||
    (panelCandidate &&
      firstReachablePanelPath((perm: Permission) => can(user, perm, overrides)) !== "/forbidden");
  const panelLink = canReachPanel ? panelLabel(user.role, user.customRole, customRoles) : null;
  const showRoleBadge = canReachPanel || user.role === "seller";
  const badgeLabel = showRoleBadge ? roleLabelBn(user.role, user.customRole, customRoles) : null;

  return (
    <div className="container-x py-8 sm:py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold sm:text-3xl">আমার অ্যাকাউন্ট</h1>
          <p className="mt-1 text-[12.5px] text-sand-100/70">
            স্বাগতম, {user.name ?? user.phone ?? user.email}
            {badgeLabel ? (
              <span className="ml-2 rounded-full bg-leaf-600/20 px-2 py-0.5 text-[10px] font-bold text-leaf-700">
                {badgeLabel}
              </span>
            ) : null}
          </p>
        </div>
      </div>

      {/* `grid-cols-1` matters: without it the mobile track is implicit and
          sized to the widest child (the horizontal account menu), which made
          the whole page scroll sideways on a phone. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <AccountNav
          isSeller={Boolean(seller)}
          panelLink={panelLink}
          role={user.role}
          customRole={user.customRole}
        />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
