import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Lock, Sprout } from "lucide-react";
import { REMOTE_IMAGES } from "@/lib/remote-images";

/**
 * The one shell every auth screen sits in.
 *
 *   variant="site"  → /login, /signup, /forgot-password: photo brand panel
 *                     on the left (desktop), form card on the right.
 *   variant="panel" → /foisal/login: an operator screen. No photo, no
 *                     marketing; a dark, quiet frame with an encrypted-connection
 *                     badge and a way back to the storefront.
 *
 * The shell owns layout and copy only. Each form is its own file so the
 * customer door and the admin door can be changed independently.
 */

type Variant = "site" | "panel";

const SITE_POINTS = [
  "আজ তোলা সবজি, আজই ডেলিভারি",
  "bKash / নগদ / হাতে হাতে পেমেন্ট",
  "৬৪ জেলায় হোম ডেলিভারি",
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
        isPanel ? "bg-[#0b1a12] text-[#eef3ec]" : "bg-[#faf6ec] text-[#26301f]"
      }`}
    >
      {/* ambient light — cheap, CSS-only, respects reduced motion via the
          existing auth-orb keyframes in globals.css */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div
          className="auth-orb absolute -left-32 -top-40 h-[480px] w-[480px] rounded-full blur-[130px]"
          style={{
            background: isPanel ? "rgba(31,122,77,.35)" : "rgba(132,204,22,.20)",
            ["--dur" as string]: "28s",
          }}
        />
        <div
          className="auth-orb absolute -bottom-48 right-[-8%] h-[520px] w-[520px] rounded-full blur-[130px]"
          style={{
            background: isPanel ? "rgba(196,99,63,.18)" : "rgba(196,99,63,.15)",
            ["--dur" as string]: "34s",
            ["--d" as string]: "-9s",
          }}
        />
      </div>

      <div
        className={`relative grid min-h-dvh w-full ${isPanel ? "" : "lg:grid-cols-[1.02fr_0.98fr]"}`}
      >
        {/* ── brand panel: photo for customers, a bare wordmark for operators ── */}
        {!isPanel ? (
          <aside className="relative hidden overflow-hidden lg:sticky lg:top-0 lg:block lg:h-dvh">
            <Image
              src={REMOTE_IMAGES.auth}
              alt="বিশ্বাস এগ্রোর খামারে টাটকা শাকসবজি"
              fill
              priority
              sizes="(min-width: 1024px) 51vw, 100vw"
              className="auth-kenburns object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#04120a] via-[#04120a]/80 to-[#04120a]/35" />
            <div className="relative flex h-full flex-col justify-between p-10 xl:p-12">
              <Link href="/" className="inline-flex items-center gap-2.5 text-white">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
                  <Sprout className="h-5 w-5" />
                </span>
                <span className="text-[17px] font-bold tracking-tight">বিশ্বাস এগ্রো</span>
              </Link>

              <div>
                <p className="max-w-[22ch] text-[30px] font-bold leading-[1.35] tracking-tight text-white xl:text-[34px]">
                  বিশুদ্ধতার আস্থায়,
                  <br />
                  খামার থেকে আপনার ঘরে
                </p>
                <ul className="mt-6 space-y-2.5">
                  {SITE_POINTS.map((point) => (
                    <li key={point} className="flex items-center gap-2 text-[12.5px] text-white/70">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#a3e635]" aria-hidden />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>

              <p className="text-[11px] text-white/45">ঢাকা থেকে সারা বাংলাদেশে · ২৪–৪৮ ঘণ্টায় ডেলিভারি</p>
            </div>
          </aside>
        ) : null}

        {/* ── form column ── */}
        <section
          className={`relative flex min-w-0 items-start justify-center px-4 py-7 sm:items-center sm:px-8 sm:py-10 ${
            isPanel ? "" : "lg:min-h-dvh"
          }`}
        >
          <div className="w-full max-w-[440px]">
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
              <div className="mb-5 flex items-center lg:hidden">
                <Link href="/" className="inline-flex items-center gap-2 text-[#26301f]">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#1f7a4d] text-white">
                    <Sprout className="h-4 w-4" />
                  </span>
                  <span className="text-[15px] font-bold">বিশ্বাস এগ্রো</span>
                </Link>
              </div>
            )}

            <div
              className={`rounded-[26px] border p-6 shadow-[0_18px_50px_-30px_rgba(15,40,25,.45)] sm:p-7 ${
                isPanel ? "border-white/12 bg-[#10231a]/90 backdrop-blur" : "border-[#e7dfc8] bg-[#fffdf8]"
              }`}
            >
              <header className="mb-5">
                {eyebrow ? (
                  <p
                    className={`mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] ${
                      isPanel ? "text-[#8fd6ac]" : "text-[#1f7a4d]"
                    }`}
                  >
                    {eyebrow}
                  </p>
                ) : null}
                <h1
                  className={`text-[22px] font-bold leading-tight tracking-tight ${
                    isPanel ? "text-white" : "text-[#1d2a1f]"
                  }`}
                >
                  {title}
                </h1>
                <p
                  className={`mt-1.5 text-[12.5px] leading-relaxed ${
                    isPanel ? "text-white/60" : "text-[#6b7866]"
                  }`}
                >
                  {subtitle}
                </p>
              </header>

              {children}
            </div>

            {footer ? (
              <div
                className={`mt-4 text-center text-[11.5px] leading-relaxed ${
                  isPanel ? "text-white/45" : "text-[#8b9587]"
                }`}
              >
                {footer}
              </div>
            ) : null}

            {isPanel ? (
              <p className="mt-4 text-center text-[11px] text-white/35">
                সব লগইন ও ব্যর্থ চেষ্টা অডিট লগে থাকে
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
