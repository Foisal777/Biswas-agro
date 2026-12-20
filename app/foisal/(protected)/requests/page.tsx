import { redirect } from "next/navigation";
import { dbDynamic, isDbConfigured } from "@/lib/db";
import { getSessionUser } from "@/lib/supabase/server";
import { isStaffRole } from "@/lib/permissions";
import { ADMIN_LOGIN_PATH } from "@/lib/paths";
import { RequestsManager, type ChangeRequestItem } from "@/components/admin/requests-manager";

export const dynamic = "force-dynamic";

export default async function AdminRequestsPage() {
  const user = await getSessionUser();
  if (!user || !isStaffRole(user.role, user.customRole)) {
    redirect(ADMIN_LOGIN_PATH);
  }

  let rows: ChangeRequestItem[] = [];
  if (isDbConfigured()) {
    try {
      let query = dbDynamic()
        .from("admin_change_requests")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (user.role !== "admin") {
        query = query.eq("requester_id", user.id);
      }
      const { data } = await query;
      rows = (data ?? []) as ChangeRequestItem[];
    } catch {
      rows = [];
    }
  }

  return <RequestsManager initial={rows} isAdmin={user.role === "admin"} dbReady={isDbConfigured()} />;
}
