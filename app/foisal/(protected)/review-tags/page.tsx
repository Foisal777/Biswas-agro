import { dbDynamic, dbUsable } from "@/lib/db";
import { ReviewTagsManager, type ReviewTagRow } from "@/components/admin/review-tags-manager";

export const dynamic = "force-dynamic";
export const metadata = { title: "রিভিউ ট্যাগ", robots: { index: false, follow: false } };

export default async function AdminReviewTagsPage() {
  let rows: ReviewTagRow[] = [];
  if (dbUsable()) {
    try {
      const { data } = await dbDynamic()
        .from("review_tags")
        .select("slug, label_bn, label_en, sentiment, sort_order")
        .order("sort_order", { ascending: true })
        .order("slug", { ascending: true });
      rows = (data ?? []) as unknown as ReviewTagRow[];
    } catch {
      rows = [];
    }
  }
  return <ReviewTagsManager initial={rows} />;
}
