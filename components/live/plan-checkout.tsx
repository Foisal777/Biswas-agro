"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  CreditCard,
  Landmark,
  Loader2,
  ShieldCheck,
  Smartphone,
  Wallet,
} from "lucide-react";
import { money, toBn } from "@/lib/format";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import type { PremiumPlan, PublicPaymentMethod } from "@/lib/types";

const INTERVAL_LABEL: Record<string, { bn: string; en: string }> = {
  monthly: { bn: "মাসিক", en: "Monthly" },
  half_yearly: { bn: "ষান্মাসিক", en: "6 Months" },
  yearly: { bn: "বাৎসরিক", en: "Yearly" },
};

const TIER_LABEL: Record<string, { bn: string; en: string }> = {
  basic: { bn: "বেসিক", en: "Basic" },
  full: { bn: "ফুল অ্যাক্সেস", en: "Full Access" },
};

function canOptimize(src: string) {
  return src.startsWith("/") || /supabase\./i.test(src);
}

function MethodIcon({ kind, code }: { kind: string; code: string }) {
  const c = code.toLowerCase();
  if (kind === "bank" || c.includes("bank")) return <Landmark className="h-5 w-5" aria-hidden />;
  if (kind === "card" || c.includes("card") || c.includes("ssl")) return <CreditCard className="h-5 w-5" aria-hidden />;
  if (c.includes("nagad") || c.includes("upay")) return <Wallet className="h-5 w-5" aria-hidden />;
  return <Smartphone className="h-5 w-5" aria-hidden />;
}

function isWithinLimit(method: PublicPaymentMethod, amount: number): boolean {
  if (method.min_amount > 0 && amount < method.min_amount) return false;
  if (method.max_amount != null && amount > method.max_amount) return false;
  return true;
}

/**
 * Two-step premium checkout:
 *   Step 1 — Pick any active plan from a single balanced, equal-height grid.
 *   Step 2 — Once a plan is selected, smoothly reveal the live payment-method
 *            picker (pulled from public.payment_methods, excluding COD).
 */
export function PlanSelectorCheckout({
  plans,
  methods,
  signedIn,
  initialPlanSlug,
}: {
  plans: PremiumPlan[];
  methods: PublicPaymentMethod[];
  signedIn: boolean;
  initialPlanSlug?: string;
}) {
  const router = useRouter();
  const { isBn, t } = useLocale();
  const { success, error: errorToast } = useToast();
  const paymentRef = useRef<HTMLDivElement | null>(null);
  const plansRef = useRef<HTMLDivElement | null>(null);

  const onlineMethods = useMemo(
    () => methods.filter((m) => m.kind !== "cod" && m.code.toLowerCase() !== "cod"),
    [methods]
  );

  const matchedInitial = useMemo(
    () =>
      initialPlanSlug && plans.some((p) => p.slug === initialPlanSlug)
        ? initialPlanSlug
        : null,
    [initialPlanSlug, plans]
  );

  const [selectedSlug, setSelectedSlug] = useState<string | null>(matchedInitial);
  const [selectedMethodCode, setSelectedMethodCode] = useState<string | null>(() => {
    const first = onlineMethods[0]?.code ?? null;
    return first;
  });
  const [loading, setLoading] = useState(false);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.slug === selectedSlug) ?? null,
    [plans, selectedSlug]
  );

  // When a plan is chosen (or changed), ensure the selected payment method is
  // valid for that plan's price.
  useEffect(() => {
    if (!selectedPlan || !onlineMethods.length) return;
    const current = onlineMethods.find((m) => m.code === selectedMethodCode);
    if (current && isWithinLimit(current, selectedPlan.price)) return;
    const firstAllowed = onlineMethods.find((m) => isWithinLimit(m, selectedPlan.price));
    setSelectedMethodCode(firstAllowed?.code ?? null);
  }, [selectedPlan, onlineMethods, selectedMethodCode]);

  // If the visitor landed back from /login?next=/live/plans?plan=..., bring
  // the payment step into view automatically.
  useEffect(() => {
    if (!matchedInitial) return;
    const timer = window.setTimeout(() => {
      paymentRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [matchedInitial]);

  const selectedMethod = useMemo(
    () => onlineMethods.find((m) => m.code === selectedMethodCode) ?? null,
    [onlineMethods, selectedMethodCode]
  );

  function choosePlan(slug: string) {
    setSelectedSlug(slug);
    window.setTimeout(() => {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      paymentRef.current?.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "nearest",
      });
    }, 60);
  }

  function backToPlans() {
    setSelectedSlug(null);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    plansRef.current?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "start",
    });
  }

  async function startPayment() {
    if (!selectedPlan) return;

    if (!signedIn) {
      router.push(`/login?next=${encodeURIComponent(`/live/plans?plan=${selectedPlan.slug}`)}`);
      return;
    }

    if (!selectedMethod || !isWithinLimit(selectedMethod, selectedPlan.price)) {
      errorToast(
        t("পেমেন্ট মাধ্যম বেছে নিন", "Choose a payment method"),
        t("এগিয়ে যেতে একটি সক্রিয় পেমেন্ট মাধ্যম নির্বাচন করুন।", "Pick an active payment method to continue.")
      );
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/premium/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ planSlug: selectedPlan.slug, method: selectedMethod.code }),
      });
      const json = await res.json();

      if (!res.ok || !json?.ok) {
        errorToast(
          t("সাবস্ক্রিপশন তৈরি হয়নি", "Could not start subscription"),
          json?.message
        );
        return;
      }

      if (json.data?.redirect) {
        window.location.href = json.data.redirect;
        return;
      }

      success(
        t("প্রিমিয়াম সক্রিয় হয়েছে", "Premium activated"),
        t("এখন লাইভ ক্যামেরা দেখতে পারবেন", "You can now watch live farm cameras")
      );
      router.push("/live/farms");
      router.refresh();
    } catch {
      errorToast(t("নেটওয়ার্ক সমস্যা", "Network error"), t("আবার চেষ্টা করুন", "Please try again"));
    } finally {
      setLoading(false);
    }
  }

  if (!plans.length) {
    return (
      <div className="card mx-auto max-w-xl p-6 text-center">
        <p className="text-[14px] font-semibold text-neu-ink">
          {t("এই মুহূর্তে কোনো প্রিমিয়াম প্ল্যান চালু নেই।", "No premium plans are currently available.")}
        </p>
        <p className="mt-1.5 text-[12.5px] text-neu-muted">
          {t("বিস্তারিত জানতে আমাদের সাথে যোগাযোগ করুন।", "Please contact support for assistance.")}
        </p>
        <Link href="/contact" className="btn-primary btn-sm mt-4">
          {t("যোগাযোগ করুন", "Contact us")}
        </Link>
      </div>
    );
  }

  const gridClass =
    plans.length === 1
      ? "mx-auto max-w-md"
      : plans.length === 2
        ? "mx-auto grid max-w-3xl gap-5 sm:grid-cols-2"
        : "mx-auto grid max-w-5xl gap-5 md:grid-cols-3";

  const methodName = (m: PublicPaymentMethod) => (isBn ? m.name_bn : m.name_en || m.name_bn);
  const planName = (p: PremiumPlan) => (isBn ? p.name_bn : p.name_en || p.name_bn);
  const intervalLabel = (interval: string) => {
    const entry = INTERVAL_LABEL[interval];
    return entry ? t(entry.bn, entry.en) : interval;
  };
  const tierLabel = (tier: string) => {
    const entry = TIER_LABEL[tier];
    return entry ? t(entry.bn, entry.en) : tier;
  };
  const fmtNum = (n: number) => (isBn ? toBn(n) : String(n));

  return (
    <div ref={plansRef} className="scroll-mt-24 space-y-6">
      {/* Step indicator */}
      <div className="flex items-center justify-center gap-2 text-[11.5px] font-semibold">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-leaf-700 px-3 py-1 text-white">
          <span>{fmtNum(1)}</span>
          <span>{t("প্ল্যান বাছুন", "Choose plan")}</span>
        </span>
        <span className="h-px w-6 bg-neu-line" aria-hidden />
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 transition ${
            selectedPlan
              ? "border-leaf-700 bg-leaf-700 text-white"
              : "border-neu-line bg-neu-surface text-neu-muted"
          }`}
        >
          <span>{fmtNum(2)}</span>
          <span>{t("পেমেন্ট মাধ্যম", "Payment method")}</span>
        </span>
      </div>

      {/* Step 1: unified equal-height plan grid */}
      <div className={gridClass}>
        {plans.map((plan) => {
          const isSelected = selectedSlug === plan.slug;
          const months = Math.max(1, plan.duration_days / 30);
          const perMonth = Math.round(plan.price / months);
          const savingPct =
            plan.compare_price && plan.compare_price > plan.price
              ? Math.round(((plan.compare_price - plan.price) / plan.compare_price) * 100)
              : 0;

          return (
            <article
              key={plan.id}
              onClick={() => choosePlan(plan.slug)}
              className={`card relative flex h-full cursor-pointer flex-col rounded-2xl p-6 transition ${
                isSelected
                  ? "border-leaf-700 bg-neu-accent-soft/45 ring-2 ring-leaf-700/20 shadow-neu"
                  : plan.is_popular
                    ? "border-neu-accent/40 bg-neu-raised hover:border-leaf-700/60 hover:shadow-neu-sm"
                    : "border-neu-line hover:border-neu-accent/45 hover:shadow-neu-sm"
              }`}
            >
              {plan.is_popular ? (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-leaf-700 px-3.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-white shadow-sm">
                  {t("সবচেয়ে জনপ্রিয়", "Most popular")}
                </span>
              ) : null}

              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neu-muted">
                    {intervalLabel(plan.interval)} · {tierLabel(plan.tier)}
                  </p>
                  <h2 className="mt-1 text-[18px] font-bold leading-snug text-neu-ink">
                    {planName(plan)}
                  </h2>
                </div>
                {savingPct > 0 ? (
                  <span className="shrink-0 rounded-full bg-neu-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-neu-accent-strong">
                    {isBn ? `${toBn(savingPct)}% সাশ্রয়` : `${savingPct}% off`}
                  </span>
                ) : null}
              </div>

              <div className="mt-4">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-[30px] font-extrabold leading-none text-leaf-700">
                    {money(plan.price, isBn)}
                  </span>
                  {plan.compare_price && plan.compare_price > plan.price ? (
                    <span className="text-[13px] text-neu-faint line-through">
                      {money(plan.compare_price, isBn)}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1.5 text-[12px] font-medium text-neu-muted">
                  {plan.interval === "monthly"
                    ? t("প্রতি মাসে বিল করা হবে", "Billed monthly")
                    : t(`মাসে প্রায় ${money(perMonth, true)}`, `About ${money(perMonth, false)} / month`)}
                </p>
              </div>

              <p className="mt-3 rounded-xl border border-neu-line/70 bg-white/60 px-3 py-2 text-[11.5px] font-medium text-neu-ink">
                {isBn
                  ? `${toBn(plan.duration_days)} দিন · ${toBn(plan.max_devices)}টি ডিভাইস`
                  : `${plan.duration_days} days · ${plan.max_devices} ${plan.max_devices === 1 ? "device" : "devices"}`}
              </p>

              <ul className="mt-4 flex-1 space-y-2">
                {(plan.features as string[]).map((feature) => (
                  <li key={feature} className="flex gap-2 text-[12.5px] leading-relaxed text-neu-muted">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-leaf-700" aria-hidden />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  choosePlan(plan.slug);
                }}
                aria-pressed={isSelected}
                className={`mt-6 w-full min-h-[44px] rounded-xl text-[13px] font-semibold ${
                  isSelected
                    ? "btn-primary"
                    : "btn border border-neu-accent/55 bg-white/80 text-neu-accent-strong hover:border-leaf-700 hover:bg-neu-accent-soft/60"
                }`}
              >
                {isSelected ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden />
                    <span>{t("নির্বাচিত", "Selected")}</span>
                  </>
                ) : (
                  <>
                    <span>{t("এই প্ল্যান বেছে নিন", "Select plan")}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </>
                )}
              </button>
            </article>
          );
        })}
      </div>

      {/* Step 2: payment method panel (shown ONLY after a plan is selected) */}
      <div ref={paymentRef} id="plan-payment-panel" className="mx-auto max-w-3xl scroll-mt-24">
        {!selectedPlan ? (
          <p className="rounded-xl border border-dashed border-neu-line bg-neu-surface/60 px-4 py-3 text-center text-[12.5px] text-neu-muted">
            {t(
              "যেকোনো একটি প্ল্যান বেছে নিলে এখানে পেমেন্ট মাধ্যমগুলো দেখাবে।",
              "Select any plan above to choose your payment method and continue."
            )}
          </p>
        ) : (
          <section
            aria-label={t("পেমেন্ট মাধ্যম নির্বাচন", "Select payment method")}
            className="card overflow-hidden rounded-2xl border-leaf-700/25 shadow-neu-sm"
          >
            {/* Selected plan summary bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neu-line/80 bg-neu-accent-soft/50 px-5 py-4">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-leaf-700">
                  {t("ধাপ ২ · পেমেন্ট মাধ্যম বেছে নিন", "Step 2 · Choose payment method")}
                </p>
                <p className="mt-0.5 text-[16px] font-bold text-neu-ink">
                  {planName(selectedPlan)}
                  <span className="ml-2 text-[12px] font-medium text-neu-muted">
                    (
                    {isBn
                      ? `${toBn(selectedPlan.duration_days)} দিন · ${toBn(selectedPlan.max_devices)}টি ডিভাইস`
                      : `${selectedPlan.duration_days} days · ${selectedPlan.max_devices} ${selectedPlan.max_devices === 1 ? "device" : "devices"}`}
                    )
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[22px] font-extrabold text-leaf-700">
                  {money(selectedPlan.price, isBn)}
                </span>
                <button
                  type="button"
                  onClick={backToPlans}
                  className="rounded-lg border border-neu-line bg-white/80 px-2.5 py-1 text-[11.5px] font-semibold text-neu-muted transition hover:border-leaf-700/40 hover:text-neu-ink"
                >
                  {t("পরিবর্তন", "Change")}
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-6">
              {onlineMethods.length === 0 ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-center text-[13px] text-neu-ink">
                  <p className="font-semibold">
                    {t(
                      "এই মুহূর্তে কোনো অনলাইন পেমেন্ট মাধ্যম চালু নেই।",
                      "No online payment methods are currently active."
                    )}
                  </p>
                  <p className="mt-1 text-[12px] text-neu-muted">
                    {t("সহায়তার জন্য আমাদের সাথে যোগাযোগ করুন।", "Please contact support to complete payment.")}{" "}
                    <Link href="/contact" className="font-semibold text-leaf-700 hover:underline">
                      {t("যোগাযোগ", "Contact")}
                    </Link>
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {onlineMethods.map((m) => {
                      const allowed = isWithinLimit(m, selectedPlan.price);
                      const checked = selectedMethod?.code === m.code;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={!allowed}
                          onClick={() => setSelectedMethodCode(m.code)}
                          aria-pressed={checked}
                          className={`flex min-h-[64px] w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition ${
                            !allowed
                              ? "cursor-not-allowed border-neu-line/60 bg-neu-sunken/60 opacity-60"
                              : checked
                                ? "border-leaf-700 bg-neu-accent-soft/60 ring-1 ring-leaf-700/20"
                                : "border-neu-line bg-white/75 hover:border-leaf-700/45 hover:bg-neu-raised"
                          }`}
                        >
                          <span
                            className={`relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-neu-line/50 ${
                              checked ? "bg-white text-leaf-700" : "bg-neu-surface text-neu-ink"
                            }`}
                          >
                            {m.logo_url && canOptimize(m.logo_url) ? (
                              <Image
                                src={m.logo_url}
                                alt=""
                                fill
                                sizes="40px"
                                className="object-contain p-1"
                              />
                            ) : (
                              <MethodIcon kind={m.kind} code={m.code} />
                            )}
                          </span>

                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-bold text-neu-ink">
                              {methodName(m)}
                            </span>
                            {!allowed ? (
                              <span className="block text-[11px] font-medium text-[#92400e]">
                                {m.min_amount > 0 && selectedPlan.price < m.min_amount
                                  ? t(
                                      `ন্যূনতম ${money(m.min_amount, true)}`,
                                      `Min ${money(m.min_amount, false)}`
                                    )
                                  : t(
                                      `সর্বোচ্চ ${money(m.max_amount ?? 0, true)}`,
                                      `Max ${money(m.max_amount ?? 0, false)}`
                                    )}
                              </span>
                            ) : m.account_type ? (
                              <span className="block truncate text-[11px] capitalize text-neu-muted">
                                {m.account_type}
                              </span>
                            ) : (
                              <span className="block text-[11px] text-neu-muted">
                                {t("ম্যানুয়াল ভেরিফিকেশন", "Manual verification")}
                              </span>
                            )}
                          </span>

                          <span
                            className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition ${
                              checked
                                ? "border-leaf-700 bg-leaf-700 text-white"
                                : "border-neu-line bg-white text-transparent"
                            }`}
                          >
                            <Check className="h-3 w-3 stroke-[3]" aria-hidden />
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <p className="mt-4 flex items-start gap-2 rounded-xl bg-neu-surface px-3.5 py-2.5 text-[11.5px] leading-relaxed text-neu-muted">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-leaf-700" aria-hidden />
                    <span>
                      {t(
                        "পরবর্তী ধাপে নির্বাচিত মাধ্যমের পেমেন্ট নম্বর ও নির্দেশনা দেখানো হবে। টাকা পাঠিয়ে TrxID জমা দিলে যাচাইয়ের পর প্ল্যানটি সক্রিয় হবে।",
                        "Next, you'll see the payment number and instructions. After submitting your TrxID, your plan activates once verified."
                      )}
                    </span>
                  </p>

                  <button
                    type="button"
                    onClick={() => void startPayment()}
                    disabled={loading || (signedIn && !selectedMethod)}
                    className="btn-primary mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl text-[14px] font-semibold"
                  >
                    {loading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <ShieldCheck className="h-4 w-4" aria-hidden />
                    )}
                    <span>
                      {loading
                        ? t("প্রস্তুত হচ্ছে…", "Preparing checkout…")
                        : !signedIn
                          ? t("লগইন করে পেমেন্ট করুন", "Sign in to pay")
                          : selectedMethod
                            ? t(
                                `${money(selectedPlan.price, true)} — ${methodName(selectedMethod)} দিয়ে এগিয়ে যান`,
                                `Pay ${money(selectedPlan.price, false)} with ${methodName(selectedMethod)}`
                              )
                            : t("পেমেন্ট মাধ্যম বেছে নিন", "Select a payment method")}
                    </span>
                  </button>

                  {!signedIn ? (
                    <p className="mt-2.5 text-center text-[11.5px] text-neu-muted">
                      {t(
                        "লগইন করার পর এই প্ল্যানটি নির্বাচিত অবস্থায় ফিরে আসবে।",
                        "After signing in, you'll return with this plan selected."
                      )}
                    </p>
                  ) : null}
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
