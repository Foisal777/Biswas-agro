import { db, isDbConfigured } from "@/lib/db";
import { SimpleManager } from "@/components/admin/simple-manager";

export const dynamic = "force-dynamic";

const PLANS_FAQ_GROUP = "প্রিমিয়াম প্ল্যান";

export default async function AdminPlansPage() {
  let rows: Record<string, unknown>[] = [];
  let faqRows: Record<string, unknown>[] = [];
  let dbReady = isDbConfigured();

  if (isDbConfigured()) {
    try {
      const [plansRes, faqRes] = await Promise.all([
        db().from("plans").select("*").order("sort_order"),
        db()
          .from("faq_items")
          .select("*")
          .eq("group_bn", PLANS_FAQ_GROUP)
          .order("sort_order")
          .order("created_at"),
      ]);
      rows = (plansRes.data ?? []) as Record<string, unknown>[];
      faqRows = (faqRes.data ?? []) as Record<string, unknown>[];
    } catch {
      dbReady = false;
    }
  }

  return (
    <div className="space-y-8">
      <SimpleManager
        title="প্রিমিয়াম প্ল্যান"
        subtitle={`${rows.length}টি প্ল্যান · দাম ও ফিচার এখান থেকেই বদলাবে`}
        resource="premium-plans"
        initial={rows}
        dbReady={dbReady}
        emptyRow={{
          slug: "",
          name_bn: "",
          name_en: "",
          tier: "full",
          interval: "monthly",
          price: 299,
          compare_price: null,
          duration_days: 30,
          max_devices: 2,
          features: [],
          is_active: true,
          is_popular: false,
          sort_order: 99,
        }}
        columns={[
          { key: "name_bn", label: "প্ল্যান", format: "stack", subKey: "slug" },
          { key: "tier", label: "টিয়ার" },
          { key: "interval", label: "ইন্টারভাল" },
          { key: "price", label: "দাম", format: "money" },
          { key: "duration_days", label: "দিন", format: "number" },
          { key: "max_devices", label: "ডিভাইস", format: "number" },
          { key: "is_popular", label: "জনপ্রিয়", format: "badge", trueLabel: "হ্যাঁ", falseLabel: "না" },
          { key: "is_active", label: "সক্রিয়", format: "badge", trueLabel: "হ্যাঁ", falseLabel: "না" },
        ]}
        fields={[
          { name: "name_bn", label: "বাংলা নাম", type: "text", required: true, colSpan: 2 },
          { name: "name_en", label: "English name", type: "text" },
          { name: "slug", label: "Slug", type: "text", required: true },
          {
            name: "tier",
            label: "টিয়ার",
            type: "select",
            options: [
              { value: "basic", label: "বেসিক" },
              { value: "full", label: "ফুল অ্যাক্সেস" },
            ],
          },
          {
            name: "interval",
            label: "ইন্টারভাল",
            type: "select",
            options: [
              { value: "monthly", label: "মাসিক" },
              { value: "half_yearly", label: "ষান্মাসিক" },
              { value: "yearly", label: "বাৎসরিক" },
            ],
          },
          { name: "price", label: "দাম (৳)", type: "number", required: true },
          { name: "compare_price", label: "আগের দাম", type: "number" },
          { name: "duration_days", label: "মেয়াদ (দিন)", type: "number", required: true },
          { name: "max_devices", label: "ডিভাইস সংখ্যা", type: "number" },
          { name: "sort_order", label: "ক্রম", type: "number" },
          { name: "is_popular", label: "জনপ্রিয়", type: "checkbox" },
          { name: "is_active", label: "সক্রিয়", type: "checkbox" },
        ]}
      />

      <SimpleManager
        title="/live/plans সাধারণ প্রশ্ন (FAQ)"
        subtitle={`${faqRows.length}টি প্রশ্ন · /live/plans পেজের নিচের FAQ এখান থেকেই যোগ, এডিট, লুকানো বা ডিলিট করা যাবে`}
        resource="faq"
        initial={faqRows}
        dbReady={dbReady}
        emptyRow={{
          group_bn: PLANS_FAQ_GROUP,
          question_bn: "",
          answer_bn: "",
          sort_order: faqRows.length + 1,
          is_active: true,
        }}
        columns={[
          { key: "question_bn", label: "প্রশ্ন", format: "stack", subKey: "answer_bn" },
          { key: "sort_order", label: "ক্রম", format: "number" },
          { key: "is_active", label: "স্টেটাস", format: "badge", trueLabel: "দৃশ্যমান", falseLabel: "লুকানো" },
        ]}
        fields={[
          {
            name: "group_bn",
            label: "গ্রুপ",
            type: "text",
            required: true,
            hint: `অবশ্যই "${PLANS_FAQ_GROUP}" রাখুন যাতে /live/plans পেজে দেখায়`,
          },
          { name: "sort_order", label: "ক্রম", type: "number" },
          { name: "question_bn", label: "প্রশ্ন", type: "text", required: true, colSpan: 2 },
          { name: "answer_bn", label: "উত্তর", type: "textarea", required: true, colSpan: 2 },
          { name: "is_active", label: "সাইটে দেখাবে", type: "checkbox" },
        ]}
      />
    </div>
  );
}
