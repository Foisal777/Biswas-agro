/**
 * Discreet notice shown only while the built-in fallback catalogue is being
 * served (database not connected / not seeded yet after a deploy). It tells
 * the owner exactly why demo products are showing instead of leaving a blank
 * shop with no explanation. Real database rows replace the demo catalogue
 * automatically once Supabase env vars + seed SQL are in place.
 */
export function DemoCatalogNotice() {
  return (
    <div className="container-x pt-4" role="status">
      <p className="rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-900">
        ডেমো ক্যাটালগ দেখানো হচ্ছে — ডেটাবেস এখনো সংযুক্ত হয়নি। Vercel/Railway-তে
        Supabase env vars বসিয়ে SQL seed চালালেই আসল পণ্য দেখাবে।{" "}
        <span className="text-amber-800/80">
          (Demo catalogue — connect Supabase and run the seed SQL to show live products.)
        </span>
      </p>
    </div>
  );
}
