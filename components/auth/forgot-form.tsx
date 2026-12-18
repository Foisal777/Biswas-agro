"use client";

/**
 * "পাসওয়ার্ড ভুলে গেছি" — /forgot-password
 *
 * Sends a Supabase recovery link that returns through /auth/callback with
 * ?next=/reset-password, where the visitor sets a new password.
 *
 * The success screen is deliberately identical for known and unknown
 * addresses: the form must not reveal which e-mails have accounts.
 */

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import { AtSign, MailCheck, Send } from "lucide-react";

import { Alert, SubmitButton, TextField } from "@/components/auth/auth-ui";
import { createClient, supabaseConfigured } from "@/lib/supabase/client";

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const clean = email.trim();
    if (!clean.includes("@")) {
      setError("সঠিক ইমেইল লিখুন।");
      return;
    }
    if (!supabaseConfigured) {
      setError("Supabase কনফিগার করা নেই।");
      return;
    }

    setPending(true);
    try {
      const supabase = createClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(clean, {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
      });
      /* Rate-limit is the one error worth surfacing; "user not found" never
         reaches the client because we answer the same either way. */
      if (resetError && /rate|too many|fetch|network/i.test(resetError.message)) {
        setError(resetError.message);
        return;
      }
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "অপ্রত্যাশিত সমস্যা হয়েছে।");
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#1f7a4d]/10 text-[#1f7a4d]">
          <MailCheck className="h-7 w-7" />
        </span>
        <div>
          <h2 className="text-[16px] font-bold text-[#1d2a1f]">লিংক পাঠানো হয়েছে</h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#6b7866]">
            যদি <span className="font-semibold text-[#26301f]">{email}</span> দিয়ে অ্যাকাউন্ট থাকে, তবে একটি
            রিসেট লিংক পাঠানো হয়েছে। লিংকটি ১ ঘণ্টা পর্যন্ত কাজ করে।
          </p>
        </div>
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
        label="ইমেইল"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="you@example.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        icon={<AtSign className="h-4 w-4" />}
        disabled={pending}
        hint="অ্যাকাউন্টে যে ইমেইল দিয়ে সাইন আপ করেছিলেন সেটাই দিন।"
        required
      />

      <SubmitButton pending={pending} pendingLabel="পাঠানো হচ্ছে…">
        <Send className="h-4 w-4" /> রিসেট লিংক পাঠান
      </SubmitButton>

      <p className="pt-1 text-center text-[12.5px] text-[#6b7866]">
        মনে পড়েছে?{" "}
        <Link href="/login" className="font-semibold text-[#1f7a4d] hover:underline">
          লগইন করুন
        </Link>
      </p>
    </form>
  );
}
