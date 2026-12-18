import { Check, Clock3, PackageCheck, PackageOpen, Truck, XCircle } from "lucide-react";
import { formatDateBn, toBn } from "@/lib/format";

/**
 * components/orders/order-progress.tsx
 *
 * The order's journey, inline. A customer should never have to leave
 * "আমার অর্ডার" to find out where the box is: every card carries the same
 * four-step strip the tracking page draws, with the current step filled and
 * a plain-Bengali line underneath ("আনুমানিক ২ দিনে পৌঁছাবে").
 *
 * Cancelled orders are not a fifth step — they leave the strip and say why.
 *
 * Server component on purpose: no hooks, no client bundle.
 */

type Step = {
  key: "received" | "packing" | "shipped" | "delivered";
  bn: string;
  short: string;
  Icon: typeof Check;
};

const STEPS: Step[] = [
  { key: "received", bn: "অর্ডার গৃহীত", short: "গৃহীত", Icon: PackageOpen },
  { key: "packing", bn: "প্যাকিং চলছে", short: "প্যাকিং", Icon: PackageCheck },
  { key: "shipped", bn: "ডেলিভারির পথে", short: "পথে", Icon: Truck },
  { key: "delivered", bn: "পৌঁছে দেওয়া হয়েছে", short: "সম্পন্ন", Icon: Check },
];

const ORDER: Record<string, number> = { received: 0, packing: 1, shipped: 2, delivered: 3 };

export function OrderProgress({
  status,
  deliveredAt,
  etaDays,
  cancelReason,
}: {
  status: string;
  deliveredAt?: string | null;
  etaDays?: string | null;
  cancelReason?: string | null;
}) {
  if (status === "cancelled") {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-red-500/25 bg-red-500/[0.07] px-3 py-2.5">
        <XCircle className="h-4 w-4 shrink-0 text-red-300" />
        <p className="text-[12px] font-semibold text-red-200">অর্ডারটি বাতিল হয়েছে</p>
        {cancelReason ? <p className="text-[11.5px] text-red-200/70">কারণ: {cancelReason}</p> : null}
      </div>
    );
  }

  const current = ORDER[status] ?? 0;
  const isDelivered = status === "delivered";

  return (
    <div className="mt-3">
      <ol className="flex items-start" aria-label="অর্ডারের অবস্থা">
        {STEPS.map((step, i) => {
          const done = i < current || isDelivered;
          const active = i === current && !isDelivered;
          const future = i > current && !isDelivered;

          return (
            <li key={step.key} className="relative flex min-w-0 flex-1 flex-col items-center">
              {/* connector — drawn behind the dots, dimmed ahead of the current step */}
              {i > 0 ? (
                <span
                  aria-hidden
                  className={`absolute left-0 top-[13px] h-[2px] w-1/2 ${
                    done || active ? "bg-leaf-500/60" : "bg-white/[0.08]"
                  }`}
                />
              ) : null}
              {i < STEPS.length - 1 ? (
                <span
                  aria-hidden
                  className={`absolute right-0 top-[13px] h-[2px] w-1/2 ${
                    done ? "bg-leaf-500/60" : "bg-white/[0.08]"
                  }`}
                />
              ) : null}

              <span
                aria-current={active ? "step" : undefined}
                className={`relative grid h-[27px] w-[27px] place-items-center rounded-full border transition ${
                  done
                    ? "border-leaf-500/50 bg-leaf-600/25 text-leaf-200"
                    : active
                      ? "border-leaf-400/60 bg-leaf-500/20 text-leaf-100 shadow-[0_0_0_4px_rgba(34,197,94,0.10)]"
                      : future
                        ? "border-white/10 bg-white/[0.03] text-sand-100/30"
                        : "border-white/10 bg-white/[0.03] text-sand-100/40"
                }`}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : <step.Icon className="h-3.5 w-3.5" />}
              </span>

              <span
                className={`mt-1.5 w-full text-center text-[10px] leading-tight ${
                  active ? "font-semibold text-mint" : done ? "text-sand-100/70" : "text-sand-100/35"
                }`}
              >
                {step.short}
              </span>
            </li>
          );
        })}
      </ol>

      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-sand-100/50">
        {isDelivered ? (
          <>
            <Check className="h-3.5 w-3.5 text-leaf-300" />
            {deliveredAt ? `${formatDateBn(deliveredAt)} তারিখে পৌঁছে দেওয়া হয়েছে` : "সফলভাবে পৌঁছে দেওয়া হয়েছে"}
          </>
        ) : (
          <>
            <Clock3 className="h-3.5 w-3.5 text-leaf-300/80" />
            {STEPS[current]?.bn}
            {etaDays ? ` · আনুমানিক ${etaDays}` : " · আনুমানিক সময় ডেলিভারি"}
          </>
        )}
        <span className="text-sand-100/25">·</span>
        <span className="text-sand-100/35">অর্ডার {toBn(1)}টি ধাপে এগোচ্ছে</span>
      </p>
    </div>
  );
}
