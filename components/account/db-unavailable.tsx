/**
 * Shown by the account screens when no database is configured.
 *
 * These pages read orders / addresses / wallet rows from Supabase, so with no
 * project connected `db()` throws and the section used to answer 500. A layout
 * guard alone is not enough: Next renders a layout and its page in parallel, so
 * the page still runs and still throws — each page needs its own early return.
 */
export function DbUnavailable({ title }: { title?: string }) {
  return (
    <div className="card p-6 text-center">
      <h2 className="text-[15px] font-bold">{title ?? "এই তথ্যটি এখনো পাওয়া যাচ্ছে না"}</h2>
      <p className="mx-auto mt-2 max-w-md text-[12.5px] leading-relaxed text-sand-100/60">
        ডেটাবেস সংযুক্ত নেই, তাই এই অংশের তথ্য দেখানো যাচ্ছে না। Supabase env vars বসিয়ে
        ডেটাবেস সংযুক্ত করলেই সব তথ্য এখানে দেখা যাবে।
      </p>
    </div>
  );
}
