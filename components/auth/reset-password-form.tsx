"use client";

import Link from "next/link";
import { useState } from "react";
import { Eye, EyeOff, Lock, ShieldAlert } from "lucide-react";

/* ==========================================================================
   ResetPasswordForm — /reset-password
   --------------------------------------------------------------------------
   Native HTML form POST to /api/auth/reset-password: the SERVER reads the
   recovery session cookie and calls updateUser(). The old browser-client
   updateUser() could change a different signed-in account's password (or
   none) while still showing "successful". The account email is rendered
   by the server so the visitor sees exactly whose password is changing.
   ========================================================================== */

const ERRORS: Record<string, string> = {
  session_missing:
    "রিসেট সেশন পাওয়া যায়নি — লিংকটির মেয়াদ শেষ বা অন্য ব্রাউজারে খোলা হয়েছে। নতুন রিসেট লিংক নিন।",
  too_short: "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।",
  mismatch: "দুটি পাসওয়ার্ড এক নয় — আবার লিখুন।",
  rate_limited: "অনেকবার চেষ্টা হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।",
  not_configured: "লগইন সেবাটি এখন কনফিগার করা হয়নি। একটু পরে আবার চেষ্টা করুন।",
  update_failed: "পাসওয়ার্ড বদলানো যায়নি। নতুন রিসেট লিংক নিয়ে আবার চেষ্টা করুন।",
};

export function ResetPasswordForm({
  email,
  error,
}: {
  email: string | null;
  error?: string;
}) {
  const [show, setShow] = useState(false);
  const errorText = error ? (ERRORS[error] ?? ERRORS.update_failed) : null;

  if (!email) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-center">
        <ShieldAlert className="mx-auto h-6 w-6 text-[#a35c07]" />
        <p className="mt-2 text-[14px] font-bold text-neu-ink">লিঙ্কটি আর কাজ করছে না</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-neu-muted">
          পাসওয়ার্ড রিসেট লিঙ্ক একবারই ব্যবহার করা যায় এবং সময়সীমা থাকে। নতুন লিংক নিতে নিচের বাটনে ক্লিক করুন।
        </p>
        <Link href="/forgot-password" className="btn-primary mt-4 inline-flex min-h-[44px] items-center">
          নতুন রিসেট লিংক নিন
        </Link>
      </div>
    );
  }

  return (
    <form action="/api/auth/reset-password" method="post" className="space-y-3.5">
      <p className="rounded-xl border border-neu-accent/25 bg-neu-accent-soft/70 px-3 py-2 text-[12.5px] text-neu-ink">
        <span className="font-bold">{email}</span> — এই অ্যাকাউন্টের পাসওয়ার্ড বদলানো হচ্ছে।
      </p>

      <label className="block">
        <span className="label">নতুন পাসওয়ার্ড</span>
        <div className="relative mt-1.5">
          <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neu-faint" />
          <input
            name="password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={8}
            className="input !min-h-[52px] !rounded-2xl !border-[#e2d8c9] !bg-white !pl-10 !pr-12 !text-[16px] !text-[#1c1917]"
            placeholder="কমপক্ষে ৮ অক্ষর"
            aria-label="নতুন পাসওয়ার্ড"
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
            className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl text-[#6b645c] transition hover:bg-[#fceee6] hover:text-[#9a3412]"
          >
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>

      <label className="block">
        <span className="label">আবার একই পাসওয়ার্ড</span>
        <div className="relative mt-1.5">
          <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neu-faint" />
          <input
            name="confirm"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={8}
            className="input !min-h-[52px] !rounded-2xl !border-[#e2d8c9] !bg-white !pl-10 !text-[16px] !text-[#1c1917]"
            placeholder="••••••••"
            aria-label="পাসওয়ার্ড নিশ্চিত করুন"
          />
        </div>
      </label>

      {errorText ? (
        <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12.5px] text-[#c0392b]">
          {errorText}
        </p>
      ) : null}

      <button type="submit" className="btn-primary min-h-[48px] w-full !text-[15px]">
        <Lock className="h-4 w-4" />
        নতুন পাসওয়ার্ড সংরক্ষণ করুন
      </button>
    </form>
  );
}
