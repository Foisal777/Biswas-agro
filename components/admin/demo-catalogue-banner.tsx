"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { toBn } from "@/lib/format";
import { useToast } from "@/lib/toast";

/**
 * Demo-catalogue banner — one implementation, used by every admin screen that
 * can show the built-in demo rows (products, categories, combos, food plans).
 *
 * Why it exists: when a Supabase project is brand new (or the seed SQL has not
 * been run yet) the storefront deliberately keeps showing a demo catalogue so
 * the shop is never blank. Those rows live in lib/fallback-catalog.ts, not in
 * the database — they can be listed but not saved. This banner offers the one
 * click that copies the whole demo catalogue into the database
 * (POST /api/foisal/products/import-demo), after which every row is editable
 * like any other record.
 *
 * The endpoint is idempotent by slug, so pressing the button again only reports
 * "আগেই আছে" and never overwrites a price the owner has already changed.
 */
export function DemoCatalogueBanner({
  rows,
  what = "পণ্য",
}: {
  /** How many demo rows this screen is currently showing (0 → banner hidden). */
  rows: number;
  /** What the demo rows are, for the Bengali copy ("পণ্য", "কম্বো বক্স" …). */
  what?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (rows <= 0) return null;

  async function importDemo() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/foisal/products/import-demo", { method: "POST" });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message ?? "আমদানি ব্যর্থ");
      const data = json?.data ?? {};
      const failures: string[] = data.failures ?? [];
      toast.success(
        "ডেমো ক্যাটালগ ডেটাবেসে এসেছে",
        `${toBn(data.imported ?? 0)}টি সারি যোগ হয়েছে` + (failures.length ? ` · ${failures.join(" · ")}` : "")
      );
      router.refresh();
    } catch (err) {
      toast.error("আমদানি ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-leaf-500/35 bg-leaf-600/10 px-3.5 py-3">
      <p className="text-[12.5px] font-semibold text-leaf-100">
        এই তালিকাটি ডেমো ক্যাটালগ — ডেটাবেসে এখনো কোনো সারি নেই
      </p>
      <p className="mt-1 text-[11.5px] leading-relaxed text-sand-100/60">
        {toBn(rows)}টি ডেমো {what} এখন শুধু দেখানো হচ্ছে, তাই এডিট করা যাবে না। নিচের বাটনে
        চাপলে পণ্য, ক্যাটাগরি, কম্বো বক্স ও মাসিক ফুড প্ল্যান — সবগুলো একবারে ডেটাবেসে কপি
        হবে; এরপর সব সারি সাধারণ রেকর্ডের মতো এডিট, দাম বদল ও ডিলিট করা যাবে। একবারই কাজ
        করে; দ্বিতীয়বার চাপলে নতুন কিছু যোগ হবে না, আপনার বদলানো তথ্যও ওভাররাইট হবে না।
      </p>
      <button type="button" onClick={() => void importDemo()} disabled={busy} className="btn-primary btn-sm mt-2.5">
        <Download className={`h-4 w-4 ${busy ? "animate-bounce" : ""}`} />
        {busy ? "আমদানি হচ্ছে…" : "ডেমো ক্যাটালগ ডেটাবেসে আনুন"}
      </button>
    </div>
  );
}
