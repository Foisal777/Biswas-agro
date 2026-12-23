"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronRight,
  Globe,
  Headset,
  Info,
  Layers,
  LogOut,
  MapPin,
  MessageSquare,
  Newspaper,
  Package,
  Percent,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  User,
  Video,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { useEntitlement } from "@/lib/use-entitlement";
import { nav } from "@/lib/site";
import { hasPanelShortcut, isStaffRole, userPanelLabel } from "@/lib/permissions";
import { useCart } from "@/lib/cart";
import { useLocale } from "@/lib/locale";
import { ADMIN_BASE } from "@/lib/paths";
import { useStoreInfo } from "@/lib/store-info";
import { useToast } from "@/lib/toast";
import { CategoryIcon } from "@/components/icons/category-icon";
import { Logo } from "./icon-logo";
import { SearchBox } from "./shop/search-box";

/* ==========================================================================
   MobileNav — the phone menu
   --------------------------------------------------------------------------   The drawer is the whole site on a phone, so it is organised by what a
   customer actually does, in the order they reach for it:

     account    → signed in: orders / profile · signed out: sign in / sign up
     quick      → cart, track an order, offers, live chat (the four things
                  people open the menu for on a phone)
     ক্যাটাগরি   → accordion, closed by default, 2-column tiles
     কিনুন      → combos, subscriptions, marketplace
     খামার      → live cameras, our farms
     আরও        → blog, about, contact
     footer     → language + call, sticky so it is never scrolled away

   Accessibility: real focus trap (Tab/Shift+Tab stay inside), Escape closes,
   focus returns to the button that opened it, `aria-expanded`/`aria-controls`
   on the accordion, 44 px minimum targets, and `prefers-reduced-motion` kills
   the stagger (globals.css).
   ========================================================================== */

type Cat = { slug: string; name_bn: string; name_en: string; icon: string | null };

type Group = {
  titleBn: string;
  titleEn: string;
  items: { href: string; labelBn: string; labelEn: string; Icon: typeof Layers }[];
};

/** nav → intent groups. Anything unrecognised falls into "আরও". */
const GROUP_OF: Record<string, { Icon: typeof Layers; group: 0 | 1 | 2 }> = {
  "/combos": { Icon: Layers, group: 0 },
  "/subscription": { Icon: CalendarDays, group: 0 },
  "/market": { Icon: Store, group: 0 },
  // "/live" is a dedicated row above the categories (see the body markup);
  // repeating it in the group list would make the drawer look duplicated.
  "/farm": { Icon: MapPin, group: 1 },
  "/blog": { Icon: Newspaper, group: 2 },
  "/about": { Icon: Info, group: 2 },
  "/contact": { Icon: MessageSquare, group: 2 },
};

const GROUPS: Group[] = [
  { titleBn: "কিনুন", titleEn: "Shop", items: [] },
  { titleBn: "খামার", titleEn: "Farms", items: [] },
  { titleBn: "আরও", titleEn: "More", items: [] },
];

for (const item of nav) {
  const meta = GROUP_OF[item.href];
  if (!meta) continue;
  GROUPS[meta.group].items.push({ href: item.href, labelBn: item.labelBn, labelEn: item.labelEn, Icon: meta.Icon });
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

export function MobileNav({
  open,
  onClose,
  onOpenCart,
  categories,
}: {
  open: boolean;
  onClose: () => void;
  /** opens the cart drawer that lives in the header */
  onOpenCart: () => void;
  categories: Cat[];
}) {
  const { t, toggle, locale } = useLocale();
  const { user, signOut } = useAuth();
  const ent = useEntitlement();
  const toast = useToast();
  const router = useRouter();
  const store = useStoreInfo();
  const pathname = usePathname();
  const cart = useCart();
  const [catsOpen, setCatsOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      toast.success(t("লগআউট হয়েছে", "Signed out"));
      onClose();
      router.push("/");
      router.refresh();
    } catch (err) {
      toast.error(t("লগআউট ব্যর্থ", "Sign-out failed"), (err as Error).message);
    } finally {
      setSigningOut(false);
    }
  }

  /* Escape closes; Tab is trapped inside; the page behind is locked. */
  useEffect(() => {
    if (!open) return;

    const panel = panelRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panel) return;

      const nodes = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = Boolean(active && panel.contains(active));

      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    /* keyboard users land inside the panel, and get their place back on close */
    const returnTo = document.activeElement as HTMLElement | null;
    window.setTimeout(() => {
      panel?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }, 60);

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      returnTo?.focus?.();
    };
  }, [open, onClose]);

  /* reset the inner state each time it closes */
  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => {
      setCatsOpen(false);
      setSearching(false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  let step = 0;
  const delay = () => `${110 + step++ * 30}ms`;

  return (
    <div
      className="fixed inset-0 z-[90] lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mob-nav-title"
    >
      <button
        className="mob-scrim absolute inset-0 bg-neu-ink/35"
        onClick={onClose}
        aria-label={t("বন্ধ করুন", "Close menu")}
        tabIndex={-1}
      />

      <aside
        ref={panelRef}
        tabIndex={-1}
        className="mob-drawer absolute inset-y-0 left-0 flex w-[76%] min-w-[256px] max-w-[288px] flex-col overflow-hidden rounded-r-[24px] border-r border-white/80 shadow-neu-lg"
        style={{
          background: "linear-gradient(158deg, #F4F7FB 0%, #E9EEF6 45%, #E3E8F0 100%)",
          paddingTop: "env(safe-area-inset-top)",
        }}
      >
        <div aria-hidden className="pointer-events-none absolute -left-16 -top-20 h-44 w-44 rounded-full bg-neu-accent/10 blur-[60px]" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-px bg-gradient-to-b from-transparent via-white/70 to-transparent"
        />

        {/* ── header ─────────────────────────────────────────────── */}
        <div className="relative flex items-center justify-between gap-2 px-3 pb-1.5 pt-3">
          <div className="flex min-h-[38px] min-w-0 items-center">
            {/* `showText` off: the wordmark is drawn here so the shop name
                follows the admin panel, and the Logo's own link is not nested
                inside another link. */}
            <Logo size={32} href={null} showText={false} />
            <div className="ml-2 min-w-0">
              <h2 id="mob-nav-title" className="truncate text-[13.5px] font-bold leading-tight text-neu-ink">
                {t(store.name, store.name_en)}
              </h2>
              <p className="truncate text-[9.5px] text-neu-faint">
                {t("খামার থেকে আপনার ঘরে", "Farm to family")}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {/* Language sits in the drawer HEADER, beside the close button:
                no scrolling, no accordion, one tap. The sign says which
                language you get, so a customer who cannot read Bangla can
                find "English" immediately. */}
            <button
              onClick={toggle}
              data-no-translate="true"
              className="neu-raised flex h-9 shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] font-bold text-neu-accent-strong transition active:scale-95"
              aria-label={
                locale === "bn"
                  ? "ভাষা পরিবর্তন করুন — English"
                  : "Change language — বাংলা"
              }
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              {/* The word is always visible, even on a 320 px phone: it names
                  the language the tap gives you, so "English" is readable to
                  someone who cannot read the Bangla menu. */}
              <span className="whitespace-nowrap">{locale === "bn" ? "English" : "বাংলা"}</span>
            </button>
            <button
              data-autofocus
              onClick={onClose}
              className="neu-icon-btn h-9 w-9 shrink-0"
              aria-label={t("বন্ধ করুন", "Close menu")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* ── account / sign-in ─────────────────────────────────── */}
        <div className="relative px-3 pb-1.5 pt-0.5">
          {user ? (
            <Link
              href="/account/profile"
              onClick={onClose}
              className={`mob-item flex items-center gap-2.5 rounded-2xl border px-2.5 py-2 shadow-neu-xs transition hover:bg-white active:scale-[0.99] ${
                ent.isPremium
                  ? "border-amber-300/90 bg-gradient-to-r from-amber-50/90 via-white to-yellow-50/60"
                  : "border-white/80 bg-white/70"
              }`}
              style={{ ["--d" as string]: delay() }}
            >
              {user.avatarUrl ? (
                <Image
                  src={user.avatarUrl}
                  alt={user.name ?? ""}
                  width={32}
                  height={32}
                  loading="lazy"
                  unoptimized
                  className={`h-8 w-8 shrink-0 rounded-full object-cover ${
                    ent.isPremium ? "ring-2 ring-amber-400" : ""
                  }`}
                />
              ) : (
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white shadow-neu-accent-sm ${
                    ent.isPremium
                      ? "bg-gradient-to-br from-amber-500 to-amber-700 ring-2 ring-amber-300"
                      : "bg-neu-accent"
                  }`}
                >
                  {(user.name ?? user.email ?? "U").trim().charAt(0).toUpperCase()}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[12.5px] font-semibold text-neu-ink">
                    {user.name ?? t("আমার অ্যাকাউন্ট", "My account")}
                  </span>
                  {ent.isPremium ? (
                    <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900 ring-1 ring-amber-400/50">
                      {t("প্রিমিয়াম", "PRO")}
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-[10px] text-neu-muted">
                  {ent.isPremium
                    ? t("প্রিমিয়াম সদস্য · লাইভ ক্যামেরা চালু", "Premium member · Live cams unlocked")
                    : user.email ?? t("অর্ডার, প্রোফাইল ও ঠিকানা", "Orders, profile & addresses")}
                </span>
              </span>
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${ent.isPremium ? "text-amber-600" : "text-neu-accent"}`} />
            </Link>
          ) : (
            <div className="mob-item grid grid-cols-[1fr_auto] gap-1.5" style={{ ["--d" as string]: delay() }}>
              <Link href="/login" onClick={onClose} className="btn-primary min-h-[40px] px-2.5 text-[12.5px]">
                {t("লগইন করুন", "Sign in")}
              </Link>
              <Link
                href="/login?mode=signup"
                onClick={onClose}
                className="btn-outline min-h-[40px] px-3 text-[12.5px]"
              >
                {t("সাইন আপ", "Sign up")}
              </Link>
            </div>
          )}
        </div>

        {/* ── quick actions ─────────────────────────────────────── */}
        <div className="relative grid grid-cols-4 gap-1 px-3 pb-1.5 pt-0.5">
          <QuickAction
            label={t("কার্ট", "Cart")}
            Icon={ShoppingBag}
            onClick={() => {
              onClose();
              window.setTimeout(onOpenCart, 60);
            }}
            badge={cart.count || undefined}
            delay={delay()}
          />
          <QuickAction label={t("ট্র্যাক", "Track")} href="/track" onNavigate={onClose} Icon={MapPin} delay={delay()} />
          <QuickAction label={t("অফার", "Offers")} href="/offers" onNavigate={onClose} Icon={Percent} delay={delay()} />
          <QuickAction
            label={t("লাইভ চ্যাট", "Live chat")}
            Icon={Headset}
            onClick={() => {
              onClose();
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent("ba:open-live-chat"));
              }, 60);
            }}
            delay={delay()}
          />
        </div>

        {/* ── search ─────────────────────────────────────────────── */}
        <div className="relative px-3 pb-1">
          {searching ? (
            <div className="mob-item">
              <SearchBox autoFocus onSubmitted={onClose} />
            </div>
          ) : (
            <button
              onClick={() => setSearching(true)}
              className="mob-item neu-inset-sm flex h-9 w-full items-center gap-2 rounded-xl px-3 text-left text-[12.5px] text-neu-muted transition hover:text-neu-ink"
              style={{ ["--d" as string]: delay() }}
            >
              <Search className="h-3.5 w-3.5 shrink-0 text-neu-faint" />
              {t("পণ্য খুঁজুন…", "Search products…")}
            </button>
          )}
        </div>

        {/* ── scrollable body ────────────────────────────────────── */}
        <div className="mob-scroll relative flex-1 overflow-y-auto overscroll-contain px-3 pb-5">
          {/* categories accordion */}
          <button
            onClick={() => setCatsOpen((v) => !v)}
            aria-expanded={catsOpen}
            aria-controls="mob-categories"
            className={`mob-item mt-1 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
              catsOpen ? "bg-white/80 shadow-neu-xs" : "hover:bg-white/50"
            }`}
            style={{ ["--d" as string]: delay() }}
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-neu-accent-soft text-neu-accent-strong">
              <ShoppingBag className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-neu-ink">{t("ক্যাটাগরি", "Categories")}</span>
              <span className="block text-[10.5px] text-neu-muted">
                {categories.length > 0
                  ? t(`${categories.length} টি বিভাগ`, `${categories.length} departments`)
                  : t("সব বিভাগ একসাথে", "Browse every department")}
              </span>
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 shrink-0 text-neu-faint transition-transform duration-300 ${catsOpen ? "rotate-90" : ""}`}
            />
          </button>

          <div className="mob-collapse" data-open={catsOpen}>
            <div>
              <div id="mob-categories" className="grid grid-cols-2 gap-1 px-0.5 pb-1.5 pt-1.5">
                {categories.map((c) => (
                  <Link
                    key={c.slug}
                    href={`/categories/${c.slug}`}
                    onClick={onClose}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/70 bg-white/45 px-2 py-1.5 text-[11.5px] text-neu-ink transition hover:border-neu-accent/40 hover:bg-white/80 hover:text-neu-accent-strong active:scale-[0.98]"
                  >
                    <CategoryIcon icon={c.icon} slug={c.slug} className="h-5 w-5 shrink-0 text-neu-accent" />
                    <span className="line-clamp-2 leading-tight">{t(c.name_bn, c.name_en)}</span>
                  </Link>
                ))}
                <Link
                  href="/categories"
                  onClick={onClose}
                  className="col-span-2 mt-0.5 flex min-h-[38px] items-center justify-center gap-1 rounded-xl bg-neu-accent-soft px-2 py-1.5 text-[11.5px] font-semibold text-neu-accent-strong transition hover:bg-neu-accent hover:text-white"
                >
                  {t("সব ক্যাটাগরি দেখুন", "View all categories")}
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>

          {/* Live farms */}
          <Link
            href="/live"
            onClick={onClose}
            aria-current={isActive("/live") ? "page" : undefined}
            className={`mob-item mt-1 flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition active:scale-[0.99] ${
              isActive("/live")
                ? "border-neu-accent/40 bg-neu-accent-soft shadow-neu-xs"
                : "border-white/70 bg-white/60 hover:bg-white"
            }`}
            style={{ ["--d" as string]: delay() }}
          >
            <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-neu-accent-soft text-neu-accent-strong">
              <Video className="h-4 w-4" />
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-neu-ink">
                {t("লাইভ খামার", "Live farms")}
              </span>
              <span className="block truncate text-[10.5px] text-neu-muted">
                {t("ক্যামেরায় সরাসরি দেখুন", "Watch the farms live")}
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neu-faint" />
          </Link>

          {/* grouped links */}
          {GROUPS.filter((g) => g.items.length > 0).map((group) => (
            <section key={group.titleBn} className="mt-2.5">
              <p
                className="mob-item px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-neu-faint"
                style={{ ["--d" as string]: delay() }}
              >
                {t(group.titleBn, group.titleEn)}
              </p>
              <div className="space-y-0.5">
                {group.items.map(({ href, labelBn, labelEn, Icon }) => {
                  const active = isActive(href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={onClose}
                      aria-current={active ? "page" : undefined}
                      className={`mob-item group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition active:scale-[0.99] ${
                        active ? "bg-neu-raised text-neu-accent-strong shadow-neu-xs" : "text-neu-ink/80 hover:bg-white/50 hover:text-neu-ink"
                      }`}
                      style={{ ["--d" as string]: delay() }}
                    >
                      {active ? (
                        <span
                          aria-hidden
                          className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-gradient-to-b from-leaf-300 to-leaf-600"
                        />
                      ) : null}
                      <span
                        className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors ${
                          active
                            ? "bg-neu-accent-soft text-neu-accent-strong"
                            : "bg-white/60 text-neu-accent/70 group-hover:bg-neu-accent-soft group-hover:text-neu-accent-strong"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{t(labelBn, labelEn)}</span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neu-faint transition-transform duration-300 group-hover:translate-x-0.5 group-hover:text-neu-accent" />
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}

          {/* signed-in shortcuts */}
          {user ? (
            <section className="mt-2.5">
              <p
                className="mob-item px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-neu-faint"
                style={{ ["--d" as string]: delay() }}
              >
                {t("আমার অ্যাকাউন্ট", "My account")}
              </p>
              <div className="space-y-0.5">
                {user.isSeller || user.role === "seller" ? (
                  <AccountLink
                    href="/seller"
                    onNavigate={onClose}
                    Icon={Store}
                    label={t("সেলার ড্যাশবোর্ড", "Seller dashboard")}
                    delay={delay()}
                  />
                ) : null}
                <AccountLink
                  href="/account/orders"
                  onNavigate={onClose}
                  Icon={Package}
                  label={t("আমার অর্ডার", "My orders")}
                  delay={delay()}
                />
                <AccountLink
                  href="/account/wishlist"
                  onNavigate={onClose}
                  Icon={User}
                  label={t("উইশলিস্ট", "Wishlist")}
                  delay={delay()}
                />
                {isStaffRole(user.role, user.customRole) &&
                (user.canAccessPanel ?? hasPanelShortcut(user.role, user.customRole)) ? (
                  (() => {
                    const panel = userPanelLabel(user);
                    return (
                      <AccountLink
                        href={ADMIN_BASE}
                        onNavigate={onClose}
                        Icon={ShieldCheck}
                        label={t(panel.bn, panel.en)}
                        delay={delay()}
                      />
                    );
                  })()
                ) : null}
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  className="mob-item flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium text-[#c0392b] transition hover:bg-red-500/10 disabled:opacity-60"
                  style={{ ["--d" as string]: delay() }}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-red-500/10 text-[#c0392b]">
                    <LogOut className="h-4 w-4" />
                  </span>
                  <span className="flex-1 truncate">
                    {signingOut ? t("বের হচ্ছে…", "Signing out…") : t("লগআউট", "Log out")}
                  </span>
                </button>
              </div>
            </section>
          ) : null}

          <p
            className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] text-neu-faint"
            style={{ paddingBottom: "max(1.1rem, env(safe-area-inset-bottom))" }}
          >
            <Headset className="h-3.5 w-3.5" />
            {t(store.hours_bn, store.hours_en)}
          </p>
        </div>

        {/* No sticky footer: the phone number and the language switch left it
            (language now lives in the header, the number in the site's own call
            button), and a card holding nothing but the opening hours would eat
            ~70 px of a phone screen forever. The hours scroll with the list. */}
      </aside>
    </div>
  );
}

/* ---- the four tiles under the account row ------------------------------ */
function QuickAction({
  label,
  Icon,
  href,
  external,
  onClick,
  onNavigate,
  badge,
  delay,
}: {
  label: string;
  Icon: typeof ShoppingBag;
  href?: string;
  external?: boolean;
  onClick?: () => void;
  onNavigate?: () => void;
  badge?: number;
  delay: string;
}) {
  const className =
    "mob-item relative flex flex-col items-center gap-1 rounded-xl border border-white/80 bg-white/60 px-0.5 py-1.5 text-[10px] font-medium text-neu-ink shadow-neu-xs transition hover:bg-white active:scale-[0.97]";

  const body = (
    <>
      <span className="relative grid h-8 w-8 place-items-center rounded-lg bg-neu-accent-soft text-neu-accent-strong">
        <Icon className="h-4 w-4" />
        {badge ? (
          <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-neu-ink px-1 text-[9px] font-bold leading-none text-white">
            {badge}
          </span>
        ) : null}
      </span>
      <span className="w-full truncate text-center leading-tight">{label}</span>
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        onClick={onNavigate}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        className={className}
        style={{ ["--d" as string]: delay }}
      >
        {body}
      </Link>
    );
  }

  return (
    <button onClick={onClick} className={className} style={{ ["--d" as string]: delay }}>
      {body}
    </button>
  );
}

function AccountLink({
  href,
  onNavigate,
  Icon,
  label,
  delay,
}: {
  href: string;
  onNavigate: () => void;
  Icon: typeof Package;
  label: string;
  delay: string;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className="mob-item flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium text-neu-ink/80 transition hover:bg-white/50 hover:text-neu-ink"
      style={{ ["--d" as string]: delay }}
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/60 text-neu-accent">
        <Icon className="h-4 w-4" />
      </span>
      <span className="flex-1 truncate">{label}</span>
      <ChevronRight className="h-3.5 w-3.5 text-neu-faint" />
    </Link>
  );
}
