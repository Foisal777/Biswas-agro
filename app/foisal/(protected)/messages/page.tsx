import { dbDynamic, dbUsable } from "@/lib/db";
import { MessagesManager, type ContactMessageRow } from "@/components/admin/messages-manager";

export const dynamic = "force-dynamic";
export const metadata = { title: "মেসেজ ইনবক্স", robots: { index: false, follow: false } };

export default async function AdminMessagesPage() {
  let rows: ContactMessageRow[] = [];
  if (dbUsable()) {
    try {
      const { data } = await dbDynamic()
        .from("contact_messages")
        .select("id, name, email, phone, message, status, created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      rows = (data ?? []) as unknown as ContactMessageRow[];
    } catch {
      rows = [];
    }
  }
  return <MessagesManager initial={rows} />;
}
