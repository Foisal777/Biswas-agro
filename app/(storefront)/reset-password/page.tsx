import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound, ShieldCheck } from "lucide-react";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { getServerUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "নতুন পাসওয়ার্ড",
  robots: { index: false, follow: false },
};

/** /reset-password — same brand shell as /login, one job: set a new password. */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  /* Server reads the recovery session cookie — the form shows exactly
     which account's password will change, or the expired-link state. */
  const [user, params] = await Promise.all([getServerUser(), searchParams]);
  return (
    <div className="relative flex min-h-[calc(100dvh-64px)] items-start justify-center overflow-x-clip sm:items-center bg-[#faf7f2] px-4 py-10 text-[#1c1917] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div
          className="auth-orb absolute -left-20 -top-24 h-[380px] w-[380px] rounded-full bg-leaf-700/25 blur-[110px]"
          style={{ ["--dur" as string]: "28s" }}
        />
        <div
          className="auth-orb absolute -bottom-32 right-0 h-[400px] w-[400px] rounded-full bg-orange-500/10 blur-[120px]"
          style={{ ["--dur" as string]: "34s", ["--d" as string]: "-9s" }}
        />
      </div>

      <div className="relative w-full max-w-md">
        <Link href="/" className="auth-rise mb-4 flex items-center justify-center gap-2.5" style={{ ["--d" as string]: "30ms" }}>
          <span className="auth-pulse grid h-10 w-10 place-items-center rounded-2xl bg-[#1c1917] text-[#fef3c7]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <span className="text-[16px] font-bold tracking-tight text-[#1c1917]">বিশ্বাস এগ্রো</span>
        </Link>

        <div
          className="auth-rise rounded-[28px] border border-[#e2d8c9] bg-white/95 p-6 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.18)] sm:p-8"
          style={{ ["--d" as string]: "90ms" }}
        >
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#fceee6] text-[#1c1917]">
            <KeyRound className="h-5 w-5" />
          </span>
          <h1 className="mt-3 text-[20px] font-bold text-[#1c1917]">নতুন পাসওয়ার্ড দিন</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-[#57534e]">
            কমপক্ষে ৮ অক্ষরের একটি পাসওয়ার্ড দিন। এই পাসওয়ার্ড দিয়েই পরেরবার লগইন করবেন।
          </p>
          <div className="mt-5">
            <ResetPasswordForm email={user?.email ?? null} error={params.error} />
          </div>
        </div>

        <p className="auth-rise mt-4 text-center text-[11.5px] text-[#6b645c]" style={{ ["--d" as string]: "200ms" }}>
          লিঙ্কটির মেয়াদ শেষ?{" "}
          <Link href="/login" className="font-semibold text-[#c2410c] hover:underline">
            আবার রিসেট লিঙ্ক নিন
          </Link>
        </p>
      </div>
    </div>
  );
}
