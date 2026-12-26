"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toBn } from "@/lib/format";
import { Loader2, XCircle } from "lucide-react";
import { useToast } from "@/lib/toast";

/** Cancel / stop-renewal control for a live premium subscription. */
export function PremiumControls({
  subNo,
  canCancel,
  autoRenew,
  daysLeft = 0,
}: {
  subNo: string;
  canCancel: boolean;
  autoRenew: boolean;
  /** Days of paid access left — the cancel dialog promises exactly this. */
  daysLeft?: number;
}) {
  const router = useRouter();
  const { success, error: errorToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  if (!canCancel) return null;

  const cancel = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/premium/activate", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subNo }),
      });
      const json = await res.json();

      if (!res.ok || !json?.ok) {
        errorToast("বাতিল করা যায়নি", json?.message);
        return;
      }

      /* The row keeps its active status and only stops renewing, so this
         promise is now literally true (it used to end the plan on the spot). */
      success(
        "নবায়ন বন্ধ হয়েছে",
        json?.days_left
          ? `মেয়াদ শেষ পর্যন্ত (আর ${toBn(json.days_left)} দিন) অ্যাক্সেস থাকবে`
          : "মেয়াদ শেষ পর্যন্ত অ্যাক্সেস থাকবে"
      );
      router.refresh();
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 border-t border-white/8 pt-3">
      {!confirmed ? (
        <button
          type="button"
          onClick={() => setConfirmed(true)}
          className="inline-flex items-center gap-1 text-[11px] text-sand-100/60 hover:text-red-300"
        >
          <XCircle className="h-3 w-3" /> সাবস্ক্রিপশন বাতিল করুন
          {autoRenew ? " (অটো-রিনিউ বন্ধ হবে)" : ""}
        </button>
      ) : (
        <div className="rounded-lg border border-red-500/25 bg-red-500/8 p-3">
          <p className="text-[11.5px] leading-relaxed text-red-200">
            নিশ্চিত?{" "}
            {daysLeft > 0
              ? `আর ${toBn(daysLeft)} দিন মেয়াদ আছে — শেষ দিন পর্যন্ত লাইভ দেখা যাবে, এরপর আর রিনিউ হবে না।`
              : "মেয়াদ শেষ পর্যন্ত লাইভ দেখা যাবে, এরপর আর রিনিউ হবে না।"}
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={cancel} disabled={busy} className="btn-primary btn-sm">
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : null} হ্যাঁ, বাতিল করুন
            </button>
            <button type="button" onClick={() => setConfirmed(false)} className="btn-ghost btn-sm">
              না
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
