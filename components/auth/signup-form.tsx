"use client";

/**
 * Sign-up — /signup
 *
 * Two doors, one card:
 *
 *   মোবাইল (default) — name + mobile + password. The account is created by
 *     POST /api/auth/phone-signup, which is the only place holding the secret
 *     key; it makes the user already confirmed with a synthetic
 *     `017XXXXXXXX@phone.bishwasagro.local` address, writes the number onto
 *     profiles, and returns nothing but "created". This form then signs in with
 *     the same password, so the session cookies are written by @supabase/ssr
 *     exactly like an e-mail login. No OTP, as asked.
 *
 *   ইমেইল — the classic Supabase signUp. If the project still requires e-mail
 *     confirmation the visitor lands on the "check your inbox" screen; if not,
 *     they go straight into the site.
 *
 * Google / Facebook sit underneath both, and the same rules apply: the session
 * comes back through /auth/callback as a cookie.
 */

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";
import { AtSign, CheckCircle2, Phone, User, UserPlus } from "lucide-react";

import {
  Alert,
  FacebookButton,
  FormDivider,
  GoogleButton,
  PasswordField,
  SubmitButton,
  TextField,
} from "@/components/auth/auth-ui";
import { createClient, setRememberSession, supabaseConfigured } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/session";
import { claimParkedReferral } from "@/lib/claim-parked-referral";
import { isBdMobile, phoneDigits } from "@/lib/phone-account";

type Mode = "mobile" | "email";

function explain(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("already registered") || m.includes("already exists"))
    return "এই অ্যাকাউন্ট আছে — লগইন করুন অথবা পাসওয়ার্ড রিসেট করুন।";
  if (m.includes("password should be") || m.includes("weak password"))
    return "পাসওয়ার্ড দুর্বল — অন্তত ৮ অক্ষর দিন, একটি সংখ্যা ও বড় হাতের অক্ষরসহ।";
  if (m.includes("invalid email")) return "ইমেইল ঠিকানাটা সঠিক নয়।";
  if (m.includes("rate limit") || m.includes("too many")) return "একটু পরে আবার চেষ্টা করুন।";
  if (m.includes("signups not allowed")) return "এই মুহূর্তে নতুন সাইন আপ বন্ধ আছে।";
  return message;
}

export function SignUpForm() {
  const params = useSearchParams();
  const destination = safeNextPath(params.get("next"), "/");

  const [mode, setMode] = useState<Mode>("mobile");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [accepted, setAccepted] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ email?: string; phone?: string; password?: string; confirm?: string }>({});
  const [sent, setSent] = useState(false);

  async function afterAccount() {
    /* A referral code parked in a cookie (clicked a share/product link
       earlier) is claimed now, while the session is fresh. The mobile path
       already claimed it server-side in /api/auth/phone-signup — this is
       the idempotent second pass that also covers e-mail signups. */
    await claimParkedReferral();
    /* Full page load: the cookie must be on the request that reaches the
       server layout (see login-form.tsx for the full reasoning). */
    window.location.assign(destination);
  }

  async function signUpWithMobile() {
    const response = await fetch("/api/auth/phone-signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: fullName.trim(), phone: phoneDigits(phone), password }),
    });
    const json = (await response.json().catch(() => null)) as
      | { ok: boolean; message?: string; data?: { email: string } }
      | null;

    if (!response.ok || !json?.ok || !json.data?.email) {
      setError(json?.message ?? "অ্যাকাউন্ট তৈরি করা যায়নি — আবার চেষ্টা করুন।");
      return;
    }

    setRememberSession(true);
    const { error: signInError } = await createClient().auth.signInWithPassword({
      email: json.data.email,
      password,
    });
    if (signInError) {
      setError(
        `অ্যাকাউন্ট তৈরি হয়েছে, কিন্তু লগইন হয়নি (${signInError.message})। মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে লগইন করুন।`
      );
      return;
    }
    await afterAccount();
  }

  async function signUpWithEmail() {
    setRememberSession(true);
    const { data, error: signUpError } = await createClient().auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: fullName.trim(), phone: phone.trim() || null, signup_channel: "email" },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`,
      },
    });

    if (signUpError) {
      setError(explain(signUpError.message));
      return;
    }
    if (data.session) {
      await afterAccount();
      return;
    }
    setSent(true);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const next: typeof fieldError = {};
    if (!fullName.trim() || fullName.trim().length < 2) setError("আপনার নাম লিখুন।");
    if (mode === "mobile") {
      if (!isBdMobile(phone)) next.phone = "সঠিক মোবাইল নম্বর দিন (যেমন: 01712345678)।";
    } else if (!email.includes("@")) {
      next.email = "সঠিক ইমেইল লিখুন।";
    }
    if (password.length < 8) next.password = "অন্তত ৮ অক্ষরের পাসওয়ার্ড দিন।";
    if (password !== confirm) next.confirm = "দুইবার লেখা পাসওয়ার্ড মিলছে না।";
    setFieldError(next);
    if (Object.keys(next).length) return;
    if (!accepted) {
      setError("শর্তাবলী ও গোপনীয়তা নীতিতে সম্মতি দিন।");
      return;
    }
    if (!supabaseConfigured) {
      setError("Supabase কনফিগার করা নেই — NEXT_PUBLIC_SUPABASE_URL সেট করুন।");
      return;
    }

    setPending(true);
    try {
      if (mode === "mobile") await signUpWithMobile();
      else await signUpWithEmail();
    } catch (cause) {
      setError(explain(cause instanceof Error ? cause.message : "অপ্রত্যাশিত সমস্যা হয়েছে।"));
    } finally {
      setPending(false);
    }
  }

  async function onOAuth(provider: "google" | "facebook") {
    if (!supabaseConfigured) {
      setError("Supabase কনফিগার করা নেই।");
      return;
    }
    setError(null);
    setPending(true);
    try {
      setRememberSession(true);
      const { error: oauthError } = await createClient().auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`,
        },
      });
      if (oauthError) {
        setError(
          oauthError.message.toLowerCase().includes("provider is not enabled")
            ? `${provider === "facebook" ? "ফেসবুক" : "গুগল"} লগইন এখনো চালু করা হয়নি — Supabase → Authentication → Providers থেকে চালু করুন।`
            : explain(oauthError.message)
        );
      }
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#fceee6] text-[#c2410c]">
          <CheckCircle2 className="h-7 w-7" />
        </span>
        <div>
          <h2 className="text-[16px] font-bold text-[#1d2a1f]">ইমেইল দেখুন</h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#6b7866]">
            <span className="font-semibold text-[#1c1917]">{email}</span>-এ একটি নিশ্চিতকরণ লিংক পাঠানো হয়েছে।
            লিংকে ক্লিক করলেই অ্যাকাউন্ট চালু হবে।
          </p>
        </div>
        <p className="text-[11.5px] leading-relaxed text-[#8b9587]">
          মেইল না পেলে স্প্যাম ফোল্ডার দেখুন। Gmail অ্যাপ থেকে লিংক খোলার পর সরাসরি লগইন না হলে নিচের বাটন থেকে
          ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।
        </p>
        <Link
          href="/login"
          className="inline-flex w-full items-center justify-center rounded-xl border border-[#dfd8c2] bg-white px-4 py-2.5 text-[13.5px] font-semibold text-[#33402f] transition hover:bg-[#fbf8ee]"
        >
          লগইনে ফিরে যান
        </Link>
      </div>
    );
  }

  return (
    <div>
      {/* mode switch — mobile is first because that is how most customers join */}
      <div
        role="tablist"
        aria-label="সাইন আপের ধরন"
        className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-[#f2eee0] p-1"
      >
        {(
          [
            { key: "mobile", label: "মোবাইল নম্বর" },
            { key: "email", label: "ইমেইল" },
          ] as { key: Mode; label: string }[]
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={mode === tab.key}
            onClick={() => {
              setMode(tab.key);
              setError(null);
              setFieldError({});
            }}
            className={`rounded-xl px-3 py-2 text-[12.5px] font-semibold transition ${
              mode === tab.key
                ? "bg-white text-[#17251b] shadow-[0_1px_2px_rgba(15,40,25,.12)]"
                : "text-[#6d7a68] hover:text-[#17251b]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <form onSubmit={onSubmit} className="space-y-3.5" noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}

        <TextField
          label="পুরো নাম"
          name="fullName"
          autoComplete="name"
          placeholder="আপনার নাম"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          icon={<User className="h-4 w-4" />}
          disabled={pending}
          required
        />

        {mode === "mobile" ? (
          <TextField
            label="মোবাইল নম্বর"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="01712345678"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            icon={<Phone className="h-4 w-4" />}
            error={fieldError.phone}
            disabled={pending}
            hint="এই নম্বরেই অর্ডারের খবর যাবে — OTP লাগবে না, শুধু পাসওয়ার্ড।"
            required
          />
        ) : (
          <TextField
            label="ইমেইল"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            icon={<AtSign className="h-4 w-4" />}
            error={fieldError.email}
            disabled={pending}
            required
          />
        )}

        <PasswordField
          label="পাসওয়ার্ড"
          name="password"
          autoComplete="new-password"
          placeholder="অন্তত ৮ অক্ষর"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldError.password}
          disabled={pending}
          required
        />

        <PasswordField
          label="পাসওয়ার্ড আবার"
          name="confirm"
          autoComplete="new-password"
          placeholder="একই পাসওয়ার্ড"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={fieldError.confirm}
          disabled={pending}
          required
        />

        <label className="flex cursor-pointer items-start gap-2 text-[12px] leading-relaxed text-[#5d6b58]">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-[#d6cfc4] text-[#c2410c] focus:ring-[#c2410c]"
          />
          <span>
            আমি{" "}
            <Link href="/policies/terms" className="font-semibold text-[#c2410c] hover:underline">
              শর্তাবলী
            </Link>{" "}
            ও{" "}
            <Link href="/policies/privacy" className="font-semibold text-[#c2410c] hover:underline">
              গোপনীয়তা নীতি
            </Link>
            -তে সম্মত।
          </span>
        </label>

        <SubmitButton pending={pending} pendingLabel="অ্যাকাউন্ট বানানো হচ্ছে…">
          <UserPlus className="h-4 w-4" /> অ্যাকাউন্ট খুলুন
        </SubmitButton>

        <FormDivider>অথবা</FormDivider>
        <div className="grid grid-cols-2 gap-2.5">
          <GoogleButton onClick={() => onOAuth("google")} disabled={pending} />
          <FacebookButton onClick={() => onOAuth("facebook")} disabled={pending} />
        </div>

        <p className="pt-1 text-center text-[12.5px] text-[#6b7866]">
          আগেই অ্যাকাউন্ট আছে?{" "}
          <Link href="/login" className="font-semibold text-[#c2410c] hover:underline">
            লগইন করুন
          </Link>
        </p>
      </form>
    </div>
  );
}
