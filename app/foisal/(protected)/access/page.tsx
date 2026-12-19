import { getSessionUser } from "@/lib/supabase/server";
import { can, rolePermissionDefaults } from "@/lib/permissions";
import { getRoleAccessSummary } from "@/lib/role-access";
import { AccessEditor } from "@/components/admin/access-editor";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export const metadata = { title: "প্যানেল অ্যাক্সেস", robots: { index: false, follow: false } };

type CatalogRow = {
  permission: string;
  group_key: string;
  group_bn: string;
  label_bn: string;
  hint_bn: string | null;
  is_sensitive: boolean;
  sort_order: number;
};

export default async function AdminAccessPage() {
  const user = await getSessionUser();

  let catalog: CatalogRow[] = [];
  try {
    const { data } = await db()
      .from("permission_catalog")
      .select("permission, group_key, group_bn, label_bn, hint_bn, is_sensitive, sort_order")
      .order("group_key")
      .order("sort_order");
    catalog = (data ?? []) as CatalogRow[];
  } catch {
    catalog = [];
  }

  const summary = await getRoleAccessSummary();

  const overrides: Record<string, Record<string, boolean>> = {};
  for (const row of summary) {
    overrides[row.role] = Object.fromEntries(
      Object.entries(row.overrides).filter(([, granted]) => typeof granted === "boolean")
    ) as Record<string, boolean>;
  }

  const defaults = rolePermissionDefaults();

  return (
    <AccessEditor
      catalog={catalog}
      defaults={defaults as unknown as Record<string, string[]>}
      initialOverrides={overrides}
      initialRoles={summary}
      canEdit={can(user, "team.role")}
    />
  );
}
