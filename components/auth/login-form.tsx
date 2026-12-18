"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import { createClient, setRememberSession, supabaseConfigured } from "@/lib/supabase/client";
import { SUPABASE_PROJECT_REF } from "@/lib/env";
import { safeNextPath } from "@/lib/session";
import { adminBaseOf } from "@/lib/paths";
import { useToast } from "@/lib/toast";

/* ==========================================================================
   LoginForm — লগইন / সাইন আপ / পাসওয়ার্ড ভুলে গেছি
   --------------------------------------------------------------------------
   Pure Supabase Auth (@supabase/ssr). No custom JWT, no exchange route, no
   token in localStorage.

     • signInWithPassword  → cookies are set by createBrowserClient
     • signUp              → full name goes into user_metadata.full_name, and a
                             DB trigger copies it into profiles.full_name
     • signInWithOAuth     → Google, returning through /auth/callback
     • resetPasswordForEmail → email link returns through /auth/callback to
                               /reset-password

   Every failure is mapped to a real Bangla sentence — never a bare "failed".
   ========================================================================== */

type Mode = "login" | "signup" | "forgot";

type FriendlyError = {
  bn: string;
  /** show the "resend verification" button */
  resend?: boolean;
  /**
   * A concrete next step offered under the message. `diagnose()` sets one after
   * a rejected password so the visitor is never left with a dead end.
   */
  action?: "google" | "reset" | "signup";
};

/** Supabase's English error strings → Bangla, with an actionable next step. */
function friendlyError(raw: string): FriendlyError {
  const message = raw.toLowerCase();

  if (message.includes("invalid login credentials")) {
    return { bn: "ইমেইল বা পাসওয়ার্ড মিলছে না। আবার চেক করে চেষ্টা করুন।" };
  }
  if (message.includes("email not confirmed")) {
    return {
      bn: "ইমেইল এখনো যাচাই করা হয়নি। ইনবক্সে (স্প্যাম ফোল্ডারেও) পাঠানো লিংকে ক্লিক করুন।",
      resend: true,
    };
  }
  if (message.includes("already registered") || message.includes("already been registered") || message.includes("user already exists")) {
    return {
      bn: "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট আছে। লগইন করুন, অথবা পাসওয়ার্ড রিসেট করুন।",
    };
  }
  if (message.includes("password should be") || message.includes("weak password") || message.includes("password is too short")) {
    return { bn: "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।" };
  }
  if (message.includes("rate limit") || message.includes("too many requests") || message.includes("over_email_send_rate_limit")) {
    /* The built-in sender allows only a couple of mails an hour; say so instead
       of a vague "try later" that makes the owner think the site is broken. */
    return {
      bn: "ইমেইল পাঠানোর সীমা শেষ (ঘণ্টায় মাত্র ২টি যায়)। কিছুক্ষণ পরে আবার চেষ্টা করুন — জরুরি হলে সরাসরি হটলাইনে কল করুন।",
    };
  }
  if (message.includes("unable to validate email") || message.includes("invalid email") || message.includes("invalid format")) {
    return { bn: "ইমেইল ঠিকানাটি সঠিক নয় — যেমন you@gmail.com ফরম্যাটে লিখুন।" };
  }
  if (message.includes("signup is disabled") || message.includes("signups not allowed")) {
    return { bn: "নতুন অ্যাকাউন্ট খোলা এখন বন্ধ আছে। আমাদের হটলাইনে যোগাযোগ করুন।" };
  }
  if (message.includes("provider is not enabled") || message.includes("unsupported provider")) {
    return { bn: "Google লগইন এখনো চালু করা হয়নি। ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।" };
  }
  if (message.includes("email link is invalid") || message.includes("token has expired") || message.includes("expired")) {
    return { bn: "লিঙ্কটির মেয়াদ শেষ বা এটি আগেই ব্যবহার হয়েছে। আবার রিসেট লিঙ্ক চান।" };
  }
  if (message.includes("fetch") || message.includes("network") || message.includes("failed to fetch")) {
    return { bn: "ইন্টারনেট সংযোগে সমস্যা হচ্ছে। একটু পরে আবার চেষ্টা করুন।" };
  }
  if (message.includes("signup requires a valid password")) {
    return { bn: "একটি পাসওয়ার্ড দিন (কমপক্ষে ৮ অক্ষর)।" };
  }
  if (!raw.trim()) {
    return { bn: "কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।" };
  }
  return { bn: `সমস্যা হয়েছে: ${raw}` };
}

/* ==========================================================================
   FloatField — floating-label input
   --------------------------------------------------------------------------
   The label sits inside the box and rises on focus / when filled. Pure CSS
   (`peer` + `placeholder=" "`), so it works before hydration too.
   ========================================================================== */
type FloatFieldProps = {
  label: string;
  icon: React.ReactNode;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  inputMode?: "email" | "text" | "numeric" | "tel";
  minLength?: number;
  trailing?: React.ReactNode;
  hint?: React.ReactNode;
};

function FloatField({
  label,
  icon,
  type = "text",
  value,
  onChange,
  autoComplete,
  inputMode,
  minLength,
  trailing,
  hint,
}: FloatFieldProps) {
  const id = useId();
  const [capsOn, setCapsOn] = useState(false);
  return (
    <div>
      <div className="group relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 z-[1] -translate-y-1/2 text-[#8a927c] transition group-focus-within:text-[#15803d]">
          {icon}
        </span>
        <input
          id={id}
          type={type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          minLength={minLength}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyUp={(e) => setCapsOn(type === "password" && e.getModifierState("CapsLock"))}
          onKeyDown={(e) => setCapsOn(type === "password" && e.getModifierState("CapsLock"))}
          onBlur={() => setCapsOn(false)}
          placeholder=" "
          aria-label={label}
          /* 16px text stops iOS from zooming the page on focus */
          className="peer h-[56px] w-full rounded-2xl border border-[#ddd2b8] bg-[#fffaf0] pb-1.5 pl-10 pr-12 pt-6 text-[16px] text-[#26301f] outline-none transition placeholder:text-transparent hover:border-[#c9b98d] focus:border-[#15803d] focus:bg-white focus:ring-4 focus:ring-[#84cc16]/20"
        />
        <label
          htmlFor={id}
          className="pointer-events-none absolute left-10 top-1/2 -translate-y-1/2 text-[14px] text-[#6f7a63] transition-all duration-200 peer-focus:top-[15px] peer-focus:text-[11px] peer-focus:font-semibold peer-focus:tracking-wide peer-focus:text-[#0f3d22] peer-[:not(:placeholder-shown)]:top-[15px] peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-semibold peer-[:not(:placeholder-shown)]:tracking-wide"
        >
          {label}
        </label>
        {trailing ? <span className="absolute right-1.5 top-1/2 -translate-y-1/2">{trailing}</span> : null}
      </div>
      {capsOn ? (
        <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-[#a35c07]" role="status">
          <AlertTriangle className="h-3 w-3" /> Caps Lock চালু আছে
        </p>
      ) : null}
      {hint}
    </div>
  );
}

/** 3-bar password strength: length, letters+digits, symbol/length bonus. */
function strengthOf(password: string) {
  const checks = [
    password.length >= 8,
    /[A-Za-z]/.test(password) && /\d/.test(password),
    password.length >= 12 || /[^A-Za-z0-9]/.test(password),
  ];
  const score = checks.filter(Boolean).length;
  return {
    score,
    label: ["খুব দুর্বল", "দুর্বল", "ভালো", "শক্তিশালী"][score],
    tone: ["bg-red-500", "bg-amber-500", "bg-leaf-400", "bg-leaf-500"][score],
  };
}

const PANEL_ROLES = ["admin", "staff", "manager"] as const;

/**
 * One Bengali sentence that says what the server actually saw. Every bounce
 * back to this form ends here, so the reason must be specific: "role could not
 * be read" and "role is customer" have completely different fixes.
 */
function explainVerdict(d: AdminDiagnostic, typedEmail?: string): string {
  const who = d.email ?? typedEmail ?? "এই অ্যাকাউন্ট";
  const project = d.projectRef || "?";
  switch (d.verdict) {
    case "not_configured":
      return `সার্ভারে Supabase কনফিগারেশন নেই (${d.missingEnv.join(", ")})। Vercel → Settings → Environment Variables-এ বসিয়ে Redeploy করুন।`;
    case "no_session_cookie":
      return "লগইন হয়েছে বলে মনে হচ্ছে, কিন্তু সেশন কুকি সার্ভারে পৌঁছায়নি। ব্রাউজারের কুকি ব্লক (বা Incognito) হলে এমন হয় — কুকি অন করে আবার লগইন করুন।";
    case "session_rejected":
      return "সার্ভার সেশনটি গ্রহণ করেনি (মেয়াদ শেষ বা বাতিল হয়েছে)। আবার লগইন করুন; বারবার হলে সাইটের কুকি মুছে দিন।";
    case "profile_missing":
      return `লগইন ঠিক হয়েছে (${who}), কিন্তু প্রজেক্ট “${project}”-এ এই ইউজারের profiles row নেই — তাই role পাওয়া যাচ্ছে না। নিচের SQL চালালেই ঠিক হয়ে যাবে।`;
    case "not_admin":
      return `লগইন ঠিক হয়েছে (${who}), কিন্তু প্রজেক্ট “${project}”-এ এই অ্যাকাউন্টের role “${d.effectiveRole ?? "নেই"}” — অ্যাডমিন অনুমতি নেই, তাই প্যানেল খুলছে না। নিচের SQL চালিয়ে role = admin করুন।`;
    case "inactive":
      return `অ্যাকাউন্টটি বন্ধ করা আছে (is_active = false)। নিচের SQL চালালে আবার চালু হবে।`;
    default:
      return `প্যানেল খোলা যায়নি (${d.verdict})। নিচের “সমস্যা যাচাই করুন” চেপে বিস্তারিত দেখুন।`;
  }
}

/** The exact repair, filled in with the signed-in e-mail — copy & run in Supabase. */
function fixSql(email: string | null | undefined): string {
  const safe = (email ?? "").replace(/'/g, "''").toLowerCase();
  return `-- ১) profile row নিশ্চিত করুন + role = admin
insert into public.profiles (id, email, role, is_active)
select id, email, 'admin', true
  from auth.users
 where lower(email) = '${safe}'
on conflict (id) do update
   set role = 'admin', is_active = true, updated_at = now();

-- ২) টোকেনেও role বসান (profile পড়া ব্যর্থ হলেও প্যানেল খুলবে)
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                           || '{"role":"admin"}'::jsonb
 where lower(email) = '${safe}';

-- ৩) নিশ্চিত করুন (একটা row ফিরবে, role = admin)
select p.email, p.role, p.is_active
  from public.profiles p
  join auth.users u on u.id = p.id
 where lower(u.email) = '${safe}';`;
}

/** Shape of GET /api/auth/admin-check (own session only, no secrets). */
type AdminDiagnostic = {
  /** local stand-in session (lib/dev-auth.ts) — never true in production */
  devMode?: boolean;
  configured: boolean;
  secretConfigured: boolean;
  missingEnv: string[];
  projectRef: string;
  adminBase: string;
  buildId: string;
  sessionCookieReceived: boolean;
  serverSession: boolean;
  email?: string | null;
  metadataRole?: string;
  profileAsUser?: { found: boolean; role: string | null; isActive: boolean | null; error: string | null };
  profileAsService?: { found: boolean; role: string | null; isActive: boolean | null; error: string | null } | null;
  effectiveRole?: string | null;
  isActive?: boolean | null;
  authError?: string | null;
  verdict: string;
};

const BUILD_ID = (process.env.NEXT_PUBLIC_BUILD_ID ?? "dev").slice(0, 12);

export function LoginForm({
  admin = false,
  adminBase = "",
  devMode = false,
}: {
  admin?: boolean;
  /**
   * The panel base (`/foisal`, or whatever ADMIN_PATH says) — passed by the
   * ADMIN page as a prop, NOT imported here on purpose.
   *
   * This component is also rendered on the public /login page, so importing
   * the admin URL would have shipped it inside the storefront bundle for every
   * visitor — the exact leak scripts/security-scan.mjs §12 exists to prevent.
   * A server component can pass the string; the public bundle never sees it.
   */
  adminBase?: string;
  /** Local stand-in session is on (lib/dev-auth.ts) — show the dev hint. */
  devMode?: boolean;
} = {}) {
  const pathname = usePathname();
  const surface = useRef<HTMLDivElement | null>(null);
  const toast = useToast();
  const params = useSearchParams();

  /* The base the visitor actually used (/foisal or a custom ADMIN_PATH).
     Every post-login redirect stays on this base — bouncing between bases
     is one of the ways a successful login used to land back on this form. */
  const visitedAdminBase =
    (admin ? (adminBaseOf(pathname) ?? adminBase) : adminBase) || "/";
  const next = useMemo(
    () => safeNextPath(params.get("next"), admin ? visitedAdminBase : "/"),
    [params, admin, visitedAdminBase]
  );
  /* Where a successful ADMIN login goes: the requested panel page rebased
     onto the visited base, or the dashboard. Never "/" and never the login
     page itself (safeNextPath already rejects .../login). */
  const adminTarget = useMemo(() => {
    const nextPathname = next.split(/[?#]/)[0];
    const base = adminBaseOf(nextPathname);
    if (!base) return visitedAdminBase;
    return visitedAdminBase + next.slice(base.length);
  }, [next, visitedAdminBase]);
  const callbackError = params.get("error");
  const callbackReason = params.get("reason");

  const [mode, setMode] = useState<Mode>(() =>
    !admin && params.get("mode") === "signup" ? "signup" : "login"
  );
  const [busy, setBusy] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [remember, setRemember] = useState(true);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [notice, setNotice] = useState<{ title: string; body: string } | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [diagnostic, setDiagnostic] = useState<AdminDiagnostic | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);

  /* Ask the server what IT sees: session cookie, validated user, profile
     row and role. "Login success but stays on login page" has half a dozen
     possible causes and they all look identical from the form; this turns
     the next report into an exact answer instead of another guess. */
  const runDiagnostic = async (): Promise<AdminDiagnostic | null> => {
    setDiagnosing(true);
    try {
      const res = await fetch("/api/auth/admin-check", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      const data = (json?.data ?? null) as AdminDiagnostic | null;
      if (data) setDiagnostic(data);
      return data;
    } catch {
      return null;
    } finally {
      setDiagnosing(false);
    }
  };

  /** Copy the pre-filled repair SQL (clipboard can be blocked — silent fail). */
  const copyFixSql = async () => {
    try {
      await navigator.clipboard.writeText(fixSql(diagnostic?.email ?? email.trim()));
      setSqlCopied(true);
      window.setTimeout(() => setSqlCopied(false), 2500);
    } catch {
      /* iOS/old browsers: the code block is selectable, so nothing is lost */
    }
  };

  // A failed /auth/callback lands here. Show a real reason, translated.
  // Middleware/layout bounces also land here with ?error=... — the owner
  // must always see WHY they are back on the login form, never a silent loop.
  useEffect(() => {
    if (callbackError === "callback_failed") {
      setError({ bn: "লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।" });
      if (callbackReason) console.warn("[auth] callback reason:", callbackReason);
    } else if (callbackError === "not_admin") {
      setError({
        bn: "লগইন হয়েছে, কিন্তু এই অ্যাকাউন্টে অ্যাডমিন অনুমতি নেই — তাই প্যানেল খুলছে না। Supabase SQL Editor-এ MAKE_ADMINS.sql চালান (ঠিক এই লগইন ইমেইল দিয়ে), তারপর আবার লগইন করুন।",
      });
    } else if (callbackError === "no_permission") {
      setError({
        bn: "লগইন হয়েছে, কিন্তু এই পেজটি দেখার অনুমতি আপনার রোলে নেই। অ্যাডমিনকে /foisal → টিম থেকে অনুমতি দিতে বলুন।",
      });
    } else if (callbackError === "session_expired") {
      setError({
        bn: "আপনার লগইন সেশনের মেয়াদ শেষ হয়ে গেছে বা সেশনটি যাচাই করা যায়নি। আবার লগইন করুন। বারবার হলে ব্রাউজারের কুকি মুছে বা Incognito উইন্ডোতে চেষ্টা করুন।",
      });
    } else if (callbackError === "session_check_failed") {
      setError({
        bn: "সার্ভার আপনার লগইন সেশন যাচাই করতে পারেনি (Supabase ধীরে উত্তর দিচ্ছে বা সংযোগে সমস্যা)। একটু পরে আবার লগইন করুন — নিচের যাচাই বক্সে আসল অবস্থা দেখা যাবে।",
      });
    }
    if (admin && callbackError) {
      /* Ask the server WHICH check failed, then replace the generic "no
         permission" line with the exact state (role it actually read, whether
         the profile row exists, which project, which e-mail). The owner
         otherwise sees the same form again and again with no way to tell a
         wrong role from a stale deploy. */
      void runDiagnostic().then((data) => {
        if (!data || data.verdict === "ok" || data.verdict === "check_failed") return;
        setError({ bn: explainVerdict(data) });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callbackError, callbackReason]);

  /* Already signed in as panel staff and sitting on the login form (back
     button, bookmark, bounce): go straight into the panel. Middleware does
     this server-side too; this covers client-side arrivals it cannot see. */
  const autoRedirectTried = useRef(false);
  useEffect(() => {
    /* Arrived with an error reason = a guard just bounced us. Auto-redirecting
       straight back in can ping-pong login ↔ panel; show the diagnostic and
       let the owner press the manual entry button instead. */
    if (!admin || autoRedirectTried.current || !supabaseConfigured || callbackError) return;
    autoRedirectTried.current = true;
    void (async () => {
      try {
        const supabase = createClient();
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        const { data: profile } = await supabase
          .from("profiles")
          .select("role, is_active")
          .eq("id", auth.user.id)
          .maybeSingle();
        const row = profile as { role?: string; is_active?: boolean | null } | null;
        const metadataRole = (auth.user.app_metadata as { role?: string } | undefined)?.role;
        const effectiveRole =
          row?.role && (PANEL_ROLES as readonly string[]).includes(row.role)
            ? row.role
            : metadataRole;
        if (row?.is_active !== false && (PANEL_ROLES as readonly string[]).includes(effectiveRole ?? "")) {
          window.location.assign(adminTarget);
        } else if (!callbackError) {
          setError({
            bn: "আপনি লগইন করা আছেন, কিন্তু এই অ্যাকাউন্টে অ্যাডমিন অনুমতি নেই — তাই প্যানেল খুলছে না। Supabase SQL Editor-এ MAKE_ADMINS.sql চালান (ঠিক এই লগইন ইমেইল দিয়ে), অথবা অ্যাডমিন ইমেইল দিয়ে আবার লগইন করুন।",
          });
        }
      } catch {
        /* the form itself still works; middleware re-checks on submit */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin]);

  useEffect(() => {
    const checkCaps = (e: KeyboardEvent) => {
      if (typeof e.getModifierState === "function") {
        setCapsLock(e.getModifierState("CapsLock"));
      }
    };
    window.addEventListener("keydown", checkCaps);
    window.addEventListener("keyup", checkCaps);
    return () => {
      window.removeEventListener("keydown", checkCaps);
      window.removeEventListener("keyup", checkCaps);
    };
  }, []);

  useEffect(() => {
    setError(null);
    setNotice(null);
  }, [mode]);

  const cleanEmail = () => email.trim().toLowerCase();
  const strength = strengthOf(password);

  /* --------------------------------------------------- why did it fail? */
  /**
   * Supabase answers a wrong password, an unknown address and a Google-created
   * account identically. /api/auth/login-help (service key, rate limited) tells
   * them apart so the message can point at the right button.
   */
  async function diagnose(address: string) {
    try {
      const res = await fetch("/api/auth/login-help", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: address }),
      });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      /* The endpoint no longer answers "does this address exist?" for anyone
         who is not signed in as that address — that was an email enumeration
         oracle. `matched: false` is the "I cannot tell you anything specific"
         case; the default (reset password) is the right next step either way,
         including for someone who has no account and should sign up instead. */
      const info = json?.data as
        | {
            hasPassword: boolean;
            providers: string[];
            unconfirmed: boolean;
            matched: boolean;
          }
        | undefined;
      if (!info) return;

      // The visitor may have edited the field while we were asking.
      if (cleanEmail() !== address) return;

      if (info.matched && info.unconfirmed) {
        setError({
          bn: "অ্যাকাউন্টটি আছে, কিন্তু ইমেইল এখনো যাচাই হয়নি। ইনবক্সের লিংকে ক্লিক করুন, অথবা নিচের বাটনে আবার পাঠান।",
          resend: true,
        });
        return;
      }

      const googleOnly = info.matched && info.providers.includes("google") && info.hasPassword === false;
      if (googleOnly) {
        setError({
          bn: "এই অ্যাকাউন্টটি Google দিয়ে তৈরি — এতে পাসওয়ার্ড নেই। নিচের Google বাটনে চাপ দিন, অথবা পাসওয়ার্ড ভুলে গেছি দিয়ে একটি পাসওয়ার্ড সেট করুন।",
          action: "google",
        });
        return;
      }

      setError({
        bn: "পাসওয়ার্ড মিলছে না। পাসওয়ার্ড ভুলে গেছে? নিচের বাটনে চাপ দিয়ে নতুন পাসওয়ার্ড সেট করুন — অথবা আগে সাইন আপ করেননি হলে সাইন আপ করুন।",
        action: "reset",
      });
    } catch {
      /* the original message is already on screen — this is only an upgrade */
    }
  }

  /* ------------------------------------------------------------ email login */
  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    if (!cleanEmail()) return setError({ bn: "আপনার ইমেইল ঠিকানাটি লিখুন।" });
    if (!password) return setError({ bn: "পাসওয়ার্ড লিখুন।" });
    if (!supabaseConfigured) {
      return setError({ bn: "সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না — অ্যাডমিনকে জানান।" });
    }

    setBusy(true);
    let navigating = false;
    try {
      setRememberSession(remember);
      const supabase = createClient();
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail(),
        password,
      });

      if (signInError) {
        const mapped = friendlyError(signInError.message);
        setError(mapped);
        // never log the password; the message alone is enough for support
        console.error("[auth] signInWithPassword:", signInError.message);
        /* "Invalid login credentials" covers three very different situations.
           Ask our own endpoint which one it is, then say something useful. */
        if (/invalid login credentials/i.test(signInError.message)) {
          void diagnose(cleanEmail());
        }
        return;
      }
      if (!data.session) {
        setError({ bn: "লগইন সেশন তৈরি হয়নি। আবার চেষ্টা করুন।" });
        return;
      }

      if (admin) {
        /* Verify panel permission BEFORE celebrating: a correct password on
           a customer account used to toast "লগইন সফল", navigate to the
           panel, get bounced by middleware, and land silently back here.
           The server check is authoritative — it sees exactly what
           middleware will see on the next request (cookie, session,
           profile row, role), so a disagreement is diagnosed here with
           the exact failed check instead of a silent bounce. */
        const serverCheck = await runDiagnostic();
        if (serverCheck) {
          if (serverCheck.verdict === "not_configured") {
            setError({
              bn: `সার্ভারে Supabase কনফিগারেশন নেই (${serverCheck.missingEnv.join(", ")})। Vercel/Railway-তে env var বসিয়ে আবার deploy করুন।`,
            });
            return;
          }
          if (!serverCheck.serverSession) {
            setError({
              bn: serverCheck.sessionCookieReceived
                ? "লগইন হয়েছে, কিন্তু সার্ভার সেশনটি যাচাই করতে পারছে না। নিচের যাচাই বক্সের তথ্য Muse-কে পাঠান।"
                : "লগইন হয়েছে, কিন্তু সেশন কুকি সার্ভারে পৌঁছাচ্ছে না। ব্রাউজারের কুকি মুছে বা Incognito উইন্ডোতে চেষ্টা করুন; তবু হলে নিচের যাচাই বক্সের তথ্য Muse-কে পাঠান।",
            });
            return;
          }
          if (serverCheck.verdict === "inactive") {
            await supabase.auth.signOut().catch(() => undefined);
            setError({
              bn: "এই অ্যাকাউন্টটি বন্ধ (is_active = false) করা আছে। MAKE_ADMINS.sql আবার চালান, তারপর লগইন করুন।",
            });
            return;
          }
          if (serverCheck.verdict === "profile_missing" || serverCheck.verdict === "not_admin") {
            /* Deliberately NOT signing out: the session is valid, only the
               role is wrong. Keeping it means the owner can run the SQL and
               press "প্যানেলে ঢুকুন" without typing the password again. */
            setError({ bn: explainVerdict(serverCheck, cleanEmail()) });
            return;
          }
          /* verdict "ok" (or an inconclusive check_failed): fall through to
             navigation — middleware re-checks on the document request. */
        } else {
          /* Diagnostic endpoint unreachable: fall back to the client-side
             profile read so a healthy login is never blocked by it. */
          const { data: profile, error: profileError } = await supabase
            .from("profiles")
            .select("role, is_active")
            .eq("id", data.session.user.id)
            .maybeSingle();
          const row = profile as { role?: string; is_active?: boolean | null } | null;
          const metadataRole = (data.session.user.app_metadata as { role?: string } | undefined)
            ?.role;
          const effectiveRole =
            row?.role && (PANEL_ROLES as readonly string[]).includes(row.role)
              ? row.role
              : metadataRole;
          if (profileError && !(PANEL_ROLES as readonly string[]).includes(metadataRole ?? "")) {
            setError({
              bn: "লগইন হয়েছে, কিন্তু আপনার রোল যাচাই করা যায়নি। একটু পরে আবার চেষ্টা করুন; বারবার হলে Supabase-এ profiles টেবিল ও RLS ঠিক আছে কিনা দেখুন।",
            });
            return;
          }
          if (
            row?.is_active === false ||
            !(PANEL_ROLES as readonly string[]).includes(effectiveRole ?? "")
          ) {
            setError({
              bn: `লগইন হয়েছে (${data.session.user.email ?? cleanEmail()}), কিন্তু এই অ্যাকাউন্টে অ্যাডমিন অনুমতি নেই (role: ${effectiveRole ?? "নেই"}) — তাই প্যানেল খুলবে না। নিচের “সমস্যা যাচাই করুন” চেপে ঠিক কী সমস্যা দেখুন, অথবা Supabase SQL Editor-এ MAKE_ADMINS.sql চালান।`,
            });
            return;
          }
        }
      }

      toast.success("লগইন সফল", "স্বাগতম!");
      // A referral code parked by a share link is claimed the moment there is
      // a session. Fire-and-forget: a failed claim must never block sign-in.
      void fetch("/api/referral", { method: "GET" }).catch(() => undefined);
      /* Hard navigation, not router.replace()+refresh(): the session cookie
         was just written by the browser client, and a client-side RSC
         navigation racing router.refresh() could reach middleware before
         the cookie was visible, bounce straight back to this login page,
         and leave the owner staring at the form after a success toast.
         A full document load always carries the fresh cookie. */
      navigating = true;
      window.location.assign(admin ? adminTarget : next);
    } catch (err) {
      setError(friendlyError((err as Error).message));
    } finally {
      if (!navigating) setBusy(false);
    }
  }

  /* ---------------------------------------------------------------- signup */
  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    if (fullName.trim().length < 2) return setError({ bn: "আপনার পুরো নাম লিখুন (কমপক্ষে ২ অক্ষর)।" });
    if (!cleanEmail()) return setError({ bn: "একটি সঠিক ইমেইল ঠিকানা দিন।" });
    if (password.length < 8) return setError({ bn: "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।" });
    if (!acceptedTerms) return setError({ bn: "অ্যাকাউন্ট খুলতে শর্তাবলী ও গোপনীয়তা নীতিতে সম্মতি দিন।" });
    if (!supabaseConfigured) {
      return setError({ bn: "সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না — অ্যাডমিনকে জানান।" });
    }

    setBusy(true);
    let navigating = false;
    try {
      setRememberSession(remember);
      const supabase = createClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail(),
        password,
        options: {
          // Read by the handle_new_user trigger → profiles.full_name
          data: { full_name: fullName.trim() },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        },
      });

      if (signUpError) {
        setError(friendlyError(signUpError.message));
        console.error("[auth] signUp:", signUpError.message);
        return;
      }

      // Email confirmation ON → no session yet. Explain exactly what to do.
      if (!data.session) {
        setNotice({
          title: "অ্যাকাউন্ট তৈরি হয়েছে — ইমেইল যাচাই করুন",
          body: `${cleanEmail()} এ একটি যাচাই লিঙ্ক পাঠানো হয়েছে। লিঙ্কে ক্লিক করলে আপনি লগইন হয়ে যাবেন। (স্প্যাম ফোল্ডারও দেখুন।)`,
        });
        return;
      }

      toast.success("অ্যাকাউন্ট তৈরি হয়েছে", "স্বাগতম!");
      navigating = true;
      window.location.assign(next === "/" ? "/account/profile?welcome=1" : next);
    } catch (err) {
      setError(friendlyError((err as Error).message));
    } finally {
      if (!navigating) setBusy(false);
    }
  }

  /* ------------------------------------------------------- forgot password */
  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    if (!cleanEmail()) return setError({ bn: "অ্যাকাউন্টের ইমেইল ঠিকানাটি লিখুন।" });
    if (!supabaseConfigured) {
      return setError({ bn: "সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না — অ্যাডমিনকে জানান।" });
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail(), {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
      });
      if (resetError) {
        setError(friendlyError(resetError.message));
        return;
      }
      setResetSentTo(cleanEmail());
    } catch (err) {
      setError(friendlyError((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  /* -------------------------------------------------- resend verification */
  async function resendVerification() {
    if (!cleanEmail() || busy) return;
    setBusy(true);
    try {
      const { error: resendError } = await createClient().auth.resend({
        type: "signup",
        email: cleanEmail(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (resendError) {
        setError(friendlyError(resendError.message));
        return;
      }
      toast.success("যাচাই লিঙ্ক আবার পাঠানো হয়েছে", "ইমেইল চেক করুন");
    } catch (err) {
      setError(friendlyError((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  /* --------------------------------------------------------------- Google */
  async function continueWithGoogle() {
    if (busy) return;
    setError(null);
    if (!supabaseConfigured) {
      setError({ bn: "সার্ভার কনফিগারেশন পাওয়া যাচ্ছে না — অ্যাডমিনকে জানান।" });
      return;
    }
    setBusy(true);
    try {
      setRememberSession(remember);
      const { error: oauthError } = await createClient().auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          queryParams: { prompt: "select_account" },
        },
      });
      if (oauthError) {
        setError(friendlyError(oauthError.message));
        setBusy(false);
      }
      // success ⇒ the browser is already navigating to Google; keep the spinner
    } catch (err) {
      setError(friendlyError((err as Error).message));
      setBusy(false);
    }
  }

  const tabs: Mode[] = admin ? ["login", "forgot"] : ["login", "signup", "forgot"];
  const tabIndex = Math.max(0, tabs.indexOf(mode));

  const tabClass = (active: boolean) =>
    `relative z-10 flex min-h-[44px] flex-1 items-center justify-center rounded-xl px-1 py-2 text-center text-[11.5px] font-semibold leading-tight transition-colors duration-300 sm:px-2 sm:text-[13.5px] ${
      active ? "text-white" : "text-[#5c6650] hover:text-[#26301f]"
    }`;

  const actionButton =
    "mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-red-500/25 px-3 py-1 text-[11.5px] font-semibold text-[#c0392b] transition hover:bg-red-500/10 disabled:opacity-60";

  return (
    <div
      className={
        admin
          ? "auth-card auth-rise w-full max-w-[460px]"
          : "auth-card auth-rise w-full max-w-[460px] rounded-[28px] border border-[#e7dcc0] bg-[#fffdf6]/95 p-5 shadow-[0_24px_60px_-28px_rgba(15,61,34,0.45)] sm:p-7"
      }
      style={{ ["--d" as string]: "120ms" }}
    >
      {/* mobile brand header (the desktop split panel carries this on ≥lg) */}
      {!admin ? (
        <div className="mb-5 flex items-center gap-3 lg:hidden">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#0f3d22] text-[#b7ead2]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[16px] font-bold leading-tight text-[#26301f]">বিশ্বাস এগ্রো</p>
            <p className="text-[11.5px] leading-snug text-[#5c6650]">বিশুদ্ধতার আস্থায়, খামার থেকে আপনার ঘরে</p>
          </div>
        </div>
      ) : null}

      <div
        ref={surface}
        onPointerMove={(e) => {
          const el = surface.current;
          if (!el || e.pointerType !== "mouse") return;
          const rect = el.getBoundingClientRect();
          el.style.setProperty("--auth-mx", `${e.clientX - rect.left}px`);
          el.style.setProperty("--auth-my", `${e.clientY - rect.top}px`);
        }}
        // No card on mobile either: the form owns the whole screen now, so a
        // second border inside the page frame was decoration on top of
        // decoration — and its padding pushed "লগইন করুন" below the fold on a
        // 640px-tall phone.
        className="auth-spot-host auth-inner relative overflow-hidden bg-transparent p-0 sm:p-1 lg:p-0">
        {admin ? (
          <span className="neu-pill mb-2 gap-1.5 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider !text-neu-accent-strong">
            <ShieldCheck className="h-3.5 w-3.5" /> Secure admin access
          </span>
        ) : null}
        {/* h1, not h2: this is the only heading on the page and Lighthouse's
            "page has no h1" audit is a real SEO signal, not a formality. */}
        <h1
          className="auth-rise text-[22px] font-bold tracking-tight text-[#0f3d22] sm:text-[24px]"
          style={{ ["--d" as string]: "60ms" }}
        >
          {mode === "signup" ? "নতুন অ্যাকাউন্ট" : mode === "forgot" ? "পাসওয়ার্ড রিসেট" : admin ? "অ্যাডমিন প্যানেল" : "আবার স্বাগতম"}
        </h1>
        <p className="auth-rise mt-1.5 text-[13px] leading-relaxed text-[#5c6650]" style={{ ["--d" as string]: "90ms" }}>
          {mode === "signup"
            ? "মাত্র ৩টি তথ্য দিয়ে অ্যাকাউন্ট খুলুন — অর্ডার, ঠিকানা আর স্ট্যাটাস এক জায়গায়।"
            : mode === "forgot"
              ? "অ্যাকাউন্টের ইমেইল দিন — রিসেট লিঙ্ক পাঠিয়ে দেব।"
              : admin
                ? "শুধু অনুমোদিত অ্যাডমিন অ্যাকাউন্টে প্রবেশ করুন।"
                : "ইমেইল/পাসওয়ার্ড বা Google — যেভাবে আপনার সুবিধা।"}
        </p>

        {/* tabs */}
        <div
          role="tablist"
          aria-label="লগইন, সাইন আপ বা পাসওয়ার্ড রিসেট"
          className="auth-rise relative mt-5 flex gap-1 overflow-hidden rounded-2xl border border-[#e7dcc0] bg-[#f3ecd9] p-1"
          style={{ ["--d" as string]: "120ms" }}
        >
          {/* the pill slides between tabs instead of blinking on/off */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-1 left-1 rounded-xl bg-gradient-to-b from-[#15803d] to-[#0f3d22] shadow-[0_10px_26px_-12px_rgba(31,122,77,1)] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              /* p-1 on both sides + gap-1 between tabs, so the pill lands
                 exactly on top of its button for any tab count */
              width: `calc((100% - 0.5rem - ${(tabs.length - 1) * 0.25}rem) / ${tabs.length})`,
              transform: `translateX(calc(${tabIndex} * (100% + 0.25rem)))`,
            }}
          />
          <button type="button" role="tab" aria-selected={mode === "login"} className={tabClass(mode === "login")} onClick={() => setMode("login")}>
            লগইন
          </button>
          {admin ? null : (
            <button type="button" role="tab" aria-selected={mode === "signup"} className={tabClass(mode === "signup")} onClick={() => setMode("signup")}>
              সাইন আপ
            </button>
          )}
          <button type="button" role="tab" aria-selected={mode === "forgot"} className={tabClass(mode === "forgot")} onClick={() => setMode("forgot")}>
            পাসওয়ার্ড ভুলে গেছি
          </button>
        </div>

        {/* error / notice */}
        {error ? (
          <div
            role="alert"
            key={error.bn}
            className="auth-shake mt-4 flex gap-2 rounded-2xl border border-red-500/25 bg-red-500/8 px-3.5 py-3 text-[12.5px] leading-relaxed text-[#c0392b]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#c0392b]" aria-hidden />
            <div className="min-w-0 flex-1">
            <p>{error.bn}</p>
            {error.resend ? (
              <button type="button" onClick={resendVerification} disabled={busy} className={actionButton}>
                যাচাই ইমেইল আবার পাঠান
              </button>
            ) : null}

            {error.action === "google" ? (
              <button type="button" onClick={continueWithGoogle} disabled={busy} className={actionButton}>
                Google দিয়ে লগইন
              </button>
            ) : null}

            {error.action === "reset" ? (
              <button type="button" onClick={() => setMode("forgot")} className={actionButton}>
                পাসওয়ার্ড রিসেট করুন
              </button>
            ) : null}

            {error.action === "signup" ? (
              <button type="button" onClick={() => setMode("signup")} className={actionButton}>
                সাইন আপ করুন
              </button>
            ) : null}
            </div>
          </div>
        ) : null}

        {notice ? (
          <div role="status" className="auth-enter mt-4 rounded-2xl border border-neu-accent/25 bg-neu-accent-soft/70 px-3.5 py-3 text-[12.5px] leading-relaxed text-neu-accent-strong">
            <p className="flex items-center gap-1.5 font-semibold">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-leaf-500/25">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" aria-hidden>
                  <path
                    d="M4.5 12.5l5 5 10-11"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="auth-draw"
                  />
                </svg>
              </span>
              {notice.title}
            </p>
            <p className="mt-1 text-neu-accent-strong/80">{notice.body}</p>
          </div>
        ) : null}

        {/* ── Google FIRST, then the email form (both login and signup) */}
        {!admin && mode !== "forgot" ? (
          <>
            <button
              type="button"
              onClick={continueWithGoogle}
              disabled={busy}
              className="btn-sheen auth-rise mt-5 flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl border border-[#ddd2b8] bg-white px-4 text-[14.5px] font-semibold text-[#26301f] shadow-[0_10px_24px_-16px_rgba(15,61,34,0.5)] transition duration-300 hover:-translate-y-0.5 hover:border-[#c9b98d] active:translate-y-0 disabled:opacity-60"
              style={{ ["--d" as string]: "150ms" }}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin text-gray-500" />
              ) : (
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
                  <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84Z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84c.87-2.6 3.3-4.51 6.16-4.51Z" />
                </svg>
              )}
              Google দিয়ে চালিয়ে যান
            </button>

            <div className="auth-rise my-4 flex items-center gap-3" style={{ ["--d" as string]: "200ms" }}>
              <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#ddd2b8]" />
              <span className="text-[11px] font-medium tracking-wider text-[#6f7a63]">অথবা ইমেইল দিয়ে</span>
              <span className="h-px flex-1 bg-[#ddd2b8]" />
            </div>
          </>
        ) : null}

        {/* ── LOGIN */}
        {mode === "login" ? (
          <form onSubmit={handleLogin} className="auth-enter space-y-3.5" noValidate>
            <FloatField
              label="ইমেইল"
              icon={<Mail className="h-4 w-4" />}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={setEmail}
            />

            <FloatField
              label="পাসওয়ার্ড"
              icon={<Lock className="h-4 w-4" />}
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
              trailing={
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                  className="grid h-11 w-11 place-items-center rounded-xl text-[#6f7a63] transition hover:bg-[#e3f2d8] hover:text-[#0f3d22]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <label className="flex cursor-pointer select-none items-center gap-2 text-[11.5px] text-neu-muted sm:text-[12px]">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-5 w-5 shrink-0 rounded border-[#c9b98d] bg-white accent-[#15803d]"
                />
                এই ডিভাইসে লগইন রাখুন
              </label>
              <button
                type="button"
                onClick={() => setMode("forgot")}
                className="whitespace-nowrap text-[11.5px] font-semibold text-neu-accent-strong hover:underline sm:text-[12px]"
              >
                পাসওয়ার্ড ভুলে গেছেন?
              </button>
            </div>

            <button type="submit" disabled={busy} className="btn-primary btn-sheen min-h-[50px] w-full !text-[15px] transition-transform duration-300 hover:-translate-y-0.5 active:translate-y-0">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              {busy ? "লগইন হচ্ছে…" : "লগইন করুন"}
            </button>
          </form>
        ) : null}

        {/* ── SIGNUP */}
        {mode === "signup" ? (
          <form onSubmit={handleSignup} className="auth-enter space-y-3.5" noValidate>
            <FloatField
              label="পুরো নাম"
              icon={<UserIcon className="h-4 w-4" />}
              autoComplete="name"
              value={fullName}
              onChange={setFullName}
            />

            <FloatField
              label="ইমেইল"
              icon={<Mail className="h-4 w-4" />}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={setEmail}
            />

            <FloatField
              label="পাসওয়ার্ড"
              icon={<Lock className="h-4 w-4" />}
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={setPassword}
              trailing={
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                  className="grid h-11 w-11 place-items-center rounded-xl text-[#6f7a63] transition hover:bg-[#e3f2d8] hover:text-[#0f3d22]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
              hint={
                <div className="mt-2">
                  <div className="flex gap-1.5" aria-hidden>
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className={`h-1.5 flex-1 origin-left rounded-full transition-colors duration-500 ${
                          password && strength.score > i ? `${strength.tone} auth-bar` : "bg-[#efe8d3]"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="mt-1.5 flex items-center justify-between text-[11px] text-[#6f7a63]">
                    <span>কমপক্ষে ৮ অক্ষর, অক্ষর + সংখ্যা মিশিয়ে দিন</span>
                    {password ? <span className="font-semibold text-neu-muted">{strength.label}</span> : null}
                  </p>
                </div>
              }
            />

            <label className="flex cursor-pointer select-none items-start gap-2.5 rounded-2xl border border-[#e7dcc0] bg-[#faf6ec] p-3.5 text-[12.5px] leading-relaxed text-[#5c6650]">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-[#c9b98d] bg-white accent-[#15803d]"
              />
              <span>
                আমি{" "}
                <Link href="/policies/terms" className="font-semibold text-neu-accent-strong hover:underline">
                  শর্তাবলী
                </Link>{" "}
                ও{" "}
                <Link href="/policies/privacy" className="font-semibold text-neu-accent-strong hover:underline">
                  গোপনীয়তা নীতি
                </Link>{" "}
                পড়েছি এবং সম্মতি দিচ্ছি।
              </span>
            </label>

            <button type="submit" disabled={busy} className="btn-primary btn-sheen min-h-[50px] w-full !text-[15px] transition-transform duration-300 hover:-translate-y-0.5 active:translate-y-0">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserIcon className="h-4 w-4" />}
              {busy ? "অ্যাকাউন্ট তৈরি হচ্ছে…" : "অ্যাকাউন্ট তৈরি করুন"}
            </button>
          </form>
        ) : null}

        {/* ── FORGOT */}
        {mode === "forgot" ? (
          resetSentTo ? (
            <div className="mt-5 rounded-2xl border border-neu-accent/25 bg-neu-accent-soft/70 p-4 text-center">
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-[#e3f2d8] text-[#0f3d22]">
                <Mail className="h-5 w-5" />
              </span>
              <p className="mt-2 text-[13px] font-bold text-neu-ink">রিসেট লিঙ্ক পাঠানো হয়েছে</p>
              <p className="mt-1 text-[12px] leading-relaxed text-neu-muted">
                <strong className="text-neu-ink">{resetSentTo}</strong> এ একটি লিঙ্ক পাঠানো হয়েছে। ইনবক্সে (স্প্যাম ফোল্ডারেও)
                দেখুন, তারপর নতুন পাসওয়ার্ড দিন।
              </p>
              <button
                type="button"
                onClick={() => {
                  setResetSentTo(null);
                  setMode("login");
                }}
                className="btn-ghost mt-3 min-h-[44px] w-full"
              >
                লগইনে ফিরে যান
              </button>
            </div>
          ) : (
            <form onSubmit={handleForgot} className="auth-enter mt-1 space-y-3.5" noValidate>
              <FloatField
                label="অ্যাকাউন্টের ইমেইল"
                icon={<Mail className="h-4 w-4" />}
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={setEmail}
              />
              <button type="submit" disabled={busy} className="btn-primary btn-sheen min-h-[50px] w-full !text-[15px] transition-transform duration-300 hover:-translate-y-0.5 active:translate-y-0">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                {busy ? "পাঠানো হচ্ছে…" : "রিসেট লিঙ্ক পাঠান"}
              </button>
              <button type="button" onClick={() => setMode("login")} className="w-full text-center text-[12px] text-neu-muted transition hover:text-neu-ink">
                লগইনে ফিরে যান
              </button>
            </form>
          )
        ) : null}

        {admin && devMode ? (
          <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-[11.5px] leading-relaxed text-[#7a4b06]">
            <strong className="font-bold">ডেভ মোড চালু:</strong> এই সার্ভারে Supabase
            সেশন ছাড়াই প্যানেল খোলা আছে (
            <span className="font-mono text-[10.5px]">SUPABASE_DEV_USER_ID</span>)।
            সরাসরি{" "}
            <a href={adminBase || "/"} className="font-semibold underline">
              প্যানেলে যান
            </a>
            । প্রোডাকশনে এই সেটিং কাজ করে না।
          </div>
        ) : null}

        {admin ? (
          <p className="mt-5 rounded-2xl border border-[#e7dcc0] bg-[#faf6ec] px-3.5 py-3 text-[11.5px] leading-relaxed text-[#5c6650]">
            এই পেজে Google লগইন বন্ধ। শুধু ইমেইল+পাসওয়ার্ড, এবং অ্যাকাউন্টের রোল{" "}
            <span className="font-semibold text-neu-ink">admin</span> হতে হবে — নাহলে প্যানেল খুলবে না।
          </p>
        ) : null}

        {admin ? (
          <div className="mt-3 rounded-2xl border border-[#e7dcc0] bg-white/70 px-3.5 py-3 text-[11.5px] leading-relaxed text-[#5c6650]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#0f3d22]">লগইন যাচাই</span>
              <button
                type="button"
                onClick={() => void runDiagnostic()}
                disabled={diagnosing}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#c9b98d] px-3 py-1 text-[11.5px] font-semibold text-[#0f3d22] transition hover:bg-[#e3f2d8] disabled:opacity-60"
              >
                {diagnosing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                সমস্যা যাচাই করুন
              </button>
            </div>
            <p className="mt-1.5">
              Build: <span className="font-mono">{BUILD_ID}</span> · Supabase project:{" "}
              <span className="font-mono">{SUPABASE_PROJECT_REF || "বসানো নেই"}</span>
              <br />
              SQL (FULL_SETUP / MAKE_ADMINS) ঠিক এই project-এই চালাতে হবে।
            </p>
            {diagnostic ? (
              <ul className="mt-2 space-y-1">
                <li>
                  সার্ভার কনফিগারেশন: {diagnostic.configured ? "ঠিক আছে" : `নেই (${diagnostic.missingEnv.join(", ")})`}
                  {diagnostic.configured && !diagnostic.secretConfigured
                    ? " · secret key নেই (SUPABASE_SECRET_KEY বসান)"
                    : ""}
                </li>
                <li>সেশন কুকি সার্ভারে পৌঁছেছে: {diagnostic.sessionCookieReceived ? "হ্যাঁ" : "না"}</li>
                <li>
                  সার্ভার লগইন দেখতে পাচ্ছে:{" "}
                  {diagnostic.serverSession ? `হ্যাঁ (${diagnostic.email ?? ""})` : "না"}
                </li>
                {diagnostic.serverSession ? (
                  <>
                    <li>
                      Profile row:{" "}
                      {diagnostic.profileAsService?.found || diagnostic.profileAsUser?.found
                        ? "আছে"
                        : "নেই"}
                      {" · "}রোল: {diagnostic.effectiveRole ?? "নেই"}
                      {" · "}is_active: {String(diagnostic.isActive ?? "—")}
                    </li>
                    <li>
                      ফলাফল:{" "}
                      {diagnostic.verdict === "ok"
                        ? "সব ঠিক আছে — নিচের বাটনে প্যানেলে ঢুকুন"
                        : diagnostic.verdict === "not_admin"
                          ? "অ্যাডমিন অনুমতি নেই — MAKE_ADMINS.sql চালান এই ইমেইল দিয়ে"
                          : diagnostic.verdict === "profile_missing"
                            ? "profile row নেই — MAKE_ADMINS.sql চালান"
                            : diagnostic.verdict === "inactive"
                              ? "অ্যাকাউন্ট বন্ধ (is_active=false)"
                              : diagnostic.verdict}
                    </li>
                  </>
                ) : null}
                {diagnostic.authError ? <li>সার্ভার বার্তা: {diagnostic.authError}</li> : null}
              </ul>
            ) : null}
            {diagnostic?.verdict === "ok" ? (
              <button
                type="button"
                onClick={() => window.location.assign(adminTarget)}
                className="btn-primary mt-3 min-h-[44px] w-full !text-[13.5px]"
              >
                প্যানেলে ঢুকুন
              </button>
            ) : null}

            {/* The repair itself. The owner does not have to hunt for a file or
                guess which e-mail to put in: this is the exact SQL for THIS
                account, in THIS project, ready to paste into the SQL Editor. */}
            {diagnostic && ["not_admin", "profile_missing", "inactive"].includes(diagnostic.verdict) ? (
              <div className="mt-2.5 rounded-xl border border-red-500/25 bg-red-500/5 p-2.5">
                <p className="font-semibold text-[#a33325]">সমাধান — Supabase → SQL Editor-এ নিচের কোডটা চালান</p>
                <pre className="mt-1.5 max-h-52 overflow-auto rounded-lg bg-[#0f3d22] p-2.5 text-[10.5px] leading-relaxed text-[#d9f0e2]">
                  <code>{fixSql(diagnostic.email ?? email.trim())}</code>
                </pre>
                <button type="button" onClick={() => void copyFixSql()} className="btn-primary mt-2 min-h-[38px] w-full !text-[12.5px]">
                  {sqlCopied ? "কপি হয়েছে ✓" : "SQL কপি করুন"}
                </button>
                <p className="mt-1.5 text-[10.5px] leading-relaxed">
                  চালানোর পর নিচের বাটনে চাপুন — <strong>আবার লগইন করতে হবে না</strong>, আপনার সেশন ঠিক আছে,
                  শুধু role-টা বদলাবে।
                </p>
                <button
                  type="button"
                  onClick={() => void runDiagnostic()}
                  disabled={diagnosing}
                  className="btn-ghost mt-1.5 min-h-[38px] w-full !text-[12.5px]"
                >
                  {diagnosing ? "যাচাই হচ্ছে…" : "আবার যাচাই করুন"}
                </button>
                <p className="mt-1.5 text-[10.5px] leading-relaxed">
                  আরও সহজ পথ: রিপোর <span className="font-mono">supabase/sql/MAKE_ADMINS.sql</span> ফাইলটা
                  পুরোটা কপি করে SQL Editor-এ চালান (প্যানেল রিপো-র মধ্যে থাকলে)। ঠিক এই e-mail লিখতে ভুলবেন না।
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        {capsLock && mode !== "forgot" ? (
          <p className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-[11px] font-medium text-[#a35c07]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#a35c07]" />
            Caps Lock চালু আছে — পাসওয়ার্ডে বড় হাতের অক্ষর টাইপ হচ্ছে
          </p>
        ) : null}

        <div className="mt-5 flex flex-col items-center gap-2 text-center text-[11.5px] leading-relaxed text-[#6f7a63]">
          <span className="neu-pill px-2.5 py-0.5 text-[10.5px] font-medium !text-neu-accent-strong">
            <ShieldCheck className="h-3 w-3 text-neu-accent" />
            ২৫৬-বিট SSL এনক্রিপ্টেড নিরাপদ সংযোগ
          </span>
          <p>
            সমস্যা হচ্ছে?{" "}
            <Link href="/contact" className="underline transition hover:text-neu-ink">
              আমাদের জানান
            </Link>{" "}
            — অথবা হটলাইনে কল করুন।
          </p>
        </div>
      </div>
    </div>
  );
}
