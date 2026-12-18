"use client";

/**
 * Sign-in form — one file, two doors.
 *
 *   variant="site"  → /login   (customer door: Google allowed, links to
 *                              signup + password reset)
 *   variant="panel" → /foisal/login (admin door: password only, and the
 *                              session is refused unless the profile really
 *                              carries a panel role)
 *
 * Everything is client-side Supabase (`@supabase/ssr` browser client), so the
 * session cookies are written by the same helper the server guards read.
 * Failures are translated into Bengali with the reason kept visible — an
 * operator debugging "login ঠিক কিন্তু প্যানেল খুলছে না" needs the actual
 * state, not a shrug.
 */

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, AtSign, KeyRound } from "lucide-react";

import { Alert, FormDivider, GoogleButton, PasswordField, SubmitButton, TextField } from "@/components/auth/auth-ui";
import { createClient, setRememberSession, supabaseConfigured } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/session";

const PANEL_ROLES = ["admin", "manager", "staff"] as const;

/** Supabase speaks English; the customer reads Bengali. */
function explain(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "ইমেইল বা পাসওয়ার্ড ঠিক নয়। আবার চেষ্টা করুন।";
  if (m.includes("email not confirmed")) return "ইমেইল এখনো নিশ্চিত হয়নি — ইনবক্সে পাঠানো লিংকে ক্লিক করুন।";
  if (m.includes("too many requests") || m.includes("rate limit"))
    return "অনেকবার চেষ্টা হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।";
  if (m.includes("failed to fetch") || m.includes("network"))
    return "সার্ভারে পৌঁছানো যাচ্ছে না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।";
  if (m.includes("invalid email")) return "ইমেইল ঠিকানাটা সঠিক নয়।";
  return message;
}

export function LoginForm({
  admin = false,
  adminBase = "/",
}: {
  /* The panel base is pushed in by the admin page on purpose: this bundle is
     also served on the public /login, so it must not contain the admin URL. */
  admin?: boolean;
  adminBase?: string;
}) {
  const isPanel = admin;
  const router = useRouter();
  const params = useSearchParams();

  const nextParam = params.get("next");
  const callbackError = params.get("error");
  const callbackReason = params.get("reason");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  /* A guard bounced us back with ?error=callback_failed&reason=… — the email
     link or Google round-trip failed. Say so once, then let the user retry. */
  useEffect(() => {
    if (!callbackError) return;
    setError(
      callbackError === "callback_failed"
        ? `লিংকটা আর কাজ করছে না (${callbackReason || "অজানা কারণ"})। আবার লগইন করুন অথবা নতুন লিংক নিন।`
        : `লগইন সম্পন্ন হয়নি (${callbackReason || callbackError})। আবার চেষ্টা করুন।`
    );
  }, [callbackError, callbackReason]);

  const destination = safeNextPath(nextParam, isPanel ? adminBase : "/");

  async function goToPanelIfAllowed(userId: string): Promise<string | null> {
    const supabase = createClient();
    const { data, error: profileError } = await supabase
      .from("profiles")
      .select("role, is_active")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) return `অ্যাকাউন্টের রোল পড়া যায়নি: ${profileError.message}`;

    const row = data as { role?: string | null; is_active?: boolean | null } | null;
    if (!row) return "এই অ্যাকাউন্টের কোনো প্রোফাইল নেই — অ্যাডমিনকে profiles টেবিলে রোল যোগ করতে বলুন।";
    if (row.is_active === false) return "অ্যাকাউন্টটি বন্ধ করা আছে — অ্যাডমিনের সাথে যোগাযোগ করুন।";
    if (!row.role || !(PANEL_ROLES as readonly string[]).includes(row.role))
      return `এই অ্যাকাউন্টের রোল “${row.role ?? "নেই"}” — প্যানেলে ঢুকতে admin/manager/staff দরকার।`;

    return null;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setEmailError(null);

    const cleanEmail = email.trim();
    if (!cleanEmail.includes("@")) {
      setEmailError("সঠিক ইমেইল লিখুন।");
      return;
    }
    if (!password) {
      setError("পাসওয়ার্ড লিখুন।");
      return;
    }
    if (!supabaseConfigured) {
      setError("Supabase কনফিগার করা নেই — NEXT_PUBLIC_SUPABASE_URL ও publishable key সেট করুন।");
      return;
    }

    setPending(true);
    try {
      setRememberSession(remember);
      const supabase = createClient();
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (signInError || !data.user) {
        setError(explain(signInError?.message ?? "লগইন সম্পন্ন হয়নি।"));
        return;
      }

      if (isPanel) {
        const refusal = await goToPanelIfAllowed(data.user.id);
        if (refusal) {
          /* Not a panel user: do not leave a half-open session behind. */
          await supabase.auth.signOut().catch(() => undefined);
          setError(refusal);
          return;
        }
      }

      router.replace(destination);
      router.refresh();
    } catch (cause) {
      setError(explain(cause instanceof Error ? cause.message : "অপ্রত্যাশিত সমস্যা হয়েছে।"));
    } finally {
      setPending(false);
    }
  }

  async function onGoogle() {
    if (!supabaseConfigured) {
      setError("Supabase কনফিগার করা নেই।");
      return;
    }
    setError(null);
    setPending(true);
    try {
      setRememberSession(remember);
      const supabase = createClient();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`,
        },
      });
      if (oauthError) setError(explain(oauthError.message));
    } finally {
      setPending(false);
    }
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
        error={emailError}
        disabled={pending}
        required
      />

      <PasswordField
        label="পাসওয়ার্ড"
        name="password"
        autoComplete="current-password"
        placeholder="••••••••"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        icon={<KeyRound className="h-4 w-4" />}
        disabled={pending}
        required
        hint={
          !isPanel ? (
            <Link href="/forgot-password" className="font-semibold text-[#1f7a4d] hover:underline">
              পাসওয়ার্ড ভুলে গেছেন?
            </Link>
          ) : undefined
        }
      />

      <div className="flex items-center justify-between pt-0.5">
        <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-[#5d6b58]">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 rounded border-[#c9cfc2] text-[#1f7a4d] focus:ring-[#1f7a4d]"
          />
          আমাকে মনে রাখুন
        </label>
        {isPanel ? (
          <span className="text-[11px] text-[#8b9587]">শুধু অনুমোদিত অ্যাকাউন্ট</span>
        ) : (
          <span className="text-[11px] text-[#8b9587]">নিরাপদ সংযোগ</span>
        )}
      </div>

      <SubmitButton pending={pending}>{isPanel ? "প্যানেলে ঢুকুন" : "লগইন করুন"}</SubmitButton>

      {!isPanel ? (
        <>
          <FormDivider>অথবা</FormDivider>
          <GoogleButton onClick={onGoogle} disabled={pending} />
          <p className="pt-1 text-center text-[12.5px] text-[#6b7866]">
            অ্যাকাউন্ট নেই?{" "}
            <Link href="/signup" className="font-semibold text-[#1f7a4d] hover:underline">
              সাইন আপ করুন <ArrowRight className="inline h-3 w-3" />
            </Link>
          </p>
        </>
      ) : (
        <p className="pt-1 text-center text-[11.5px] leading-relaxed text-[#8b9587]">
          অ্যাডমিন অ্যাক্সেস দরকার? সাইটের মালিককে বলুন{" "}
          <code className="rounded bg-[#f3efe2] px-1 py-0.5 text-[10.5px]">MAKE_ADMINS.sql</code> চালাতে।
        </p>
      )}
    </form>
  );
}
