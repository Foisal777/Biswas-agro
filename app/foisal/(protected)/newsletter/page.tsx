import { dbDynamic, dbUsable } from "@/lib/db";
import { NewsletterManager, type NewsletterRow } from "@/components/admin/newsletter-manager";

export const dynamic = "force-dynamic";
export const metadata = { title: "নিউজলেটার", robots: { index: false, follow: false } };

export default async function AdminNewsletterPage() {
  let rows: NewsletterRow[] = [];
  if (dbUsable()) {
    try {
      const { data } = await dbDynamic()
        .from("newsletter_subscribers")
        .select("id, email, is_active, created_at")
        .order("created_at", { ascending: false })
        .limit(500);
      rows = (data ?? []) as unknown as NewsletterRow[];
    } catch {
      rows = [];
    }
  }
  return <NewsletterManager initial={rows} />;
}
