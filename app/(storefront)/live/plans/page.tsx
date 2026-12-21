import type { Metadata } from "next";
import Link from "next/link";
import { Award, CheckCircle2, HelpCircle } from "lucide-react";
import { BiText } from "@/components/i18n/bi-text";
import { listPlans, getPremiumSettings } from "@/lib/premium";
import { getPublicMethods } from "@/lib/payment-methods";
import { currentUser } from "@/lib/api";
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

const FAQ = [
  {
    qBn: "প্রিমিয়ামে ঠিক কী পাওয়া যায়?",
    qEn: "What is included in Premium?",
    aBn: "সব খামারের সব লাইভ ক্যামেরা, ২ডি ও ৩ডি ম্যাপ, ডেইরি উৎপাদন ড্যাশবোর্ড এবং অর্ডারের খামার-সোর্স ট্রেসেবিলিটি। বেসিক প্ল্যানে প্রতি খামারের প্রথম ক্যামেরা দেখা যায়।",
    aEn: "All live cameras across every farm, 2D and 3D maps, dairy production dashboard, and farm-source traceability for orders. Basic shows each farm's primary camera.",
  },
  {
    qBn: "একসাথে কতটি ডিভাইসে চলবে?",
    qEn: "How many devices can watch at once?",
    aBn: "প্ল্যান অনুযায়ী ডিভাইস সীমা আলাদা (প্রতিটি প্ল্যান কার্ডে লেখা আছে)। নতুন ডিভাইসে লগইন করলে পুরোনো ডিভাইস স্বয়ংক্রিয়ভাবে বাদ যায় না — অ্যাকাউন্ট সেটিংস থেকে সরাতে হবে।",
    aEn: "Device limits vary by plan and are shown on each card. Signing in on a new device does not remove older ones automatically — remove them from account settings.",
  },
  {
    qBn: "মেয়াদ শেষ হলে কী হয়?",
    qEn: "What happens when a plan expires?",
    aBn: "৩ দিনের গ্রেস পিরিয়ড থাকে, ততক্ষণ অ্যাক্সেস চালু থাকে এবং রিনিউ করার রিমাইন্ডার আসে। এরপর ক্যামেরা লক হয়ে যায়, তবে অর্ডার ও অ্যাকাউন্ট স্বাভাবিক থাকে।",
    aEn: "You get a 3-day grace period with renewal reminders. After that, cameras lock while your orders and account remain completely intact.",
  },
  {
    qBn: "টাকা ফেরত পাওয়া যাবে?",
    qEn: "Can I get a refund?",
    aBn: "প্রথম ৭ দিনের মধ্যে ব্যবহার না করলে সম্পূর্ণ রিফান্ড — বিস্তারিত রিফান্ড পলিসিতে।",
    aEn: "Full refund within the first 7 days if unused. See our refund policy for details.",
  },
];

export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<{ activated?: string; failed?: string; plan?: string }>;
}) {
  const [plans, methods, user, params, settings] = await Promise.all([
    listPlans(true),
    getPublicMethods().catch(() => []),
    currentUser().catch(() => null),
    searchParams,
    getPremiumSettings(),
  ]);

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
          <BiText
            bn={`প্রথমে প্ল্যান সিলেক্ট করুন, এরপর সুবিধামতো পেমেন্ট মাধ্যম বেছে নিন। ${bn(settings.trial_minutes)} মিনিট ফ্রি ট্রায়াল আগেই নিতে পারেন — `}
            en={`Select a plan first, then choose your preferred payment method. You can also start a ${settings.trial_minutes}-minute free trial — `}
          />
          <Link href="/live/trial" className="font-semibold text-leaf-700 hover:underline">
            <BiText bn="এখানে" en="start here" />
          </Link>
          <BiText bn="।" en="." />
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
        <h2 className="mb-4 flex items-center justify-center gap-2 text-[16px] font-bold text-neu-ink">
          <HelpCircle className="h-4 w-4 text-leaf-700" aria-hidden />
          <BiText bn="সাধারণ প্রশ্ন" en="Frequently asked questions" />
        </h2>
        <div className="space-y-2.5">
          {FAQ.map((item) => (
            <details
              key={item.qEn}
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
