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
        ডেমো ক্যাটালগ দেখানো হচ্ছে — ডেটাবেসে এখনো পণ্য নেই, তাই নমুনা পণ্যই দেখাচ্ছে।
        এগুলো এডিট করতে চাইলে অ্যাডমিন প্যানেলের <strong>পণ্য</strong> পেজে গিয়ে{" "}
        <strong>“ডেমো ক্যাটালগ ডেটাবেসে আনুন”</strong> বাটনে চাপুন — এক ক্লিকে সব পণ্য,
        ক্যাটাগরি, কম্বো ও ফুড প্ল্যান ডেটাবেসে চলে যাবে, তারপর সবই এডিট করা যাবে।{" "}
        <span className="text-amber-800/80">
          (Demo catalogue — admin panel → পণ্য → “ডেমো ক্যাটালগ ডেটাবেসে আনুন” to make these rows editable.)
        </span>
      </p>
    </div>
  );
}
