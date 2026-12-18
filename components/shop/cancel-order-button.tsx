"use client";

/**
 * components/shop/cancel-order-button.tsx
 *
 * The customer-facing cancel, with the owner's rule built into the UI as well
 * as the API: allowed while the order is `received` or `packing`, refused after
 * that. The button asks once ("নিশ্চিত?") because a mis-tap on a phone should
 * not kill an order, then calls POST /api/orders/[orderNo]/cancel.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, XCircle } from "lucide-react";

export function CancelOrderButton({ orderNo, status }: { orderNo: string; status: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status !== "received" && status !== "packing") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] text-sand-100/60">
        <XCircle className="h-3.5 w-3.5" />
        {status === "shipped"
          ? "ডেলিভারির পথে — এখন আর বাতিল করা যাবে না"
          : status === "cancelled"
            ? "বাতিল করা হয়েছে"
            : "সম্পন্ন — ফেরতের জন্য যোগাযোগ করুন"}
      </span>
    );
  }

  async function cancel() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderNo)}/cancel`, { method: "POST" });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.message ?? "বাতিল করা যায়নি — আবার চেষ্টা করুন।");
        setAsking(false);
        return;
      }
      setAsking(false);
      router.refresh();
    } catch {
      setError("সার্ভারে পৌঁছানো যাচ্ছে না — আবার চেষ্টা করুন।");
      setAsking(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {asking ? (
        <>
          <span className="text-[11.5px] text-sand-100/60">নিশ্চিত বাতিল করবেন?</span>
          <button
            type="button"
            onClick={cancel}
            disabled={pending}
            className="btn-ghost btn-sm !border-red-500/40 !text-red-300 hover:!bg-red-500/10"
          >
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
            হ্যাঁ, বাতিল
          </button>
          <button
            type="button"
            onClick={() => setAsking(false)}
            disabled={pending}
            className="btn-ghost btn-sm"
          >
            না
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className="btn-ghost btn-sm !border-red-500/30 !text-red-300 hover:!bg-red-500/10"
        >
          <XCircle className="h-3.5 w-3.5" /> অর্ডার বাতিল করুন
        </button>
      )}
      {error ? <span className="text-[11px] text-red-300">{error}</span> : null}
    </span>
  );
}
