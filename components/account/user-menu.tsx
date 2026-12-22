"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Award,
  Bell,
  Layers,
  LogOut,
  Package,
  Settings,
  ShieldCheck,
  Store,
  User as UserIcon,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { useEntitlement } from "@/lib/use-entitlement";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { ADMIN_BASE } from "@/lib/paths";
import { hasPanelShortcut, isStaffRole, userPanelLabel } from "@/lib/permissions";

/* ==========================================================================
   UserMenu — the header avatar dropdown
   --------------------------------------------------------------------------
   Logged out → "লগইন / সাইন আপ"
   Logged in  → avatar + the six destinations from the brief + log out

   The identity comes from AuthProvider (Supabase session), so signing in or
   out updates this instantly without a reload. The admin panel link exists
   only in the menu of a signed-in admin — customers never see it, so the panel
   is still not advertised anywhere public.
   ========================================================================== */

export type HeaderUser = {
  name: string | null;
  role?: string;
  avatar?: string | null;
  premium?: boolean;
};

const ITEMS = [
  { href: "/account/profile", labelBn: "আমার প্রোফাইল", labelEn: "My profile", Icon: UserIcon },
  { href: "/account/orders", labelBn: "আমার অর্ডার", labelEn: "My orders", Icon: Package },
  { href: "/account/combos", labelBn: "আমার কম্বো", labelEn: "My combos", Icon: Layers },
  { href: "/account/premium", labelBn: "প্রিমিয়াম স্ট্যাটাস", labelEn: "Premium status", Icon: Award },
  { href: "/account/notifications", labelBn: "নোটিফিকেশন", labelEn: "Notifications", Icon: Bell },
  { href: "/account/security", labelBn: "সেটিংস", labelEn: "Settings", Icon: Settings },
] as const;

export function UserMenu({ premium = false }: { premium?: boolean }) {
  const { t } = useLocale();
  const toast = useToast();
  const router = useRouter();
  const { user, loading, signOut } = useAuth();
  const ent = useEntitlement();
  const isPremium = premium || ent.isPremium;
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      toast.success(t("লগআউট হয়েছে", "Signed out"));
      setOpen(false);
      router.push("/");
      router.refresh();
    } catch (err) {
      toast.error(t("লগআউট ব্যর্থ", "Sign-out failed"), (err as Error).message);
    } finally {
      setSigningOut(false);
    }
  }

  /* --------------------------------------------------------- logged out */
  if (!user) {
    return (
      <Link
        href="/login"
        aria-label={t("লগইন / সাইন আপ", "Login / Sign up")}
        /* Phones: a 40px person icon only — the header wordmark needs the room
           the "লগইন" label took (360px phones were truncating it). sm+: pill. */
        className="neu-pill h-10 w-10 min-h-[40px] shrink-0 justify-center px-0 text-[12px] font-semibold text-neu-ink sm:h-auto sm:w-auto sm:px-3.5 sm:py-2"
      >
        <UserIcon className="h-4 w-4" />
        <span className="hidden sm:inline">{t("লগইন / সাইন আপ", "Login / Sign up")}</span>
        {loading ? <span className="sr-only">{t("লোড হচ্ছে", "Loading")}</span> : null}
      </Link>
    );
  }

  /* ---------------------------------------------------------- logged in */
  const initial = (user.name ?? user.email ?? "U").trim().charAt(0).toUpperCase();
  const showPanel =
    isStaffRole(user.role, user.customRole) &&
    (user.canAccessPanel ?? hasPanelShortcut(user.role, user.customRole));
  const panel = showPanel ? userPanelLabel(user) : null;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={`relative grid h-10 w-10 place-items-center rounded-full transition ${
          isPremium
            ? "ring-2 ring-amber-400 shadow-[0_0_0_3px_rgba(245,158,11,0.18)]"
            : "hover:ring-2 hover:ring-neu-accent/40"
        }`}
        aria-label={t("অ্যাকাউন্ট মেনু", "Account menu")}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        {user.avatarUrl ? (
          <Image
            src={user.avatarUrl}
            alt={user.name ?? ""}
            width={40}
            height={40}
            className="h-10 w-10 rounded-full object-cover"
            unoptimized
          />
        ) : (
          <span
            className={`grid h-10 w-10 place-items-center rounded-full text-[13px] font-bold text-white shadow-neu-accent-sm ${
              isPremium
                ? "bg-gradient-to-br from-amber-500 to-amber-700"
                : "bg-gradient-to-br from-leaf-400 to-leaf-600"
            }`}
          >
            {initial}
          </span>
        )}
        {isPremium ? (
          <span
            className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-gradient-to-br from-amber-400 to-amber-600 text-white ring-2 ring-white"
            aria-label={t("প্রিমিয়াম সদস্য", "Premium member")}
          >
            <Award className="h-2.5 w-2.5" strokeWidth={2.25} aria-hidden />
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="menu"
          className={`absolute right-0 top-[52px] z-[70] w-60 overflow-hidden rounded-3xl border bg-neu-surface p-1.5 shadow-neu-lg animate-fade-up ${
            isPremium ? "border-amber-300/80" : "border-white/85"
          }`}
        >
          <div
            className={`rounded-2xl border-b px-3 py-3 ${
              isPremium
                ? "border-amber-200/70 bg-gradient-to-r from-amber-50 via-yellow-50/70 to-amber-50/60"
                : "border-neu-line/50"
            }`}
          >
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[13px] font-semibold">{user.name ?? t("গ্রাহক", "Customer")}</p>
              {isPremium ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-900 ring-1 ring-amber-400/50">
                  <Award className="h-2.5 w-2.5 text-amber-600" aria-hidden />
                  {t("প্রিমিয়াম", "PRO")}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-neu-muted">
              {user.email ??
                (isPremium ? t("প্রিমিয়াম সদস্য", "Premium member") : t("গ্রাহক", "Customer"))}
            </p>
          </div>

          <div className="py-1">
            {/* A seller's own dashboard — without this row the only way in was
                typing /seller, which is why sellers reported "can't find my page". */}
            {user.isSeller || user.role === "seller" ? (
              <Link
                href="/seller"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex min-h-[38px] items-center gap-2.5 rounded-2xl px-3 py-2 text-[12.5px] font-semibold text-neu-accent-strong transition hover:bg-neu-accent-soft/70"
              >
                <Store className="h-3.5 w-3.5" />
                {t("সেলার ড্যাশবোর্ড", "Seller dashboard")}
              </Link>
            ) : null}
            {ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex min-h-[38px] items-center gap-2.5 rounded-2xl px-3 py-2 text-[12.5px] text-neu-ink/75 transition hover:bg-white/70 hover:text-neu-ink"
              >
                <item.Icon className="h-3.5 w-3.5 text-neu-faint" />
                {t(item.labelBn, item.labelEn)}
              </Link>
            ))}
          </div>

          {/* Team-only shortcut — named for the signed-in role / custom designation
              (অ্যাডমিন প্যানেল, ম্যানেজার প্যানেল, স্টাফ প্যানেল, ডেলিভারি ম্যান প্যানেল, …).
              Ordinary customers never see this row, so the panel URL stays private. */}
          {panel ? (
            <div className="border-t border-neu-line/50 py-1">
              <Link
                href={ADMIN_BASE}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex min-h-[38px] items-center gap-2.5 rounded-2xl px-3 py-2 text-[12.5px] font-semibold text-neu-accent-strong transition hover:bg-neu-accent-soft/70"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {t(panel.bn, panel.en)}
              </Link>
            </div>
          ) : null}

          <div className="border-t border-neu-line/50 py-1">
            <button
              role="menuitem"
              onClick={handleSignOut}
              disabled={signingOut}
              className="flex min-h-[38px] w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-[12.5px] text-[#c0392b] transition hover:bg-red-500/10 disabled:opacity-60"
            >
              <LogOut className="h-3.5 w-3.5" />
              {signingOut ? t("বের হচ্ছে…", "Signing out…") : t("লগআউট", "Log out")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
