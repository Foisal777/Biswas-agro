import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, BadgeCheck, Lock, ShieldCheck, Truck, Undo2 } from "lucide-react";
import { REMOTE_IMAGES } from "@/lib/remote-images";

/**
 * The shell every auth screen sits in.
 *
 *   variant="site"  → /login, /signup, /forgot-password
 *                     Immersive photo panel left, form card right. The panel
 *                     is where the brand does the selling; the card stays quiet
 *                     so the fields are the only thing competing for attention.
 *
 *   variant="panel" → /foisal/login
 *                     An operator screen: no photo, no marketing, a dark frame
 *                     with the encrypted badge and a way back to the store.
 *
 * Layout, copy and motion only — every form lives in its own file, so the
 * customer door and the admin door can evolve independently.
 */

type Variant = "site" | "panel";

const PROOF = [
  { Icon: Truck, label: "৬৪ জেলায় ডেলিভারি" },
  { Icon: ShieldCheck, label: "নিরাপদ পেমেন্ট" },
  { Icon: Undo2, label: "সহজ রিটার্ন" },
];

const STATS = [
  { value: "৪৭+", label: "খামারি পণ্য" },
  { value: "৬৪", label: "জেলা" },
  { value: "২৪–৪৮", label: "ঘণ্টায় ডেলিভারি" },
];

export function AuthFrame({
  variant = "site",
  title,
  subtitle,
  eyebrow,
  children,
  footer,
}: {
  variant?: Variant;
  title: string;
  subtitle: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const isPanel = variant === "panel";

  return (
    <div
      className={`relative min-h-dvh overflow-x-clip ${
        isPanel ? "bg-[#08160f] text-[#eef3ec]" : "bg-[#f7f3e8] text-[#1d2a1f]"
      }`}
    >
      {/* ── ambience ─────────────────────────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div
          className="auth-orb absolute -left-40 -top-48 h-[520px] w-[520px] rounded-full blur-[140px]"
          style={{
            background: isPanel ? "rgba(31,122,77,.40)" : "rgba(163,230,53,.22)",
            ["--dur" as string]: "30s",
          }}
        />
        <div
          className="auth-orb absolute -bottom-56 right-[-10%] h-[560px] w-[560px] rounded-full blur-[140px]"
          style={{
            background: isPanel ? "rgba(196,99,63,.20)" : "rgba(196,99,63,.16)",
            ["--dur" as string]: "36s",
            ["--d" as string]: "-10s",
          }}
        />
        {!isPanel ? (
          <div
            className="absolute inset-0 opacity-[0.55]"
            style={{
              backgroundImage:
                "radial-gradient(rgba(31,122,77,.10) 1px, transparent 1px)",
              backgroundSize: "22px 22px",
              maskImage: "radial-gradient(ellipse at 50% 0%, black 20%, transparent 68%)",
              WebkitMaskImage: "radial-gradient(ellipse at 50% 0%, black 20%, transparent 68%)",
            }}
          />
        ) : null}
      </div>

      <div className={`relative grid min-h-dvh w-full ${isPanel ? "" : "lg:grid-cols-[1.04fr_0.96fr]"}`}>
        {/* ── brand panel ────────────────────────────────────────────────── */}
        {!isPanel ? (
          <aside className="relative hidden overflow-hidden lg:sticky lg:top-0 lg:block lg:h-dvh">
            <Image
              src={REMOTE_IMAGES.auth}
              alt="বিশ্বাস এগ্রোর খামারে টাটকা শাকসবজি"
              fill
              priority
              sizes="(min-width: 1024px) 52vw, 100vw"
              className="auth-kenburns object-cover"
            />
            {/* three stacked washes: photo → depth → legible white type */}
            <div className="absolute inset-0 bg-gradient-to-t from-[#03110a] via-[#03110a]/82 to-[#03110a]/38" />
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_10%,rgba(47,143,102,.45),transparent_60%)]" />
            <div className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent auth-sweep" />

            <div className="relative flex h-full flex-col justify-between p-10 xl:p-14">
              <div className="flex items-center justify-between">
                <Link href="/" className="group inline-flex items-center gap-3 text-white">
                  <Image
                    src="/brand/bishwas-agro-logo.webp"
                    alt="বিশ্বাস এগ্রো লোগো"
                    width={52}
                    height={47}
                    className="h-11 w-auto shrink-0 object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.45)] transition-transform duration-300 group-hover:scale-105"
                  />
                  <span className="text-[17px] font-bold tracking-tight">বিশ্বাস এগ্রো</span>
                </Link>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10.5px] font-semibold text-white/85 backdrop-blur">
                  <BadgeCheck className="h-3.5 w-3.5" /> ১০০% খাঁটি
                </span>
              </div>

              <div className="max-w-[30ch]">
                <p className="text-[34px] font-bold leading-[1.28] tracking-tight text-white xl:text-[40px]">
                  খামারের তাজা বাজার,
                  <br />
                  আপনার রান্নাঘরে
                </p>
                <p className="mt-4 max-w-[36ch] text-[13px] leading-relaxed text-white/65">
                  সকালে তোলা সবজি, সন্ধ্যায় আপনার হাতে। কোনো গুদাম নেই, কোনো কেমিক্যাল নেই।
                </p>

                <div className="mt-7 grid grid-cols-3 gap-2.5">
                  {STATS.map((s) => (
                    <div
                      key={s.label}
                      className="rounded-2xl border border-white/12 bg-white/[0.07] px-3 py-2.5 backdrop-blur"
                    >
                      <p className="text-[16px] font-bold leading-none text-white">{s.value}</p>
                      <p className="mt-1 text-[10px] leading-tight text-white/55">{s.label}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-white/50">
                {PROOF.map(({ Icon, label }) => (
                  <span key={label} className="inline-flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 text-[#a3e635]" /> {label}
                  </span>
                ))}
              </div>
            </div>
          </aside>
        ) : null}

        {/* ── form column ────────────────────────────────────────────────── */}
        <section
          className={`relative flex min-w-0 items-start justify-center px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] sm:items-center sm:px-8 sm:py-10 ${
            isPanel ? "" : "lg:min-h-dvh"
          }`}
        >
          <div className="w-full max-w-[438px]">
            {isPanel ? (
              <div className="mb-4 flex items-center justify-between">
                <Link
                  href="/"
                  className="inline-flex items-center gap-2 text-[12px] text-white/60 transition hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> সাইটে ফিরুন
                </Link>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[10.5px] font-semibold text-white/80">
                  <Lock className="h-3 w-3" /> এনক্রিপ্টেড
                </span>
              </div>
            ) : (
              <div className="mb-6 flex items-center justify-between lg:hidden">
                <Link href="/" className="inline-flex items-center gap-2.5 text-[#1c1917]">
                  <Image
                    src="/brand/bishwas-agro-logo.webp"
                    alt="বিশ্বাস এগ্রো লোগো"
                    width={48}
                    height={44}
                    className="h-10 w-auto shrink-0 object-contain drop-shadow-sm"
                  />
                  <span className="text-[16px] font-bold tracking-tight">বিশ্বাস এগ্রো</span>
                </Link>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#dcd4bd] bg-white/70 px-2.5 py-1 text-[10.5px] font-semibold text-[#5d6b58]">
                  <ShieldCheck className="h-3 w-3 text-[#c2410c]" /> নিরাপদ
                </span>
              </div>
            )}

            <div
              className={`relative overflow-hidden rounded-[30px] border p-6 sm:p-7 ${
                isPanel
                  ? "border-white/12 bg-[#0f231a]/92 shadow-[0_30px_80px_-40px_rgba(0,0,0,.9)] backdrop-blur"
                  : "border-[#e6dec6] bg-white shadow-[0_1px_0_rgba(255,255,255,.9)_inset,0_28px_60px_-34px_rgba(15,40,25,.35)]"
              }`}
            >
              {/* hairline highlight across the top edge — reads as glass */}
              <span
                aria-hidden
                className={`pointer-events-none absolute inset-x-0 top-0 h-px ${
                  isPanel ? "bg-white/20" : "bg-gradient-to-r from-transparent via-[#d8cfb4] to-transparent"
                }`}
              />

              <header className="mb-6">
                {eyebrow ? (
                  <p
                    className={`mb-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.12em] ${
                      isPanel
                        ? "bg-white/10 text-[#9fe0ba]"
                        : "bg-[#c2410c]/[0.08] text-[#9a3412]"
                    }`}
                  >
                    {eyebrow}
                  </p>
                ) : null}
                <h1
                  className={`text-[26px] font-bold leading-[1.2] tracking-tight ${
                    isPanel ? "text-white" : "text-[#16231a]"
                  }`}
                >
                  {title}
                </h1>
                <p
                  className={`mt-2 text-[12.5px] leading-relaxed ${
                    isPanel ? "text-white/60" : "text-[#6d7a68]"
                  }`}
                >
                  {subtitle}
                </p>
              </header>

              {children}
            </div>

            {/* trust strip — sits outside the card so the card stays calm */}
            {!isPanel ? (
              <div className="mt-4 flex items-center justify-center gap-4 text-[10.5px] text-[#7d8a77]">
                {PROOF.map(({ Icon, label }) => (
                  <span key={label} className="inline-flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 text-[#c2410c]/70" /> {label}
                  </span>
                ))}
              </div>
            ) : null}

            {footer ? (
              <div
                className={`mt-3 text-center text-[11px] leading-relaxed ${
                  isPanel ? "text-white/40" : "text-[#8b9587]"
                }`}
              >
                {footer}
              </div>
            ) : null}

            {isPanel ? (
              <p className="mt-4 text-center text-[10.5px] text-white/30">
                সব লগইন ও ব্যর্থ চেষ্টা অডিট লগে থাকে
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
