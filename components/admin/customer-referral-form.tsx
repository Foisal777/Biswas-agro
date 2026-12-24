"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/lib/toast";

/**
 * Manual referral assignment for one customer (admin only).
 *
 * The automatic path — share link → cookie → claim at signup/login — covers
 * most accounts. When a customer arrived by phone or word of mouth, the
 * admin types the inviter's referral code here and the customer's
 * `referred_by` is set by hand, exactly as if they had used the link.
 * Once set, the form switches to a clear action.
 */
export function CustomerReferralForm({
  userId,
  hasReferrer,
}: {
  userId: string;
  hasReferrer: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/foisal/referral/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, action: "set", code: code.trim() }),
      });
      const json = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) throw new Error(json?.message ?? "রেফারেল দেওয়া যায়নি");
      toast.success("রেফারেল যুক্ত হয়েছে");
      setCode("");
      router.refresh();
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function clearReferrer() {
    setBusy(true);
    try {
      const res = await fetch("/api/foisal/referral/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, action: "clear" }),
      });
      const json = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) throw new Error(json?.message ?? "মুছতে পারিনি");
      toast.success("রেফারেল মুছে ফেলা হয়েছে");
      router.refresh();
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (hasReferrer) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={clearReferrer}
        className="text-[11px] text-red-300/90 hover:text-red-200 disabled:opacity-50"
      >
        রেফারেল মুছুন
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-1">
      <input
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="কোড (ABCD2345)"
        aria-label="রেফারেল কোড"
        className="w-28 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[11px] uppercase outline-none placeholder:normal-case focus:border-leaf-500/50"
      />
      <button
        type="submit"
        disabled={busy || !code.trim()}
        className="shrink-0 rounded-lg bg-leaf-600 px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-leaf-500 disabled:opacity-50"
      >
        দিন
      </button>
    </form>
  );
}
