"use client";

import Link from "next/link";
import { useEntitlement } from "@/lib/use-entitlement";

function bnDigits(n: number) {
  return String(n ?? 0).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
}

export function TrialBanner({ variant = "strip" }: { variant?: "strip" | "card" }) {
  const ent = useEntitlement();
  if (!ent.loaded || ent.isPremium) return null;

  const isCard = variant === "card";
  const mins = bnDigits(ent.trialMinutes);

  let box = "border-mint/20 bg-leaf-900/20";
  let title = isCard ? "সব খামার একসাথে দেখতে চান?" : `${mins} মিনিট ফ্রি`;
  let body = isCard
    ? `${mins} মিনিট ফ্রি ট্রায়াল — কোনো কার্ড লাগবে না।`
    : " — কার্ড ছাড়াই সব ক্যামেরা দেখুন।";
  let href = "/live/trial";
  let cta = isCard ? "ফ্রি ট্রায়াল শুরু" : "ফ্রি ট্রায়াল";
  let btn = "btn-mint";
  let altHref: string | null = isCard ? "/live/plans" : null;
  let altLabel = "অথবা প্রিমিয়াম প্ল্যান দেখুন →";
  let titleCls = isCard ? "text-neu-ink" : "text-leaf-700";
  let bodyCls = isCard ? "text-sand-100/70" : "text-sand-100/65";

  if (ent.trialActive) {
    box = "border-leaf-500/30 bg-leaf-900/20";
    title = isCard ? "আপনার ফ্রি ট্রায়াল চলছে" : "ফ্রি ট্রায়াল চলছে";
    body = isCard
      ? "সব লাইভ খামার ক্যামেরা এখন খোলা আছে — চালিয়ে যেতে প্রিমিয়াম প্ল্যান বেছে নিন।"
      : " — সব লাইভ ক্যামেরা এখন খোলা আছে।";
    href = isCard ? "/live" : "/live/plans";
    cta = isCard ? "লাইভ দেখুন" : "প্রিমিয়াম দেখুন";
    altLabel = "প্রিমিয়াম প্ল্যান দেখুন →";
  } else if (ent.trialUsed) {
    box = "border-amber-400/35 bg-amber-50/80";
    title = isCard ? "ফ্রি ট্রায়াল ব্যবহার সম্পন্ন" : "আপনি ইতিমধ্যে আপনার ফ্রি ট্রায়াল ব্যবহার করেছেন";
    body = isCard
      ? "আপনি ইতিমধ্যে আপনার ফ্রি ট্রায়াল ব্যবহার করেছেন। সব লাইভ খামার ক্যামেরা দেখতে প্রিমিয়াম প্ল্যান নিন।"
      : " — সব লাইভ ক্যামেরা দেখতে প্রিমিয়াম প্ল্যান নিন।";
    href = "/live/plans";
    cta = isCard ? "প্রিমিয়াম প্ল্যান দেখুন" : "প্রিমিয়াম দেখুন";
    btn = "btn-primary";
    altHref = null;
    titleCls = isCard ? "text-amber-950" : "text-amber-900";
    bodyCls = isCard ? "text-amber-900/80" : "text-amber-950";
  }

  if (isCard) {
    return (
      <div className={`rounded-2xl border p-5 ${box}`}>
        <p className={`text-[13px] font-bold ${titleCls}`}>{title}</p>
        <p className={`mt-1 text-[12px] leading-relaxed ${bodyCls}`}>{body}</p>
        <Link href={href} className={`${btn} btn-sm mt-3 w-full`}>
          {cta}
        </Link>
        {altHref ? (
          <Link href={altHref} className="mt-2 block text-center text-[11.5px] text-mint/80 hover:underline">
            {altLabel}
          </Link>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`mt-5 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${box}`}>
      <p className={`flex-1 text-[12px] leading-relaxed ${bodyCls}`}>
        <span className={`font-semibold ${titleCls}`}>{title}</span>
        {body}
      </p>
      <Link href={href} className={`${btn} btn-sm shrink-0`}>
        {cta}
      </Link>
    </div>
  );
}
