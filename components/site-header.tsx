"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Globe,
  Heart,
  Menu,
  Search,
  ShoppingBag,
} from "lucide-react";
import { CategoryIcon } from "@/components/icons/category-icon";
import { useCart } from "@/lib/cart";
import { isChunkLoadError, recoverFromStaleChunks } from "@/lib/chunk-recovery";
import { money, toBn } from "@/lib/format";
import { useLocale } from "@/lib/locale";
import { nav } from "@/lib/site";
import { UserMenu } from "./account/user-menu";
import { UserNotificationBell } from "./shop/user-notification-bell";
import { SearchBox } from "./shop/search-box";

function retryChunk<T>(loader: () => Promise<T>): Promise<T> {
  return loader().catch((err) => {
    if (isChunkLoadError(err)) void recoverFromStaleChunks();
    throw err;
  });
}

/* Drawers stay off the initial layout JS bundle until first open. */
const CartDrawer = dynamic(() => retryChunk(() => import("./cart-drawer").then((m) => m.CartDrawer)), {
  ssr: false,
});
const MobileNav = dynamic(() => retryChunk(() => import("./mobile-nav").then((m) => m.MobileNav)), {
  ssr: false,
});

type Cat = { slug: string; name_bn: string; name_en: string; icon: string | null };

export function SiteHeader({
  categories,
  user,
}: {
  categories: Cat[];
  user: { name: string | null; role?: string; avatar?: string | null; premium?: boolean } | null;
}) {
  const { t, toggle, locale } = useLocale();
  const cart = useCart();
  const pathname = usePathname();

  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);

  /* Cart-add / remove celebration: hop + lime glow (+N) or dip + coral glow (−N).
     Initialized only once localStorage hydrates (`cart.ready`) so page load
     never triggers a false hop or adds any paint cost to Speed Index. */
  const prevCartCountRef = useRef<number | null>(null);
  const [cartBurst, setCartBurst] = useState<{
    key: number;
    delta: number;
    mode: "add" | "remove";
    active: boolean;
  }>({
    key: 0,
    delta: 0,
    mode: "add",
    active: false,
  });

  useEffect(() => {
    if (!cart.ready) return;
    if (prevCartCountRef.current === null) {
      prevCartCountRef.current = cart.count;
      return;
    }
    const diff = cart.count - prevCartCountRef.current;
    prevCartCountRef.current = cart.count;
    if (diff === 0) return;

    setCartBurst((prev) => ({
      key: prev.key + 1,
      delta: Math.abs(diff),
      mode: diff > 0 ? "add" : "remove",
      active: true,
    }));
    const timer = window.setTimeout(() => {
      setCartBurst((prev) => ({ ...prev, active: false }));
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [cart.count, cart.ready]);

  useEffect(() => {
    setMenuOpen(false);
    setCatOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  return (
    <>
      {/* ── Header — flat, hairline-bordered. It used to be a floating
             neumorphic pill with a rounded-2xl border and a two-layer
             shadow, which read as a "frame" pasted over every page. The bar is
             now just the page's top edge: solid backdrop, one hairline, no
             radius, no shadow. Same sticky behaviour, so nothing moves. */}
      <header
        className="sticky top-0 z-50 border-b border-forest-900/10 bg-[#faf6ec]/95 shadow-[0_1px_0_rgba(196,99,63,0.25)]"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="container-x">
          <div className="flex h-[62px] items-center gap-1.5 px-0 min-[400px]:gap-2 sm:h-[66px] sm:gap-3">
            {/* Mobile menu button */}
            <button
              onClick={() => setMenuOpen(true)}
              className="neu-icon-btn h-11 w-11 shrink-0 lg:hidden"
              aria-label={t("মেনু খুলুন", "Open menu")}
              aria-expanded={menuOpen}
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Wordmark instead of the emblem + wordmark lockup. The emblem is a
                detailed illustration; at 44 px beside a busy nav it competed
                with the category chips and read as a sticker rather than a
                brand mark. Type scales cleanly from 320 px up and needs no
                image request on the LCP path. */}
            <Link
              href="/"
              className="min-w-0 shrink rounded-lg px-1 py-1 transition-colors hover:text-neu-accent-strong"
            >
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate text-[17px] font-extrabold leading-none tracking-tight text-forest-900 sm:text-[19px]">
                  {locale === "en" ? (
                    <>
                      Biswas <span className="text-forest-700">Agro</span>
                    </>
                  ) : (
                    <>
                      বিশ্বাস <span className="text-forest-700">এগ্রো</span>
                    </>
                  )}
                  <span className="ml-1 inline-block h-2 w-2 rounded-full bg-limeleaf align-middle" aria-hidden />
                </span>
                {locale === "bn" ? (
                  <span className="hidden text-[10px] font-bold uppercase tracking-[0.18em] text-neu-muted sm:inline">
                    Bishwas Agro
                  </span>
                ) : null}
                <span className="sr-only"> — {t("হোম", "Home")}</span>
              </span>
            </Link>

            {/* Social icons live in the footer only (owner request) — the
                header stays for shopping: nav, search, account, cart. */}

            {/* Desktop nav */}
            <nav className="ml-1 hidden items-center gap-0.5 lg:flex" aria-label={t("প্রধান মেনু", "Main navigation")}>
              <div className="relative">
                <button
                  onClick={() => setCatOpen((v) => !v)}
                  onBlur={() => window.setTimeout(() => setCatOpen(false), 150)}
                  className="flex items-center gap-1 rounded-full px-3.5 py-2 text-[13.5px] font-medium text-neu-muted transition hover:text-neu-ink"
                  aria-expanded={catOpen}
                >
                  {t("ক্যাটাগরি", "Categories")}
                  <ChevronDown className={`h-3.5 w-3.5 transition ${catOpen ? "rotate-180" : ""}`} />
                </button>
                {catOpen ? (
                  <div className="absolute left-0 top-full z-50 mt-3 grid w-[520px] grid-cols-2 gap-0.5 rounded-2xl border border-white/80 bg-neu-surface p-2 shadow-neu animate-pop">
                    {categories.map((c) => (
                      <Link
                        key={c.slug}
                        href={`/categories/${c.slug}`}
                        className="flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-[13px] text-neu-ink transition hover:bg-white/70 hover:text-neu-accent-strong"
                      >
                        <CategoryIcon icon={c.icon} slug={c.slug} className="h-5 w-5 shrink-0 text-neu-accent" />
                        <span className="font-medium">{t(c.name_bn, c.name_en)}</span>
                      </Link>
                    ))}
                    <Link
                      href="/categories"
                      className="col-span-2 mt-1 rounded-2xl bg-neu-accent-soft px-3 py-2.5 text-center text-[12.5px] font-semibold text-neu-accent-strong transition hover:bg-neu-accent hover:text-white"
                    >
                      {t("সব ক্যাটাগরি দেখুন →", "View all categories →")}
                    </Link>
                  </div>
                ) : null}
              </div>

                          {/* The dropdown above IS the category entry — nav also lists
                /categories first, which showed ক্যাটাগরি twice on desktop. */}
              {nav.filter((item) => item.href !== "/categories").slice(0, 5).map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-full px-3.5 py-2 text-[13.5px] font-medium transition ${
                      active
                        ? "bg-forest-900 text-white shadow-sm"
                        : "text-neu-muted hover:bg-white/70 hover:text-forest-900"
                    }`}
                  >
                    {t(item.labelBn, item.labelEn)}
                  </Link>
                );
              })}
            </nav>

            {/* Desktop search — with live suggestions (see components/shop/search-box) */}
            <div className="ml-auto hidden min-w-0 max-w-sm flex-1 xl:block">
              <SearchBox />
            </div>

            {/* Actions */}
            <div className="ml-auto flex shrink-0 items-center gap-1 xl:ml-0">
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                className="neu-icon-btn h-11 w-11 lg:h-10 lg:w-10 xl:hidden"
                aria-label={t("খুঁজুন", "Search")}
                aria-expanded={searchOpen}
              >
                <Search className="h-[18px] w-[18px]" />
              </button>

              {/* The language switch belongs in the open, next to the other
                  controls, not at the bottom of a scrolling drawer. From 390 px
                  (where the bar has room left over for the wordmark) it is a
                  globe here; from sm up it carries its label. The label names
                  the language you would switch TO — "English" while the page is
                  in Bangla is the word a stranded visitor is scanning for.
                  Phones narrower than 390 px get exactly this switch, with the
                  label always visible, at the top of the drawer (see
                  components/mobile-nav.tsx). */}
              <button
                onClick={toggle}
                data-no-translate="true"
                className="hidden w-9 shrink-0 items-center justify-center gap-1.5 rounded-full py-2 text-[12px] font-semibold text-neu-muted transition hover:text-neu-ink min-[390px]:flex sm:w-auto sm:px-2.5"
                aria-label={
                  locale === "bn"
                    ? "ভাষা পরিবর্তন করুন — English"
                    : "Change language — বাংলা"
                }
              >
                <Globe className="h-[17px] w-[17px] shrink-0" />
                <span className="hidden sm:inline">{locale === "bn" ? "English" : "বাংলা"}</span>
              </button>

              {/* prefetch={false}: this route redirects to /login for a guest, so
                  prefetching it on every page cost a redirect round-trip and a
                  console error for a page the visitor may never open. */}
              <Link
                href="/account/wishlist"
                prefetch={false}
                className="neu-icon-btn hidden h-10 w-10 sm:grid"
                aria-label={t("পছন্দের তালিকা", "Wishlist")}
              >
                <Heart className="h-[18px] w-[18px]" />
              </Link>

              {/* Customer notification bell (signed-in users only) */}
              <UserNotificationBell />

              {/* Identity comes from AuthProvider (Supabase session); the server
                  prop only carries the premium badge. */}
              <UserMenu premium={user?.premium ?? false} />
            </div>
          </div>

          {/* Mobile / tablet search row — same component, so the suggestions
              and the keyboard behaviour are identical on every screen size. */}
          {searchOpen ? (
            <div className="animate-fade-in px-1 pb-1 pt-2 xl:hidden">
              <SearchBox autoFocus onSubmitted={() => setSearchOpen(false)} />
            </div>
          ) : null}
        </div>
      </header>

      {menuOpen ? (
        <MobileNav
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          onOpenCart={() => setCartOpen(true)}
          categories={categories}
        />
      ) : null}

      {/* Floating right-edge sticky cart tab (Ghorer Bazar style — richer & larger on desktop, animates on both + and −) */}
      <div className="print:hidden pointer-events-none fixed right-0 top-1/2 z-40 h-0 w-0">
        {cartBurst.active ? (
          <span
            key={`delta-${cartBurst.key}`}
            aria-hidden
            className={`pointer-events-none absolute right-4 z-50 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-extrabold shadow-lg ring-2 ring-white sm:right-6 sm:text-[12px] lg:right-8 lg:text-[13px] ${
              cartBurst.mode === "add"
                ? "cart-plus-float -top-16 bg-limeleaf text-forest-950 sm:-top-20"
                : "cart-minus-float top-10 bg-rose-500 text-white sm:top-14"
            }`}
          >
            {cartBurst.mode === "add" ? "+" : "−"}
            {locale === "en" ? cartBurst.delta : toBn(cartBurst.delta)}
          </span>
        ) : null}

        <button
          type="button"
          onClick={() => setCartOpen(true)}
          aria-label={t(`কার্ট খুলুন — ${cart.count}টি পণ্য`, `Open cart — ${cart.count} items`)}
          className={`pointer-events-auto group absolute right-0 top-0 flex w-[72px] -translate-y-1/2 flex-col items-center overflow-hidden rounded-l-2xl border border-r-0 border-forest-900/15 shadow-[0_10px_28px_-8px_rgba(14,79,40,0.45)] transition-all duration-200 hover:-translate-x-0.5 hover:shadow-[0_16px_38px_-8px_rgba(14,79,40,0.6)] active:scale-95 sm:w-[94px] lg:w-[116px] lg:rounded-l-[22px] lg:border-2 lg:border-r-0 lg:border-white/25 lg:hover:-translate-x-1 ${
            cartBurst.active
              ? cartBurst.mode === "add"
                ? "cart-tab-hop"
                : "cart-tab-drop"
              : ""
          }`}
        >
          {/* Pilik-pilik flash overlay — lime/amber on add, coral/amber on minus (pure GPU opacity) */}
          {cartBurst.active ? (
            <span
              key={`glow-${cartBurst.key}`}
              aria-hidden
              className={`pointer-events-none absolute inset-0 z-20 mix-blend-screen ${
                cartBurst.mode === "add"
                  ? "cart-blink-glow bg-gradient-to-b from-limeleaf/70 via-amber-300/45 to-limeleaf/50"
                  : "cart-blink-minus bg-gradient-to-b from-rose-400/75 via-amber-400/45 to-rose-500/55"
              }`}
            />
          ) : null}

          <span className="relative z-10 flex w-full flex-col items-center gap-1 bg-gradient-to-b from-forest-700 via-forest-800 to-forest-950 px-2 py-2.5 text-white sm:gap-1.5 sm:px-3 sm:py-3.5 lg:gap-1.5 lg:px-3.5 lg:py-4">
            {cart.count > 0 ? (
              <span className="absolute right-1.5 top-1.5 flex h-2.5 w-2.5 lg:right-2.5 lg:top-2.5 lg:h-3 lg:w-3" aria-hidden>
                <span className="cart-dot-ping absolute inline-flex h-full w-full rounded-full bg-limeleaf opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-limeleaf ring-2 ring-forest-900 lg:h-3 lg:w-3" />
              </span>
            ) : null}
            <span
              key={`bag-${cartBurst.key}`}
              className={`grid place-items-center transition-transform duration-200 group-hover:scale-105 lg:h-11 lg:w-11 lg:rounded-2xl lg:bg-white/15 lg:ring-1 lg:ring-white/25 ${
                cartBurst.active ? "cart-bag-wiggle" : ""
              }`}
            >
              <ShoppingBag className="h-5 w-5 sm:h-6 sm:w-6 lg:h-[26px] lg:w-[26px]" aria-hidden />
            </span>
            <span
              key={`cnt-${cartBurst.key}`}
              className={`whitespace-nowrap text-[10.5px] font-bold leading-tight sm:text-[12px] lg:text-[13px] ${
                cartBurst.active ? "cart-count-pop" : ""
              }`}
            >
              {locale === "en"
                ? `${cart.count} ${cart.count === 1 ? "Item" : "Items"}`
                : `${toBn(cart.count)}টি পণ্য`}
            </span>
            <span className="hidden whitespace-nowrap text-[10px] font-semibold tracking-wide text-limeleaf/95 lg:block">
              {t("কার্ট দেখুন →", "View Cart →")}
            </span>
          </span>
          <span
            key={`sum-${cartBurst.key}`}
            className={`relative z-10 w-full whitespace-nowrap border-t border-forest-900/10 bg-[#faf6ec] px-1.5 py-1.5 text-center text-[11px] font-extrabold leading-tight text-forest-950 sm:px-2 sm:py-2 sm:text-[13px] lg:py-2.5 lg:text-[15px] ${
              cartBurst.active ? "cart-count-pop" : ""
            }`}
          >
            {money(cart.subtotal, locale === "bn")}
          </span>
        </button>
      </div>

      {cartOpen ? <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} /> : null}
    </>
  );
}
