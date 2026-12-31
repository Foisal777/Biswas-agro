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
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, AtSign, KeyRound } from "lucide-react";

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
import { claimParkedReferral } from "@/lib/claim-parked-referral";
import { safeNextPath } from "@/lib/session";
import { identifierToEmail, isBdMobile } from "@/lib/phone-account";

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
  const params = useSearchParams();

  const nextParam = params.get("next");
  const callbackError = params.get("error");
  const callbackReason = params.get("reason");
  const callbackFlow = params.get("flow");

  const [email, setEmail] = useState(() => params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  /* A guard bounced us back with ?error=… — the email link or Google
     round-trip failed. Translate SDK codes into plain Bengali, never dump raw
     English PKCE internals, and strip the error query params so refreshing or
     reopening the mobile tab does not keep repeating an old error. */
  const bounced = callbackError === "session_expired" || callbackError === "session_check_failed";
  const [canRetryPanel, setCanRetryPanel] = useState(false);

  useEffect(() => {
    if (!callbackError) return;

    if (!bounced) {
      const reasonLower = (callbackReason ?? "").toLowerCase();
      const isPkce =
        callbackError === "pkce_missing" ||
        reasonLower.includes("code verifier") ||
        reasonLower.includes("pkce");
      const isExpired =
        callbackError === "link_expired" ||
        reasonLower.includes("otp_expired") ||
        reasonLower.includes("expired") ||
        reasonLower.includes("already");

      if (isPkce) {
        setError(
          callbackFlow === "recovery"
            ? "রিসেট লিংকটি অন্য ব্রাউজার বা অ্যাপ থেকে খোলা হয়েছে। যে ব্রাউজার থেকে রিসেট চেয়েছিলেন সেখানে খুলুন, অথবা নতুন রিসেট লিংক নিন।"
            : "অন্য ব্রাউজার বা অ্যাপ থেকে লিংক খোলায় সরাসরি লগইন করা যায়নি। ইমেইল নিশ্চিত হয়ে থাকলে নিচে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন, অথবা আবার গুগল দিয়ে চেষ্টা করুন।"
        );
      } else if (isExpired) {
        setError("লিংকটির মেয়াদ শেষ অথবা আগেই ব্যবহার করা হয়েছে। আবার লগইন করুন অথবা নতুন লিংক নিন।");
      } else if (callbackError === "invalid_credentials") {
        setError(
          "ইমেইল বা পাসওয়ার্ড মিলছে না। খেয়াল করুন: গুগলের পাসওয়ার্ড আর এই সাইটের পাসওয়ার্ড আলাদা হতে পারে — গুগল দিয়ে ঢুকলে নিচের গুগল বাটন ব্যবহার করুন। ইমেইলের বানান ঠিক আছে কিনা দেখুন, অথবা “পাসওয়ার্ড ভুলে গেছেন?” থেকে নতুন পাসওয়ার্ড সেট করুন।"
        );
      } else if (callbackError === "email_not_confirmed") {
        setError(
          "ইমেইল এখনো নিশ্চিত হয়নি। ইনবক্স (বা স্প্যাম ফোল্ডার) এর নিশ্চিতকরণ লিংকে ক্লিক করুন, তারপর আবার লগইন করুন।"
        );
      } else if (callbackError === "rate_limited") {
        setError("অনেকবার চেষ্টা হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।");
      } else if (callbackError === "cross_site") {
        /* api/auth/login and /auth/callback refuse sign-ins posted from another
           site (login CSRF). A real visitor only sees this after following a
           foreign form, so ask them to sign in here directly. */
        setError("নিরাপত্তার কারণে অন্য সাইট থেকে পাঠানো লগইন গ্রহণ করা হয়নি। এখানে আবার লগইন করুন।");
      } else if (callbackError === "access_denied") {
        setError("লগইন বাতিল করা হয়েছে। চাইলে আবার চেষ্টা করুন।");
      } else if (callbackError === "no_code") {
        setError("লগইন লিংকটি অসম্পূর্ণ। আবার লগইন করুন অথবা নতুন লিংক নিন।");
      } else if (callbackError === "not_configured") {
        setError("লগইন সেবাটি এখন কনফিগার করা হয়নি। একটু পরে আবার চেষ্টা করুন।");
      } else {
        setError(
          callbackError === "callback_failed"
            ? "লিংকটি আর কাজ করছে না। নিচে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন অথবা নতুন লিংক নিন।"
            : `লগইন সম্পন্ন হয়নি (${callbackReason || callbackError})। আবার চেষ্টা করুন।`
        );
      }

      /* Drop stale error params from the address bar (keep `next`). */
      try {
        const clean = new URL(window.location.href);
        clean.searchParams.delete("error");
        clean.searchParams.delete("reason");
        clean.searchParams.delete("flow");
        window.history.replaceState(null, "", `${clean.pathname}${clean.search}${clean.hash}`);
      } catch {
        /* ignore history errors in restricted WebViews */
      }
      return;
    }

    /* The panel guard could not verify the session cookie it received. That is
       almost always the cookie not having been committed to the request, not a
       wrong password — so look at the browser's own session first. If one
       exists, the fix is one click (a full page load), not retyping the
       password. */
    let cancelled = false;
    void (async () => {
      /* Ask the server itself what it saw (api/auth/admin-check answers for the
         caller's own session only): cookie received? session rejected? role
         read? Then say the one thing that is actually wrong instead of a
         generic "আবার চেষ্টা করুন". */
      let verdict: string | null = null;
      let serverRole: string | null = null;
      try {
        const res = await fetch("/api/auth/admin-check", { cache: "no-store" });
        const json = (await res.json()) as {
          data?: { verdict?: string; effectiveRole?: string | null; authError?: string | null };
        };
        verdict = json.data?.verdict ?? null;
        serverRole = json.data?.effectiveRole ?? null;
      } catch {
        /* offline — fall through to the generic message */
      }
      if (cancelled) return;

      const hasClientSession = await createClient()
        .auth.getSession()
        .then(({ data }) => Boolean(data.session))
        .catch(() => false);
      if (cancelled) return;

      if (verdict === "ok") {
        setCanRetryPanel(true);
        setError("অ্যাকাউন্ট ঠিক আছে — শুধু সেশনের কুকি সার্ভারে পৌঁছায়নি। নিচের বাটনে চাপুন।");
        return;
      }
      if (verdict === "profile_missing") {
        setError("লগইন হয়েছে, কিন্তু এই অ্যাকাউন্টের কোনো profile নেই — অ্যাডমিনকে MAKE_ADMINS.sql চালাতে বলুন।");
        return;
      }
      if (verdict === "not_admin") {
        setError(
          `এই অ্যাকাউন্টের রোল “${serverRole ?? "অজানা"}” — প্যানেলে ঢুকতে admin/manager/staff দরকার।`
        );
        return;
      }
      if (verdict === "inactive") {
        setError("অ্যাকাউন্টটি বন্ধ করা আছে — অ্যাডমিনের সাথে যোগাযোগ করুন।");
        return;
      }
      if (hasClientSession) {
        setCanRetryPanel(true);
        setError("সেশন তৈরি হয়েছে, কিন্তু সার্ভার সেটা যাচাই করতে পারেনি। নিচের বাটনে চাপুন।");
        return;
      }
      setError("সেশনের মেয়াদ শেষ — আবার ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।");
    })();
    return () => {
      cancelled = true;
    };
  }, [callbackError, callbackReason, callbackFlow, bounced]);

  const destination = safeNextPath(nextParam, isPanel ? adminBase : "/");

  /**
   * The panel guard is a server check. Right after signInWithPassword the
   * cookie is in document.cookie, but a request can still race it (and a soft
   * navigation can be answered from the Router Cache with no cookie at all).
   * Ask the server itself — api/auth/admin-check reports the caller's own
   * session — until it agrees, then navigate for real.
   */
  async function serverSeesSession(): Promise<{ verdict: string | null; role: string | null }> {
    for (const wait of [0, 250, 500, 900]) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      try {
        const res = await fetch("/api/auth/admin-check", { cache: "no-store" });
        const json = (await res.json()) as {
          data?: { verdict?: string; effectiveRole?: string | null };
        };
        const verdict = json.data?.verdict ?? null;
        if (verdict === "ok") return { verdict, role: json.data?.effectiveRole ?? null };
        if (verdict === "profile_missing" || verdict === "not_admin" || verdict === "inactive")
          return { verdict, role: json.data?.effectiveRole ?? null };
      } catch {
        /* network hiccup — try the next attempt */
      }
    }
    return { verdict: null, role: null };
  }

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
    /* Site email login = native HTML form POST to /api/auth/login.
       No fetch, no client SDK, no bundle dependency: the server signs
       in and answers Set-Cookie + 303, so the session cookie lands even
       if hydration/cache/SW misbehave. Panel + mobile keep the JS path
       (panel role check / linked-mobile lookup). */
    if (!isPanel && email.trim().includes("@") && password) {
      setRememberSession(remember);
      setPending(true);
      return; // let the browser submit the form natively
    }
    event.preventDefault();
    setError(null);
    setEmailError(null);

    const typed = email.trim();
    /* The same field takes an e-mail or a mobile number: a number account is
       stored as 017XXXXXXXX@phone.bishwasagro.local (lib/phone-account.ts). */
    if (!typed.includes("@") && !isBdMobile(typed)) {
      setEmailError("সঠিক ইমেইল বা মোবাইল নম্বর লিখুন।");
      return;
    }
    const isMobileLogin = !typed.includes("@") && isBdMobile(typed);
    const cleanEmail = identifierToEmail(typed);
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
      let signedInUserId: string | null = null;

      if (isMobileLogin) {
        /* Works for both mobile-signup accounts and email/Google accounts that
           linked a mobile number from /account/profile. */
        const res = await fetch("/api/auth/phone-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: typed, password }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
          data?: { userId?: string };
        } | null;
        if (!res.ok || !json?.ok || !json.data?.userId) {
          setError(json?.message ?? "মোবাইল নম্বর বা পাসওয়ার্ড মিলছে না।");
          return;
        }
        signedInUserId = json.data.userId;
      } else {
        /* Server-side sign-in: the session cookies arrive as Set-Cookie
           response headers. Client signInWithPassword relied on the browser
           client writing document.cookie, which provably never landed in
           the owner's Chrome (session-check saw zero auth cookies), so
           every refresh was a logout. Same pattern as phone-login. */
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
          data?: { userId?: string };
        } | null;
        if (!res.ok || !json?.ok || !json.data?.userId) {
          setError(explain(json?.message ?? "লগইন সম্পন্ন হয়নি।"));
          return;
        }
        signedInUserId = json.data.userId;
      }

      if (isPanel) {
        const refusal = await goToPanelIfAllowed(signedInUserId);
        if (refusal) {
          /* Not a panel user: do not leave a half-open session behind. */
          await supabase.auth.signOut().catch(() => undefined);
          setError(refusal);
          return;
        }

        /* Wait for the server to actually see the new session before leaving
           the page — otherwise the guard answers first and bounces us back. */
        const seen = await serverSeesSession();
        if (seen.verdict === "profile_missing" || seen.verdict === "not_admin" || seen.verdict === "inactive") {
          setError(`সার্ভার বলছে: ${
            seen.verdict === "profile_missing"
              ? "এই অ্যাকাউন্টের profile নেই — MAKE_ADMINS.sql চালাতে হবে"
              : seen.verdict === "inactive"
                ? "অ্যাকাউন্ট বন্ধ আছে"
                : `রোল “${seen.role ?? "অজানা"}”, প্যানেলের জন্য admin/manager/staff দরকার`
          }।`);
          setPending(false);
          return;
        }
        if (!seen.verdict) {
          /* Server still cannot see it after ~1.6s: keep the session (it is
             valid), explain, and let the retry button do a hard load. */
          setCanRetryPanel(true);
          setError("লগইন হয়েছে, কিন্তু সার্ভার এখনো সেশন দেখতে পাচ্ছে না — নিচের বাটনে চাপুন।");
          setPending(false);
          return;
        }
      }

      /* Verify the session cookie actually landed in this browser. Proven
         2026-12-31: server login returned Set-Cookie (3,044 bytes, curl
         jar + session-check identityPresent:true), yet the owner's Chrome
         still showed zero auth cookies after sign-in. If the cookie is
         missing here, fall back to the browser client's own sign-in, which
         writes document.cookie directly (chunked by @supabase/ssr), and
         only navigate once a session cookie is really present. */
      const hasAuthCookie = () =>
        document.cookie.split(";").some((part) => /^\s*sb-.+-auth-token(\.\d+)?=/.test(part));
      if (!hasAuthCookie() && !isMobileLogin) {
        await supabase.auth
          .signInWithPassword({ email: cleanEmail, password })
          .catch(() => undefined);
      }
      if (!hasAuthCookie()) {
        setError(
          "লগইন হয়েছে, কিন্তু এই ব্রাউজার সেশনের কুকি রাখছে না — Chrome-এ এই সাইটের cookie allow করে আবার চেষ্টা করুন।"
        );
        setPending(false);
        return;
      }

      /* Referral link clicked earlier? Claim the parked code now that a
         session exists, so the referrer's count rises without the visitor
         having to visit /account/wallet first. Idempotent — a claim only
         sticks while the account has no referrer yet. */
      await claimParkedReferral();

      /* Full page load, not a client-side transition: the session cookies are
         written with document.cookie by the browser client, and a soft
         navigation can be served from the Router Cache without them — which
         lands on the panel guard with no session and bounces straight back
         here as "session_expired". A real navigation always carries them. */
      window.location.assign(destination);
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
      setRememberSession(remember);
      const supabase = createClient();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`,
        },
      });
      if (oauthError) {
        /* provider not switched on in Supabase yet — say which one, plainly */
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

  return (
    <form onSubmit={onSubmit} method="post" action="/api/auth/login" className="space-y-3.5" noValidate>
      {!isPanel && nextParam ? <input type="hidden" name="next" value={nextParam} /> : null}
      {params.get("reset") === "done" && !error ? (
        <Alert tone="success">পাসওয়ার্ড বদলানো হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।</Alert>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      {canRetryPanel ? (
        <button
          type="button"
          onClick={() => {
            setPending(true);
            window.location.assign(destination);
          }}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#c2410c]/30 bg-[#fceee6]/80 px-4 py-2.5 text-[13.5px] font-semibold text-[#9a3412] transition hover:bg-[#fceee6]"
        >
          <ArrowRight className="h-4 w-4" /> প্যানেলে ঢুকুন
        </button>
      ) : null}

      <TextField
        label="ইমেইল বা মোবাইল নম্বর"
        name="email"
        type="text"
        inputMode="text"
        autoComplete="username"
        placeholder="you@example.com অথবা 01712345678"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        icon={<AtSign className="h-4 w-4" />}
        error={emailError}
        /* readOnly, NOT disabled: the site email login is a native form
           POST, and setPending(true) in onSubmit re-renders before the
           browser collects the form data. A disabled input is left out of
           that data, so the server got an empty email + password and every
           email login failed as invalid_credentials. readOnly still blocks
           typing but keeps the value in the POST. */
        readOnly={pending}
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
        readOnly={pending}
        required
        hint={
          !isPanel ? (
            <Link href="/forgot-password" className="font-semibold text-[#c2410c] hover:underline">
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
            className="h-4 w-4 rounded border-[#d6cfc4] text-[#c2410c] focus:ring-[#c2410c]"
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
          <div className="grid grid-cols-2 gap-2.5">
            <GoogleButton onClick={() => onOAuth("google")} disabled={pending} />
            <FacebookButton onClick={() => onOAuth("facebook")} disabled={pending} />
          </div>
          <p className="pt-1 text-center text-[12.5px] text-[#6b7866]">
            অ্যাকাউন্ট নেই?{" "}
            <Link href="/signup" className="font-semibold text-[#c2410c] hover:underline">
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
