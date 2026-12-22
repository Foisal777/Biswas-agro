"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Ticket } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";

/** Access-code card redemption (sold offline via shops / gift cards). */
export function RedeemCode({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const { t } = useLocale();
  const { success, error: errorToast } = useToast();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedIn) {
      router.push("/login?next=/live/plans");
      return;
    }
    if (code.replace(/[^A-Za-z0-9]/g, "").length < 8) {
      errorToast(
        t("কোড ভুল", "Invalid code"),
        t("সম্পূর্ণ কোডটি লিখুন", "Enter the full access code")
      );
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/premium/codes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const json = await res.json();

      if (!res.ok || !json?.ok) {
        errorToast(t("কোড ব্যবহার করা যায়নি", "Could not redeem code"), json?.message);
        return;
      }

      const labelBn = json.data?.durationLabelBn ?? `${json.data.days} দিন`;
      const labelEn = json.data?.durationLabelEn ?? `${json.data.days} days`;
      const devLimit = Number(json.data?.deviceLimit) || 0;
      const devSuffixBn = devLimit > 0 ? ` · সর্বোচ্চ ${devLimit}টি ডিভাইস` : "";
      const devSuffixEn = devLimit > 0 ? ` · up to ${devLimit} device(s)` : "";
      success(
        t("কোড সফলভাবে ব্যবহৃত হয়েছে", "Code redeemed"),
        t(
          `${labelBn} এর প্রিমিয়াম সক্রিয়${devSuffixBn}`,
          `${labelEn} of Premium activated${devSuffixEn}`
        )
      );
      setCode("");
      router.refresh();
    } catch {
      errorToast(t("নেটওয়ার্ক সমস্যা", "Network error"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="card rounded-2xl p-5">
      <p className="flex items-center gap-1.5 text-[13px] font-bold text-neu-ink">
        <Ticket className="h-4 w-4 text-leaf-700" aria-hidden />
        <span>{t("অ্যাক্সেস কোড আছে?", "Have an access code?")}</span>
      </p>
      <p className="mt-1 text-[11.5px] text-neu-muted">
        {t(
          "দোকান থেকে কেনা কার্ডের কোডটি লিখুন (XXXX-XXXX-XXXX)",
          "Enter the code from your prepaid card (XXXX-XXXX-XXXX)"
        )}
      </p>
      <div className="mt-3 flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABCD-EFGH-JKLM"
          className="input flex-1 font-mono text-[13px] tracking-widest"
          maxLength={16}
          aria-label={t("অ্যাক্সেস কোড", "Access code")}
        />
        <button type="submit" disabled={loading} className="btn-primary btn-sm shrink-0">
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            t("ব্যবহার করুন", "Redeem")
          )}
        </button>
      </div>
    </form>
  );
}
