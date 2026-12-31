"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  Phone,
  Unlink,
} from "lucide-react";
import { createClient, supabaseConfigured } from "@/lib/supabase/client";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { prettyPhone } from "@/lib/phone-account";
import {
  LINK_ERROR_MESSAGES,
  isRealEmail,
  type IdentitySummary,
} from "@/lib/account-identities";

/* ==========================================================================
   LinkedAccountsCard — link Google, Email & Phone to an existing account
   --------------------------------------------------------------------------
   Lives inside /account/profile so any user (whether signed up via Google,
   email, or mobile number) can attach the other login methods from one place.
   ========================================================================== */

export function LinkedAccountsCard({
  onPhoneSynced,
  onHasPasswordChange,
}: {
  onPhoneSynced?: (phone: string) => void;
  onHasPasswordChange?: (hasPassword: boolean) => void;
}) {
  const { t } = useLocale();
  const toast = useToast();
  const router = useRouter();

  const [summary, setSummary] = useState<IdentitySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");

  const [editingEmail, setEditingEmail] = useState(false);
  const [emailInput, setEmailInput] = useState("");

  const [settingPassword, setSettingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const applySummary = useCallback(
    (next: IdentitySummary) => {
      setSummary(next);
      onHasPasswordChange?.(next.hasPassword);
    },
    [onHasPasswordChange]
  );

  const fetchSummary = useCallback(async () => {
    try {
      const res = await fetch("/api/account/identities", { cache: "no-store" });
      const json = (await res.json()) as { ok?: boolean; data?: IdentitySummary };
      if (res.ok && json.ok && json.data) {
        applySummary(json.data);
        setPhoneInput(json.data.phone ?? "");
      }
    } catch {
      /* keep silent offline */
    } finally {
      setLoading(false);
    }
  }, [applySummary]);

  /* Load identities & handle return query params from /auth/callback */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linked = params.get("linked");
    const linkError = params.get("linkError");

    if (linked === "google") {
      params.delete("linked");
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState({}, "", cleanUrl);
      (async () => {
        try {
          const res = await fetch("/api/account/identities", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "sync_google_profile" }),
          });
          const json = (await res.json()) as { ok?: boolean; data?: IdentitySummary };
          if (res.ok && json.ok && json.data) applySummary(json.data);
        } finally {
          setLoading(false);
        }
        toast.success(
          t("Google অ্যাকাউন্ট যুক্ত হয়েছে", "Google account linked"),
          t("এখন Google দিয়েও লগইন করতে পারবেন।", "You can now sign in with Google too.")
        );
        router.refresh();
      })();
      return;
    }

    if (linked === "email") {
      params.delete("linked");
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState({}, "", cleanUrl);
      toast.success(t("ইমেইল আপডেট হয়েছে", "Email updated"));
    } else if (linkError) {
      params.delete("linkError");
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState({}, "", cleanUrl);
      toast.error(
        t("যুক্ত করা যায়নি", "Could not link"),
        LINK_ERROR_MESSAGES[linkError] ?? LINK_ERROR_MESSAGES.link_failed
      );
    }

    void fetchSummary();
  }, [applySummary, fetchSummary, router, t, toast]);

  async function linkGoogle() {
    if (!supabaseConfigured) {
      toast.error(t("সার্ভার কনফিগারেশন নেই", "Supabase not configured"));
      return;
    }
    setBusy("google-link");
    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(
        "/account/profile?linked=google"
      )}`;
      const { error } = await supabase.auth.linkIdentity({
        provider: "google",
        options: { redirectTo },
      });
      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes("manual linking")) {
          toast.error(
            t("লিঙ্কিং চালু নেই", "Manual linking disabled"),
            LINK_ERROR_MESSAGES.manual_linking_disabled
          );
        } else if (msg.includes("already")) {
          toast.error(t("ইতিমধ্যে যুক্ত", "Already linked"), LINK_ERROR_MESSAGES.already_linked);
        } else {
          toast.error(t("Google যুক্ত করা যায়নি", "Could not link Google"), error.message);
        }
      }
    } catch (err) {
      toast.error(t("ব্যর্থ", "Failed"), (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function unlinkGoogle() {
    if (!summary?.google.identityId || !summary.canUnlinkGoogle) return;
    setBusy("google-unlink");
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const target = user?.identities?.find(
        (i) => i.provider === "google" || i.identity_id === summary.google.identityId
      );
      if (!target) throw new Error("Google আইডেন্টিটি পাওয়া যায়নি");
      const { error } = await supabase.auth.unlinkIdentity(target);
      if (error) throw error;
      toast.success(t("Google সংযোগ সরানো হয়েছে", "Google unlinked"));
      await fetchSummary();
      router.refresh();
    } catch (err) {
      toast.error(t("সরানো যায়নি", "Could not unlink"), (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function savePhone(e: React.FormEvent) {
    e.preventDefault();
    setBusy("phone-save");
    try {
      const res = await fetch("/api/account/identities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_phone", phone: phoneInput }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: IdentitySummary;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(t("নম্বর যুক্ত করা যায়নি", "Could not save phone"), json.message);
        return;
      }
      applySummary(json.data);
      setEditingPhone(false);
      onPhoneSynced?.(json.data.phone ?? "");
      toast.success(
        t("মোবাইল নম্বর যুক্ত হয়েছে", "Phone number linked"),
        t(
          "পাসওয়ার্ড সেট থাকলে এই নম্বর দিয়েও লগইন করতে পারবেন।",
          "You can also sign in using this number and your password."
        )
      );
      router.refresh();
    } catch {
      toast.error(t("নেটওয়ার্ক সমস্যা", "Network error"));
    } finally {
      setBusy(null);
    }
  }

  async function removePhone() {
    setBusy("phone-remove");
    try {
      const res = await fetch("/api/account/identities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove_phone" }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: IdentitySummary;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(t("নম্বর সরানো যায়নি", "Could not remove phone"), json.message);
        return;
      }
      applySummary(json.data);
      setPhoneInput("");
      onPhoneSynced?.("");
      toast.success(t("মোবাইল নম্বর সরানো হয়েছে", "Phone removed"));
      router.refresh();
    } catch {
      toast.error(t("নেটওয়ার্ক সমস্যা", "Network error"));
    } finally {
      setBusy(null);
    }
  }

  async function updateEmail(e: React.FormEvent) {
    e.preventDefault();
    const clean = emailInput.trim().toLowerCase();
    if (!isRealEmail(clean)) {
      toast.error(t("সঠিক ইমেইল দিন", "Enter a valid email"));
      return;
    }
    setBusy("email-save");
    try {
      const supabase = createClient();
      const emailRedirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(
        "/account/profile?linked=email"
      )}`;
      const { error } = await supabase.auth.updateUser({ email: clean }, { emailRedirectTo });
      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes("already") || msg.includes("registered")) {
          toast.error(
            t("ইমেইল ব্যবহৃত", "Email already in use"),
            t(
              "এই ইমেইলটি অন্য একটি অ্যাকাউন্টের সাথে যুক্ত আছে।",
              "This email is already registered to another account."
            )
          );
          return;
        }
        toast.error(t("ইমেইল আপডেট হয়নি", "Email update failed"), error.message);
        return;
      }
      setEditingEmail(false);
      setEmailInput("");
      toast.success(
        t("ভেরিফিকেশন লিঙ্ক পাঠানো হয়েছে", "Verification email sent"),
        t(
          "ইনবক্সের লিঙ্কে ক্লিক করলে নতুন ইমেইল যুক্ত হবে।",
          "Click the link in your inbox to confirm this email."
        )
      );
      await fetchSummary();
    } catch (err) {
      toast.error(t("ব্যর্থ", "Failed"), (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function createFirstPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error(t("পাসওয়ার্ড কমপক্ষে ৮ অক্ষর দিন", "Password must be at least 8 characters"));
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(t("দুটি পাসওয়ার্ড মেলেনি", "Passwords do not match"));
      return;
    }
    setBusy("password-set");
    try {
      /* Server route: it allows a first password only when the account has
         none yet (or after /auth/callback replaced a pre-registered one), and
         signs out every other session afterwards. */
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPassword }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!res.ok || !json?.ok) {
        toast.error(t("পাসওয়ার্ড সেট হয়নি", "Could not set password"), json?.message);
        return;
      }
      setSettingPassword(false);
      setNewPassword("");
      setConfirmPassword("");
      toast.success(
        t("পাসওয়ার্ড সেট হয়েছে", "Password set"),
        t(
          "এখন ইমেইল বা যুক্ত মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।",
          "You can now sign in with your email or phone number and password."
        )
      );
      await fetchSummary();
    } catch (err) {
      toast.error(t("ব্যর্থ", "Failed"), (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card space-y-3 p-4 sm:p-5">
      <div>
        <h3 className="flex items-center gap-1.5 text-[13.5px] font-bold">
          <Link2 className="h-4 w-4 text-leaf-600" aria-hidden />
          <span>{t("লগইন মাধ্যম ও যুক্ত অ্যাকাউন্ট", "Linked Login Methods")}</span>
        </h3>
        <p className="mt-0.5 text-[11.5px] text-sand-100/60">
          {t(
            "একই অ্যাকাউন্টে Google, ইমেইল এবং মোবাইল নম্বর যুক্ত করুন — যেকোনো একটি দিয়ে লগইন করতে পারবেন।",
            "Connect Google, email, and mobile number to sign in to this same account any way you prefer."
          )}
        </p>
      </div>

      {loading || !summary ? (
        <div className="flex items-center gap-2 py-3 text-[12px] text-sand-100/60">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          <span>{t("লোড হচ্ছে…", "Loading…")}</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* 1. Google */}
          <div className="rounded-xl border border-neu-line/70 bg-white/55 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-[13px] font-bold text-sand-100 shadow-sm ring-1 ring-black/10">
                  G
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                    <span>Google</span>
                    {summary.google.linked ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-leaf-600/15 px-2 py-0.5 text-[10px] font-semibold text-leaf-800">
                        <CheckCircle2 className="h-2.5 w-2.5" aria-hidden />
                        {t("যুক্ত", "Linked")}
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-[11px] text-sand-100/60">
                    {summary.google.linked
                      ? summary.google.email ?? t("Google অ্যাকাউন্ট সংযুক্ত", "Google account connected")
                      : t("এক ক্লিকে লগইন করার জন্য যুক্ত করুন", "Link for one-tap Google sign-in")}
                  </p>
                </div>
              </div>

              {summary.google.linked ? (
                <button
                  type="button"
                  disabled={!summary.canUnlinkGoogle || busy === "google-unlink"}
                  onClick={unlinkGoogle}
                  title={
                    summary.canUnlinkGoogle
                      ? undefined
                      : t("আগে অন্য একটি লগইন মাধ্যম যুক্ত করুন", "Add another sign-in method first")
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-red-500/25 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-red-500/20 disabled:opacity-45"
                >
                  {busy === "google-unlink" ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                  ) : (
                    <Unlink className="h-3 w-3" aria-hidden />
                  )}
                  {t("সরান", "Unlink")}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy === "google-link"}
                  onClick={linkGoogle}
                  className="btn-primary btn-sm"
                >
                  {busy === "google-link" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : null}
                  {t("Google যুক্ত করুন", "Link Google")}
                </button>
              )}
            </div>
          </div>

          {/* 2. Email */}
          <div className="rounded-xl border border-neu-line/70 bg-white/55 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-leaf-600/15 text-leaf-700">
                  <Mail className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                    <span>{t("ইমেইল", "Email")}</span>
                    {summary.email && summary.emailConfirmed ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-leaf-600/15 px-2 py-0.5 text-[10px] font-semibold text-leaf-800">
                        <CheckCircle2 className="h-2.5 w-2.5" aria-hidden />
                        {t("ভেরিফাইড", "Verified")}
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-[11px] text-sand-100/60">
                    {summary.email ?? t("কোনো রিয়েল ইমেইল যুক্ত নেই", "No email address linked yet")}
                  </p>
                </div>
              </div>

              {!summary.isPhoneSyntheticEmail ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingEmail((v) => !v);
                    setEmailInput("");
                  }}
                  className="btn-ghost btn-sm"
                >
                  {editingEmail
                    ? t("বাতিল", "Cancel")
                    : summary.email
                      ? t("পরিবর্তন", "Change")
                      : t("যোগ করুন", "Add")}
                </button>
              ) : null}
            </div>

            {summary.pendingEmail ? (
              <p className="mt-2 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800">
                {t(
                  `ভেরিফিকেশন বাকি: ${summary.pendingEmail} — ইনবক্সের লিঙ্কে ক্লিক করুন।`,
                  `Pending verification: ${summary.pendingEmail} — click the link in your inbox.`
                )}
              </p>
            ) : null}

            {summary.isPhoneSyntheticEmail && !summary.google.linked ? (
              <p className="mt-2 text-[10.5px] leading-relaxed text-sand-100/60">
                {t(
                  "মোবাইল দিয়ে খোলা অ্যাকাউন্টে রিয়েল Gmail যুক্ত করতে উপরের 'Google যুক্ত করুন' বাটনে চাপুন — তাৎক্ষণিকভাবে ভেরিফাই হয়ে যুক্ত হবে।",
                  "To attach a verified Gmail to this mobile account, click 'Link Google' above."
                )}
              </p>
            ) : null}

            {editingEmail && !summary.isPhoneSyntheticEmail ? (
              <form onSubmit={updateEmail} className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="name@example.com"
                  className="input flex-1 py-2 text-[12.5px]"
                />
                <button type="submit" disabled={busy === "email-save"} className="btn-primary btn-sm shrink-0">
                  {busy === "email-save" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : null}
                  {t("লিঙ্ক পাঠান", "Send link")}
                </button>
              </form>
            ) : null}
          </div>

          {/* 3. Phone number */}
          <div className="rounded-xl border border-neu-line/70 bg-white/55 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-leaf-600/15 text-leaf-700">
                  <Phone className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                    <span>{t("মোবাইল নম্বর", "Mobile Number")}</span>
                    {summary.phone ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-leaf-600/15 px-2 py-0.5 text-[10px] font-semibold text-leaf-800">
                        <CheckCircle2 className="h-2.5 w-2.5" aria-hidden />
                        {t("যুক্ত", "Linked")}
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-[11px] text-sand-100/60">
                    {summary.phone
                      ? prettyPhone(summary.phone)
                      : t("লগইন ও অর্ডার আপডেটের জন্য যোগ করুন", "Add for login and order updates")}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPhone((v) => !v);
                    setPhoneInput(summary.phone ?? "");
                  }}
                  className="btn-ghost btn-sm"
                >
                  {editingPhone
                    ? t("বাতিল", "Cancel")
                    : summary.phone
                      ? t("পরিবর্তন", "Change")
                      : t("যোগ করুন", "Add")}
                </button>
                {summary.canRemovePhone ? (
                  <button
                    type="button"
                    disabled={busy === "phone-remove"}
                    onClick={removePhone}
                    className="rounded-lg border border-red-500/25 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-red-500/20 disabled:opacity-45"
                  >
                    {busy === "phone-remove" ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                    ) : (
                      t("সরান", "Remove")
                    )}
                  </button>
                ) : null}
              </div>
            </div>

            {editingPhone ? (
              <form onSubmit={savePhone} className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="01712345678"
                  className="input flex-1 py-2 text-[12.5px]"
                />
                <button type="submit" disabled={busy === "phone-save"} className="btn-primary btn-sm shrink-0">
                  {busy === "phone-save" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : null}
                  {t("সংরক্ষণ", "Save")}
                </button>
              </form>
            ) : null}
          </div>

          {/* 4. Optional first-password setup for Google-only users */}
          {!summary.hasPassword ? (
            <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <KeyRound className="h-4 w-4 shrink-0 text-amber-700" aria-hidden />
                  <p className="text-[11.5px] text-amber-900">
                    {t(
                      "ইমেইল বা মোবাইল নম্বর দিয়ে লগইন করতে একটি পাসওয়ার্ড সেট করুন।",
                      "Set a password to sign in with your email or mobile number too."
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingPassword((v) => !v)}
                  className="btn-ghost btn-sm shrink-0"
                >
                  {settingPassword ? t("বাতিল", "Cancel") : t("পাসওয়ার্ড সেট", "Set password")}
                </button>
              </div>
              {settingPassword ? (
                <form onSubmit={createFirstPassword} className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={t("নতুন পাসওয়ার্ড (৮+ অক্ষর)", "New password (8+ chars)")}
                    className="input py-2 text-[12.5px]"
                    autoComplete="new-password"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t("পাসওয়ার্ড আবার লিখুন", "Confirm password")}
                    className="input py-2 text-[12.5px]"
                    autoComplete="new-password"
                  />
                  <button
                    type="submit"
                    disabled={busy === "password-set"}
                    className="btn-primary btn-sm sm:col-span-2"
                  >
                    {busy === "password-set" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : null}
                    {t("পাসওয়ার্ড সংরক্ষণ করুন", "Save password")}
                  </button>
                </form>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
