"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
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
  const [cartPeek, setCartPeek] = useState(false);
  const drawerTouchXRef = useRef<number | null>(null);

  /* Cart-add / remove celebration: hop + lime glow (+N) or dip + coral glow (−N),
     and temporarily slide the upper-right drawer handle out so the updated
     count/subtotal peeks cleanly before tucking back against the edge. */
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

    setCartPeek(true);
    setCartBurst((prev) => ({
      key: prev.key + 1,
      delta: Math.abs(diff),
      mode: diff > 0 ? "add" : "remove",
      active: true,
    }));
    const flashTimer = window.setTimeout(() => {
      setCartBurst((prev) => ({ ...prev, active: false }));
    }, 1100);
    const peekTimer = window.setTimeout(() => {
      setCartPeek(false);
    }, 2400);
    return () => {
      window.clearTimeout(flashTimer);
      window.clearTimeout(peekTimer);
    };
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
        className="sticky top-0 z-50 border-b border-forest-900/10 bg-[#faf7f2]/95 shadow-[0_1px_0_rgba(194,65,12,0.14)]"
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
                      Bishwas <span className="text-forest-700">Agro</span>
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
                  /* prefetch={true}: these five links are the routes a visitor
                     is most likely to tap next, and every storefront page is
                     dynamic — so warm the full payload (data included). */
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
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

      {/* Upper-right slide-out cart drawer handle — sits cleanly below the
          sticky header (zero overlap with BackToTop or the support bubble).
          Tucks flush against the right edge when idle; auto-peeks on cart
          updates, glides out on hover, and opens CartDrawer on tap or swipe-left. */}
      {!cartOpen ? (
        <div
          className="print:hidden pointer-events-none fixed right-0 z-40"
          style={{ top: "calc(env(safe-area-inset-top) + 6.75rem)" }}
        >
          {cartBurst.active ? (
            <span
              key={`delta-${cartBurst.key}`}
              aria-hidden
              className={`pointer-events-none absolute right-2 z-50 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-extrabold shadow-lg ring-2 ring-white ${
                cartBurst.mode === "add"
                  ? "cart-plus-float -top-7 bg-limeleaf text-forest-950"
                  : "cart-minus-float top-11 bg-rose-500 text-white"
              }`}
            >
              {cartBurst.mode === "add" ? "+" : "−"}
              {locale === "en" ? cartBurst.delta : toBn(cartBurst.delta)}
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setCartPeek(false);
              setCartOpen(true);
            }}
            onTouchStart={(e) => {
              drawerTouchXRef.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const startX = drawerTouchXRef.current;
              drawerTouchXRef.current = null;
              const endX = e.changedTouches[0]?.clientX;
              if (startX !== null && typeof endX === "number" && startX - endX >= 24) {
                setCartPeek(false);
                setCartOpen(true);
              }
            }}
            aria-label={t(`কার্ট ড্রয়ার খুলুন — ${cart.count}টি পণ্য`, `Open cart drawer — ${cart.count} items`)}
            className={`pointer-events-auto group relative flex h-[46px] touch-pan-y items-center rounded-l-[16px] border border-r-0 border-limeleaf/35 bg-gradient-to-br from-[#292524] via-[#1c1917] to-[#141210] text-white shadow-[0_10px_26px_-8px_rgba(28,25,23,0.6),inset_0_1px_0_rgba(255,255,255,0.22)] transition-transform duration-300 ease-out will-change-transform hover:translate-x-0 hover:border-limeleaf/60 focus-visible:translate-x-0 active:scale-[0.98] ${
              cartPeek ? "translate-x-0" : "translate-x-[calc(100%-48px)]"
            } ${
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
                className={`pointer-events-none absolute inset-0 z-20 rounded-l-[16px] mix-blend-screen ${
                  cartBurst.mode === "add"
                    ? "cart-blink-glow bg-gradient-to-tr from-limeleaf/75 via-amber-300/45 to-limeleaf/55"
                    : "cart-blink-minus bg-gradient-to-tr from-rose-400/75 via-amber-400/45 to-rose-500/55"
                }`}
              />
            ) : null}

            {/* Always-visible drawer pull-handle (48px wide when tucked) */}
            <span className="relative z-10 flex h-full w-12 shrink-0 items-center justify-center gap-1.5 pl-1.5 pr-2">
              <span
                aria-hidden
                className="h-5 w-[3px] shrink-0 rounded-full bg-limeleaf/80 transition-colors group-hover:bg-limeleaf"
              />
              <span
                key={`bag-${cartBurst.key}`}
                className={`relative grid place-items-center ${
                  cartBurst.active ? "cart-bag-wiggle" : ""
                }`}
              >
                <ShoppingBag className="h-[18px] w-[18px] text-white" strokeWidth={1.9} aria-hidden />
                {cart.count > 0 ? (
                  <span
                    key={`cnt-${cartBurst.key}`}
                    className={`absolute -right-2 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-limeleaf px-1 text-[9.5px] font-black leading-none text-forest-950 shadow-sm ring-[1.5px] ring-[#1c1917] ${
                      cartBurst.active ? "cart-count-pop" : ""
                    }`}
                  >
                    {locale === "en" ? cart.count : toBn(cart.count)}
                  </span>
                ) : (
                  <span
                    aria-hidden
                    className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-limeleaf/80 ring-1 ring-[#292524]"
                  />
                )}
              </span>
            </span>

            {/* Slide-out drawer summary (peeks on add/remove, hover, or keyboard focus) */}
            <span className="relative z-10 flex items-center gap-2 border-l border-white/15 pl-2.5 pr-3">
              <span className="flex flex-col items-start text-left leading-tight">
                <span className="whitespace-nowrap text-[10px] font-semibold text-limeleaf/90">
                  {cart.count > 0
                    ? locale === "en"
                      ? `${cart.count} ${cart.count === 1 ? "item" : "items"}`
                      : `${toBn(cart.count)}টি পণ্য`
                    : t("কার্ট খালি", "Empty cart")}
                </span>
                <span
                  key={`sum-${cartBurst.key}`}
                  className={`whitespace-nowrap text-[12.5px] font-extrabold tabular-nums text-white ${
                    cartBurst.active ? "cart-count-pop" : ""
                  }`}
                >
                  {cart.count > 0 ? money(cart.subtotal, locale === "bn") : t("খুলুন", "Open")}
                </span>
              </span>
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 text-limeleaf/90 transition-transform duration-200 group-hover:translate-x-0.5"
                strokeWidth={2.2}
                aria-hidden
              />
            </span>
          </button>
        </div>
      ) : null}

      {cartOpen ? <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} /> : null}
    </>
  );
}
