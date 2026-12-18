"use client";

/**
 * Sign-up form — /signup
 *
 * Creates the auth user with the display name in user_metadata (the DB trigger
 * copies it into public.profiles), then either drops the visitor straight into
 * the site (email confirmation off) or asks them to confirm the mail
 * (confirmation on). Which one happens is the project's setting, not ours, so
 * both paths are handled.
 */

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";
import { AtSign, CheckCircle2, Phone, User, UserPlus } from "lucide-react";

import { Alert, PasswordField, SubmitButton, TextField } from "@/components/auth/auth-ui";
import { createClient, setRememberSession, supabaseConfigured } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/session";

function explain(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("already registered") || m.includes("already exists"))
    return "এই ইমেইলে অ্যাকাউন্ট আছে — লগইন করুন অথবা পাসওয়ার্ড রিসেট করুন।";
  if (m.includes("password should be") || m.includes("weak password"))
    return "পাসওয়ার্ড দুর্বল — অন্তত ৮ অক্ষর, একটি সংখ্যা ও একটি বড় হাতের অক্ষর দিন।";
  if (m.includes("invalid email")) return "ইমেইল ঠিকানাটা সঠিক নয়।";
  if (m.includes("rate limit") || m.includes("too many")) return "একটু পরে আবার চেষ্টা করুন।";
  if (m.includes("signups not allowed")) return "এই মুহূর্তে নতুন সাইন আপ বন্ধ আছে।";
  return message;
}

export function SignUpForm() {
  const params = useSearchParams();
  const destination = safeNextPath(params.get("next"), "/");

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [accepted, setAccepted] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ email?: string; password?: string; confirm?: string }>({});
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const next: typeof fieldError = {};
    if (!fullName.trim() || fullName.trim().length < 2) setError("আপনার নাম লিখুন।");
    if (!email.includes("@")) next.email = "সঠিক ইমেইল লিখুন।";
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
      setRememberSession(true);
      const supabase = createClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: fullName.trim(), phone: phone.trim() || null },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`,
        },
      });

      if (signUpError) {
        setError(explain(signUpError.message));
        return;
      }

      /* Supabase returns a user with no session when e-mail confirmation is on;
         it also returns the *existing* user (identities: []) to avoid leaking
         which addresses are registered — treat that as "check your mail". */
      if (data.session) {
        /* Full load so the new session cookies are on the request. */
        window.location.assign(destination);
        return;
      }

      setSent(true);
    } catch (cause) {
      setError(explain(cause instanceof Error ? cause.message : "অপ্রত্যাশিত সমস্যা হয়েছে।"));
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#1f7a4d]/10 text-[#1f7a4d]">
          <CheckCircle2 className="h-7 w-7" />
        </span>
        <div>
          <h2 className="text-[16px] font-bold text-[#1d2a1f]">ইমেইল দেখুন</h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#6b7866]">
            <span className="font-semibold text-[#26301f]">{email}</span>-এ একটি নিশ্চিতকরণ লিংক পাঠানো হয়েছে।
            লিংকে ক্লিক করলেই অ্যাকাউন্ট চালু হবে।
          </p>
        </div>
        <p className="text-[11.5px] text-[#8b9587]">মেইল না পেলে স্প্যাম ফোল্ডার দেখুন, অথবা ২ মিনিট পর আবার চেষ্টা করুন।</p>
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

      <TextField
        label="মোবাইল (ঐচ্ছিক)"
        name="phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        placeholder="01XXXXXXXXX"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        icon={<Phone className="h-4 w-4" />}
        disabled={pending}
        hint="ডেলিভারির সময় কল দেওয়ার জন্য — পরে প্যানেল থেকেও দেওয়া যাবে।"
      />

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
          className="mt-0.5 h-4 w-4 rounded border-[#c9cfc2] text-[#1f7a4d] focus:ring-[#1f7a4d]"
        />
        <span>
          আমি <Link href="/policies/terms" className="font-semibold text-[#1f7a4d] hover:underline">শর্তাবলী</Link> ও{" "}
          <Link href="/policies/privacy" className="font-semibold text-[#1f7a4d] hover:underline">গোপনীয়তা নীতি</Link>-তে সম্মত।
        </span>
      </label>

      <SubmitButton pending={pending} pendingLabel="অ্যাকাউন্ট বানানো হচ্ছে…">
        <UserPlus className="h-4 w-4" /> সাইন আপ করুন
      </SubmitButton>

      <p className="pt-1 text-center text-[12.5px] text-[#6b7866]">
        আগেই অ্যাকাউন্ট আছে?{" "}
        <Link href="/login" className="font-semibold text-[#1f7a4d] hover:underline">
          লগইন করুন
        </Link>
      </p>
    </form>
  );
}
