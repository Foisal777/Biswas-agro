import { REMOTE_IMAGES } from "@/lib/remote-images";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Eye, Lock, MapPin, Milk, Radio, ShieldCheck, Smartphone, Video } from "lucide-react";
import { FarmTypeIcon } from "@/components/icons/farm-type-icon";
import { listFarms, farmTypeLabelBn, isAnythingLive } from "@/lib/farms";
import { listPlans, resolvePremiumState } from "@/lib/premium";
import { currentUser } from "@/lib/api";
import { SectionHeader } from "@/components/ui";
import { getStoreSettings } from "@/lib/site-settings";
import { alternatesFor } from "@/lib/seo";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "লাইভ খামার — নিজের চোখে দেখুন",
  description:
    "বিশ্বাস এগ্রোর খামারে বসানো লাইভ ক্যামেরা দেখুন — সবজি তোলা, গাভীর দোহন, ডিম বাছাই সবকিছু সরাসরি। ১০ মিনিট ফ্রি ট্রায়াল।",
  alternates: alternatesFor("/live"),
  openGraph: { title: "লাইভ খামার ক্যামেরা | বিশ্বাস এগ্রো", url: "/live" },
};

/* Rendered per request with a 5-minute ISR cache. Prerendering this page needs
   Supabase at build time; a slow connection there fails the whole deploy, so it
   renders on first request instead. */
export const dynamic = "force-dynamic";

export default async function LiveHubPage() {
  const [farms, plans, store, user] = await Promise.all([
    listFarms({}),
    listPlans(true),
    getStoreSettings(),
    currentUser().catch(() => null),
  ]);
  const premiumState = user
    ? await resolvePremiumState(user.id, user.role ?? null).catch(() => null)
    : null;
  const isPremiumMember = Boolean(premiumState?.isPremium || premiumState?.reason === "premium");
  const trialUsed = Boolean(!isPremiumMember && premiumState?.trial?.expiresAt && !premiumState?.trial?.active);
  const online = farms.reduce((n, f) => n + (f.online_cameras ?? 0), 0);
  const cameras = farms.reduce((n, f) => n + (f.camera_count ?? 0), 0);
  /* Channels are counted apart from cameras — see `setCameraCounts` in
     lib/farms.ts for why adding them together was a lie in the stats bar. */
  const channels = farms.reduce((n, f) => n + ((f.tv_count as number | undefined) ?? 0), 0);
  /* Sorting has to see channels as live too (a farm whose only video is a free
     channel is worth a visit), and `isAnythingLive` is the one definition. */
  const liveNow = farms.filter(isAnythingLive).length;
  const featured = plans.find((p) => p.is_popular) ?? plans[0];

  const byType = farms.reduce<Record<string, number>>((acc, f) => {
    acc[f.type] = (acc[f.type] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div>
      {/* ------------------------------------------------------------ hero */}
      <section className="relative overflow-hidden border-b border-white/5">
        <div className="absolute inset-0 -z-10">
          <Image src={REMOTE_IMAGES.farm} alt="" fill priority sizes="100vw" className="object-cover opacity-25" />
          <div className="absolute inset-0 bg-gradient-to-b from-scrim/50 via-scrim/85 to-scrim" />
        </div>

        <div className="container-x py-14 sm:py-20">
          <span className="eyebrow mb-4">
            <Radio className="h-3.5 w-3.5" /> লাইভ ফার্ম মনিটরিং
          </span>
          <h1 className="max-w-3xl text-[28px] font-bold leading-tight text-white sm:text-[42px]">
            আপনার খাবার কোথা থেকে আসছে — <span className="text-[#7CE3B4]">নিজের চোখে দেখুন</span>
          </h1>
          <p className="mt-4 max-w-2xl text-[14.5px] leading-relaxed text-white/70">
            প্রতিটি খামারে বসানো ক্যামেরা দিয়ে আপনি সরাসরি দেখতে পারবেন সবজি তোলা, গাভীর দোহন, ডিম বাছাই ও
            প্যাকিং। কোনো সম্পাদনা নেই — যা হচ্ছে, তাই দেখছেন।
          </p>
          {/* Says what is playing right now, including free TV channels — a
              visitor deciding whether to bother should not have to open a farm
              to find out that its only video is a channel, which the old
              camera-only count reported as "nothing live". */}
          {liveNow > 0 && (
            <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-red-500/25 bg-red-500/10 px-3 py-1 text-[12px] font-semibold text-[#ffb4a8]">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-500" />
              </span>
              এখনই লাইভ: {toBn(liveNow)}টি খামার
            </p>
          )}

          <div className="mt-7 flex flex-wrap items-center gap-3">
            {isPremiumMember ? (
              <Link href="/live/farms" className="btn-primary">
                <Video className="h-4 w-4" /> লাইভ খামার দেখুন
              </Link>
            ) : trialUsed ? (
              <>
                <Link href="/live/plans" className="btn-primary">
                  প্রিমিয়াম প্ল্যান নিন
                </Link>
                <Link href="/live/farms" className="btn-ghost">
                  সব খামার দেখুন <ArrowRight className="h-4 w-4" />
                </Link>
              </>
            ) : (
              <>
                <Link href="/live/trial" className="btn-primary">
                  <Video className="h-4 w-4" /> ১০ মিনিট ফ্রি দেখুন
                </Link>
                <Link href="/live/farms" className="btn-ghost">
                  সব খামার দেখুন <ArrowRight className="h-4 w-4" />
                </Link>
              </>
            )}
            {!isPremiumMember && !trialUsed && featured && (
              <Link href="/live/plans" className="text-[13px] text-[#7CE3B4]/90 underline-offset-4 hover:underline">
                প্রিমিয়াম {formatTaka(featured.price)}/মাস থেকে
              </Link>
            )}
          </div>
          {trialUsed ? (
            <p className="mt-3 text-[12.5px] font-medium text-amber-200/95">
              আপনি ইতিমধ্যে আপনার ফ্রি ট্রায়াল ব্যবহার করেছেন — সব লাইভ ক্যামেরা দেখতে প্রিমিয়াম প্ল্যান নিন।
            </p>
          ) : null}

          <dl className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "লাইভ ক্যামেরা", value: online, suffix: `/${cameras}` },
              /* Only shown once at least one channel exists, so a site that has
                 never used the TV option is byte-for-byte what it was. */
              ...(channels ? [{ label: "টিভি চ্যানেল", value: channels, suffix: "" }] : []),
              { label: "খামার", value: farms.length, suffix: "" },
              { label: "জেলা", value: new Set(farms.map((f) => f.district)).size, suffix: "" },
              { label: "ফ্রি ট্রায়াল", value: 10, suffix: " মিনিট" },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
                <dt className="text-[11px] uppercase tracking-wide text-white/55">{stat.label}</dt>
                <dd className="mt-1 text-xl font-bold text-[#7CE3B4]">
                  {toBn(stat.value)}
                  <span className="text-sm font-medium text-white/50">{stat.suffix}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* --------------------------------------------------------- dairy CTA */}
      <section className="container-x py-12">
        <Link
          href="/live/dairy"
          className="group relative block overflow-hidden rounded-2xl border border-neu-accent/20 bg-gradient-to-br from-neu-accent-soft via-neu-raised to-neu-surface p-6 transition hover:border-mint/40 sm:p-8"
        >
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-xl">
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-mint/12 px-2.5 py-1 text-[11px] font-semibold text-[#1a6245]">
                <Milk className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
                ডেইরি লাইভ
              </span>
              <h2 className="text-xl font-bold text-neu-ink sm:text-2xl">
                আজ কত লিটার দুধ এসেছে — লাইভ দেখুন
              </h2>
              <p className="mt-2 text-[13.5px] leading-relaxed text-sand-100/60">
                টাঙ্গাইল ডেইরি ফার্মের গোয়ালঘর, দোহন ও কোল্ড রুমের ক্যামেরা একসাথে — সাথে আজকের উৎপাদন ও
                বিক্রির হিসাব।
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-mint px-5 py-2.5 text-sm font-bold text-white transition group-hover:gap-3">
              ডেইরি লাইভ দেখুন <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </Link>
      </section>

      {/* ------------------------------------------------------------- farms */}
      <section className="container-x pb-14">
        <SectionHeader
          eyebrow="খামার ডিরেক্টরি"
          title="যে খামারগুলো দেখতে পারবেন"
          subtitle="প্রতিটি খামারের কৃষক, অবস্থান, সার্টিফিকেশন ও লাইভ ক্যামেরার সংখ্যা দেখুন।"
          action={
            /* This used to be a 13px text link — the only route to the whole
               directory, and easy to miss under six cards. It is now the same
               button shape as the rest of the page, so it reads as the way to
               see everything rather than decoration. */
            <Link
              href="/live/farms"
              className="inline-flex items-center gap-2 rounded-full bg-neu-accent px-5 py-2.5 text-[13px] font-bold text-white shadow-neu-accent-sm transition hover:gap-2.5 hover:bg-neu-accent-strong"
            >
              সব দেখুন
              <ArrowRight className="h-4 w-4" />
            </Link>
          }
        />

        {/* farms.slice — listFarms() puts every farm with a live camera first,
            so these six are the six that are actually running right now. */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {farms.slice(0, 6).map((farm) => (
            <Link
              key={farm.id}
              href={`/live/farms/${farm.slug}`}
              className="group card overflow-hidden transition hover:-translate-y-0.5 hover:border-leaf-600/40"
            >
              <div className="relative aspect-[16/9] overflow-hidden">
                <Image
                  src={farm.cover || REMOTE_IMAGES.farm}
                  alt={farm.name_bn}
                  fill
                  sizes="(max-width:768px) 100vw, 33vw"
                  className="object-cover transition duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-scrim via-scrim/35 to-transparent" />
                <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                  <span className={`h-1.5 w-1.5 rounded-full ${isAnythingLive(farm) ? "bg-red-500" : "bg-white/35"}`} />
                  {(() => {
                    const cams = farm.online_cameras ?? 0;
                    const tv = (farm as { tv_online?: number }).tv_online ?? 0;
                    const parts: string[] = [];
                    if (cams) parts.push(`${toBn(cams)} লাইভ`);
                    if (tv) parts.push(`${toBn(tv)} টিভি`);
                    return parts.length ? parts.join(" · ") : "অফলাইন";
                  })()}
                </span>
                <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-white/85 backdrop-blur">
                  <FarmTypeIcon type={farm.type} className="h-4 w-4 shrink-0" />
                  {farmTypeLabelBn[farm.type]}
                </span>
              </div>

              <div className="p-4">
                <h3 className="text-[15px] font-bold text-neu-ink group-hover:text-neu-accent">{farm.name_bn}</h3>
                <p className="mt-1 flex items-center gap-1 text-[12px] text-sand-100/70">
                  <MapPin className="h-3 w-3" /> {farm.upazila ? `${farm.upazila}, ` : ""}
                  {farm.district}
                </p>
                <p className="mt-2.5 line-clamp-2 text-[12.5px] leading-relaxed text-sand-100/70">
                  {farm.description_bn}
                </p>
                <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-3">
                  <span className="flex items-center gap-1.5 text-[11.5px] text-sand-100/60">
                    <ShieldCheck className="h-3.5 w-3.5 text-leaf-400" />
                    {farm.certifications?.[0] ?? "যাচাইকৃত খামার"}
                  </span>
                  <span className="text-[11.5px] font-semibold text-mint">
                    {(() => {
                      const cams = farm.camera_count ?? 0;
                      const tv = (farm as { tv_count?: number }).tv_count ?? 0;
                      const parts: string[] = [];
                      if (cams) parts.push(`${toBn(cams)} ক্যামেরা`);
                      if (tv) parts.push(`${toBn(tv)} টিভি`);
                      return parts.length ? parts.join(" · ") : "ভিডিও নেই";
                    })()}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>

        {/* type chips */}
        <div className="mt-8 flex flex-wrap gap-2">
          {Object.entries(byType).map(([type, count]) => (
            <Link
              key={type}
              href={`/live/farms?type=${type}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-[12px] text-sand-100/70 transition hover:border-mint/40 hover:text-mint"
            >
              <FarmTypeIcon type={type} className="h-4 w-4 shrink-0" />
              <span>{farmTypeLabelBn[type as keyof typeof farmTypeLabelBn]}</span>
              <span className="text-sand-100/60">({toBn(count)})</span>
            </Link>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------- plans */}
      <section className="border-t border-white/5 bg-ink-800/40 py-14">
        <div className="container-x">
          <SectionHeader
            align="center"
            eyebrow="প্রিমিয়াম"
            title="যেকোনো সময়, যেকোনো ক্যামেরা"
            subtitle={
              isPremiumMember
                ? "আপনার প্রিমিয়াম প্ল্যান সক্রিয় আছে — নিচে থেকে প্ল্যান পরিবর্তন বা মেয়াদ বাড়াতে পারবেন।"
                : trialUsed
                  ? "আপনি ইতিমধ্যে আপনার ফ্রি ট্রায়াল ব্যবহার করেছেন — সব ক্যামেরা দেখতে মাসিক, ষান্মাসিক বা বাৎসরিক প্ল্যান নিন।"
                  : "১০ মিনিট ফ্রি ট্রায়াল দিয়ে শুরু করুন — তারপর মাসিক, ষান্মাসিক বা বাৎসরিক প্ল্যান নিন।"
            }
          />
          <div className="grid gap-3 sm:grid-cols-3">
            {plans.slice(0, 3).map((plan) => (
              <div
                key={plan.id}
                className={`relative rounded-xl border p-5 ${
                  plan.is_popular ? "border-mint/45 bg-leaf-900/25" : "border-white/8 bg-white/[0.02]"
                }`}
              >
                {plan.is_popular && (
                  <span className="absolute -top-2.5 left-4 rounded-full bg-mint px-2 py-0.5 text-[10px] font-bold text-white">
                    জনপ্রিয়
                  </span>
                )}
                <h3 className="text-sm font-bold text-neu-ink">{plan.name_bn}</h3>
                <p className="mt-2 text-2xl font-bold text-mint">
                  {formatTaka(plan.price)}
                  <span className="text-[12px] font-medium text-sand-100/60">
                    /{plan.interval === "monthly" ? "মাস" : plan.interval === "yearly" ? "বছর" : "৬ মাস"}
                  </span>
                </p>
                <ul className="mt-3 space-y-1.5">
                  {(plan.features as string[]).slice(0, 3).map((f) => (
                    <li key={f} className="flex gap-1.5 text-[12px] text-sand-100/60">
                      <Check className="mt-0.5 h-3 w-3 shrink-0 text-leaf-400" /> {f}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-7 text-center">
            <Link href="/live/plans" className="btn-primary">
              সব প্ল্যান ও দাম দেখুন <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------- trust */}
      <section className="container-x py-12">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { Icon: Lock, title: "ক্যামেরা সোর্স গোপন", body: "RTSP/IP ঠিকানা কখনো ব্রাউজারে যায় না — শুধু ৫ মিনিটের স্বাক্ষরিত টোকেন।" },
            { Icon: Eye, title: "সম্পাদনা নেই", body: "কোনো রেকর্ড করা ভিডিও নয় — প্রতিটি ফ্রেম সরাসরি খামার থেকে আসে।" },
            { Icon: Smartphone, title: "মোবাইলে হালকা", body: "ডেটা বাঁচাতে HLS অ্যাডাপ্টিভ স্ট্রিমিং ও লো-ল্যাটেন্সি মোড।" },
          ].map(({ Icon, title, body }) => (
            <div key={title} className="rounded-xl border border-white/8 bg-white/[0.02] p-4">
              <Icon className="h-5 w-5 text-neu-accent" strokeWidth={1.75} aria-hidden />
              <h3 className="mt-2 text-[13px] font-bold text-neu-ink">{title}</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-sand-100/70">{body}</p>
            </div>
          ))}
        </div>
        <p className="mt-8 text-center text-[12px] text-sand-100/60">
          প্রশ্ন আছে? কল করুন <a href={`tel:${store.phone}`} className="text-mint">{store.phone_display}</a>
        </p>
      </section>
    </div>
  );
}

function formatTaka(n: number): string {
  return `৳${Number(n).toLocaleString("en-IN")}`;
}

function toBn(n: number): string {
  return String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
}
