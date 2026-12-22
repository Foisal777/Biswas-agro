import type { Metadata } from "next";
import Link from "next/link";
import { Award, CheckCircle2, HelpCircle } from "lucide-react";
import { BiText } from "@/components/i18n/bi-text";
import { listPlans, getPremiumSettings, resolvePremiumState } from "@/lib/premium";
import { getPublicMethods } from "@/lib/payment-methods";
import { currentUser } from "@/lib/api";
import { db, isDbConfigured } from "@/lib/db";
import { PlanSelectorCheckout } from "@/components/live/plan-checkout";
import { RedeemCode } from "@/components/live/redeem-code";
import { alternatesFor } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "প্রিমিয়াম প্ল্যান ও দাম",
  description:
    "লাইভ খামার ক্যামেরার প্রিমিয়াম প্ল্যান — মাসিক থেকে বাৎসরিক পর্যন্ত। বিকাশ, নগদ, রকেট বা অ্যাক্সেস কোড দিয়ে পেমেন্ট করুন।",
  alternates: alternatesFor("/live/plans"),
};

const PLANS_FAQ_GROUP = "প্রিমিয়াম প্ল্যান";

const DEFAULT_FAQ = [
  {
    id: "default-1",
    qBn: "প্রিমিয়ামে ঠিক কী পাওয়া যায়?",
    qEn: "What is included in Premium?",
    aBn: "খামারের লাইভ ক্যামেরা, HD স্ট্রিমিং, ফিডিং ও হেলথ লগ, এবং অগ্রাধিকার সাপোর্ট। প্রতিটি প্ল্যানের সাথে যেসব সুবিধা আছে তা উপরের প্ল্যান কার্ডেই লেখা থাকে।",
    aEn: "Farm live cameras, HD streaming, feeding & health logs, and priority support. Every included feature is listed right on each plan card above.",
  },
  {
    id: "default-2",
    qBn: "একসাথে কতটি ডিভাইস চলবে?",
    qEn: "How many devices can watch at once?",
    aBn: "আপনার প্ল্যানে যতটি ডিভাইস আছে (যেমন ২টি)। নতুন ডিভাইসে লগইন করে দেখতে পারবেন, সীমা পূর্ণ হলে পুরোনো ডিভাইস /account/premium থেকে রিমুভ করে নিন।",
    aEn: "Up to the device limit shown on your plan card (for example 2 devices). When full, remove an older device from /account/premium.",
  },
  {
    id: "default-3",
    qBn: "মেয়াদ শেষ হলে কী হয়?",
    qEn: "What happens when a plan expires?",
    aBn: "তিন দিন গ্রেস পিরিয়ড থাকে — এর মধ্যে রিনিউ করলে কোনো বিরতি হবে না। তারপর লাইভ বন্ধ হবে, তবে আপনার অর্ডার ও অ্যাকাউন্ট আগের মতোই থাকবে।",
    aEn: "You get a 3-day grace period with zero interruption when renewed. After that, live access pauses while your orders and account remain intact.",
  },
  {
    id: "default-4",
    qBn: "টাকা ফেরত পাওয়া যাবে?",
    qEn: "Can I get a refund?",
    aBn: "পেমেন্ট ভেরিফাই হওয়ার আগে ভুল হলে বাতিল করে টাকা ফেরত পাবেন। ভেরিফাই হয়ে চালু হওয়ার পর রিফান্ড প্রযোজ্য নয় — কোনো সমস্যা হলে হেল্পলাইনে যোগাযোগ করুন।",
    aEn: "Mistaken payments can be cancelled and refunded before verification. Once activated after verification, refunds do not apply — contact support for help.",
  },
];

const DEFAULT_EN_BY_Q = new Map(DEFAULT_FAQ.map((item) => [item.qBn.trim(), item]));

type PlanFaqItem = { id: string; qBn: string; qEn: string; aBn: string; aEn: string };

async function loadPlansFaq(): Promise<PlanFaqItem[]> {
  if (!isDbConfigured()) return DEFAULT_FAQ;
  try {
    const { data, error } = await db()
      .from("faq_items")
      .select("id, question_bn, answer_bn, is_active, sort_order")
      .eq("group_bn", PLANS_FAQ_GROUP)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error || !data) return DEFAULT_FAQ;
    /* If the group has never been created in DB, show the bundled defaults.
       Once any row exists in this group, honor admin edits/hides/deletions verbatim. */
    if (data.length === 0) return DEFAULT_FAQ;
    return data
      .filter((row) => row.is_active)
      .map((row) => {
        const match = DEFAULT_EN_BY_Q.get(row.question_bn.trim());
        const sameAnswer = match && match.aBn.trim() === row.answer_bn.trim();
        return {
          id: row.id,
          qBn: row.question_bn,
          qEn: match ? match.qEn : row.question_bn,
          aBn: row.answer_bn,
          aEn: sameAnswer ? match.aEn : row.answer_bn,
        };
      });
  } catch {
    return DEFAULT_FAQ;
  }
}

export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<{ activated?: string; failed?: string; plan?: string }>;
}) {
  const [plans, methods, user, params, settings, faqItems] = await Promise.all([
    listPlans(true),
    getPublicMethods().catch(() => []),
    currentUser().catch(() => null),
    searchParams,
    getPremiumSettings(),
    loadPlansFaq(),
  ]);
  const premiumState = user
    ? await resolvePremiumState(user.id, user.role ?? null).catch(() => null)
    : null;
  const isPremiumMember = Boolean(premiumState?.isPremium || premiumState?.reason === "premium");
  const trialUsed = Boolean(!isPremiumMember && premiumState?.trial?.expiresAt && !premiumState?.trial?.active);

  const onlineMethods = methods.filter((m) => m.kind !== "cod" && m.code.toLowerCase() !== "cod");

  return (
    <div className="container-x py-10 sm:py-14">
      {params.activated ? (
        <div className="mx-auto mb-6 max-w-2xl rounded-2xl border border-neu-accent/40 bg-neu-accent-soft/70 p-4 text-center">
          <p className="flex items-center justify-center gap-2 text-[13.5px] font-bold text-leaf-700">
            <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden />
            <BiText
              bn="পেমেন্ট সফল — আপনার প্রিমিয়াম সক্রিয় হয়েছে"
              en="Payment confirmed — your Premium access is active"
            />
          </p>
          <Link
            href="/live/farms"
            className="mt-1 inline-block text-[12px] font-semibold text-leaf-700 hover:underline"
          >
            <BiText bn="এখনই লাইভ ক্যামেরা দেখুন →" en="Watch live farm cameras →" />
          </Link>
        </div>
      ) : null}

      {params.failed ? (
        <div className="mx-auto mb-6 max-w-2xl rounded-2xl border border-red-300 bg-red-50 p-4 text-center text-[13px] font-medium text-red-700">
          <BiText
            bn="পেমেন্ট সম্পন্ন হয়নি। আবার চেষ্টা করুন বা সাপোর্টে যোগাযোগ করুন।"
            en="Payment was not completed. Please try again or contact support."
          />
        </div>
      ) : null}

      <header className="mb-8 text-center">
        <span className="eyebrow mb-3">
          <Award className="h-3.5 w-3.5" aria-hidden />
          <BiText bn="প্রিমিয়াম" en="Premium" />
        </span>
        <h1 className="text-[26px] font-bold leading-tight text-neu-ink sm:text-[36px]">
          <BiText bn="আপনার প্ল্যান বেছে নিন" en="Choose your plan" />
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-[13.5px] leading-relaxed text-neu-muted">
          {isPremiumMember ? (
            <BiText
              bn="আপনার প্রিমিয়াম মেম্বারশিপ সক্রিয় আছে — নিচে থেকে প্ল্যান পরিবর্তন বা মেয়াদ বাড়াতে পারবেন।"
              en="Your Premium membership is active — you can renew or upgrade your plan below."
            />
          ) : trialUsed ? (
            <BiText
              bn="আপনি ইতিমধ্যে আপনার ফ্রি ট্রায়াল ব্যবহার করেছেন — সব লাইভ ক্যামেরা দেখতে পছন্দের প্রিমিয়াম প্ল্যান বেছে নিন।"
              en="You have already used your free trial — select a Premium plan below to watch all live cameras."
            />
          ) : (
            <>
              <BiText
                bn={`প্রথমে প্ল্যান সিলেক্ট করুন, এরপর সুবিধামতো পেমেন্ট মাধ্যম বেছে নিন। ${bn(settings.trial_minutes)} মিনিট ফ্রি ট্রায়াল আগেই নিতে পারেন — `}
                en={`Select a plan first, then choose your preferred payment method. You can also start a ${settings.trial_minutes}-minute free trial — `}
              />
              <Link href="/live/trial" className="font-semibold text-leaf-700 hover:underline">
                <BiText bn="এখানে" en="start here" />
              </Link>
              <BiText bn="।" en="." />
            </>
          )}
        </p>
      </header>

      <PlanSelectorCheckout
        plans={plans}
        methods={onlineMethods}
        signedIn={Boolean(user)}
        initialPlanSlug={params.plan}
      />

      {/* redeem access code */}
      <div className="mx-auto mt-10 max-w-md">
        <RedeemCode signedIn={Boolean(user)} />
      </div>

      {/* faq */}
      <section className="mx-auto mt-14 max-w-2xl">
        {faqItems.length > 0 ? (
          <>
            <h2 className="mb-4 flex items-center justify-center gap-2 text-[16px] font-bold text-neu-ink">
              <HelpCircle className="h-4 w-4 text-leaf-700" aria-hidden />
              <BiText bn="সাধারণ প্রশ্ন" en="Frequently asked questions" />
            </h2>
            <div className="space-y-2.5">
              {faqItems.map((item) => (
                <details
                  key={item.id}
                  className="card group rounded-2xl p-4 [&_summary::-webkit-details-marker]:hidden"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-3 text-[13.5px] font-semibold text-neu-ink">
                    <BiText bn={item.qBn} en={item.qEn} />
                    <span className="text-lg font-medium text-leaf-700 transition group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-neu-muted">
                    <BiText bn={item.aBn} en={item.aEn} />
                  </p>
                </details>
              ))}
            </div>
          </>
        ) : null}
        <p className="mt-6 text-center text-[12px] text-neu-muted">
          <BiText bn="আরও প্রশ্ন? " en="More questions? " />
          <Link href="/faq" className="font-semibold text-leaf-700 hover:underline">
            <BiText bn="পূর্ণ FAQ" en="Full FAQ" />
          </Link>{" "}
          ·{" "}
          <Link href="/contact" className="font-semibold text-leaf-700 hover:underline">
            <BiText bn="যোগাযোগ" en="Contact" />
          </Link>
        </p>
      </section>
    </div>
  );
}

function bn(n: number): string {
  return String(n ?? 0).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
}
