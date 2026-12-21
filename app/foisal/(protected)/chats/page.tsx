import { getSessionUser } from "@/lib/supabase/server";
import { ChatConsole } from "@/components/admin/chat-console";
import { can } from "@/lib/permissions";
import { getRoleOverrides } from "@/lib/role-access";

export const dynamic = "force-dynamic";

export const metadata = { title: "লাইভ চ্যাট" };

export default async function AdminChatsPage() {
  const user = await getSessionUser();
  const overrides = user && user.role !== "admin" ? await getRoleOverrides() : null;
  return (
    <ChatConsole
      me={user?.id ?? ""}
      initialCanDelete={user ? can(user, "records.delete", overrides) : false}
      initialCanLookup={user ? can(user, "orders.lookup", overrides) : false}
    />
  );
}
