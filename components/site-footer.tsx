"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, Clock, Mail, MapPin, Phone, Wheat } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { footerLinks } from "@/lib/site";
import { useStoreInfo } from "@/lib/store-info";
import { toBn } from "@/lib/format";
import { FooterPayments, type FooterPaymentMethod as FooterPaymentMethodType } from "./footer-payments";

/* ==========================================================================
   <SiteFooter /> — the storefront's closing block
   --------------------------------------------------------------------------
   One large raised neumorphic panel — the same surface language as
   the floating header bar and the home cards (soft grey-blue, white hairline,
   dual shadows) — so the page ends on the theme instead of on a dark slab.
   Inside, three rows separated by hairlines:
     1. brand (small seal, story, tagline pill, contact, socials) + newsletter card
     2. link columns — an accordion on phones, four columns from md
     3. payment methods + legal

   The seal is deliberately small (132 px, 88 px on a phone): it is a signature,
   not the headline. The three "straight from the farm / delivery / secure
   payment" tiles were removed — the same promises already sit in the header
   strip and the product page badges, and they cost a third of a phone screen.
   Depth is the decoration: raised panel → raised newsletter card → inset
   input, mint glows and a few hairline rings in the corner. Nothing else.

   Payment methods are NOT hard-coded here: the active rows of
   `payment_methods` (logo uploaded at /foisal/payment-methods) drive the
   tiles. A method without a logo still gets a clean typographic tile, and a
   broken image falls back to it instead of showing a broken-image glyph.
   ========================================================================== */

export type { FooterPaymentMethod } from "./footer-payments";

type FooterLink = { href: string; labelBn: string; labelEn: string };

export function SiteFooter({
  categories,
  socials,
  paymentMethods = [],
}: {
  categories: { slug: string; name_bn: string; name_en: string }[];
  socials?: ReactNode;
  paymentMethods?: FooterPaymentMethodType[];
}) {
  const { t, locale } = useLocale();
  const store = useStoreInfo();

  const categoryLinks: FooterLink[] = categories.slice(0, 6).map((c) => ({
    href: `/categories/${c.slug}`,
    labelBn: c.name_bn,
    labelEn: c.name_en,
  }));

  return (
    <footer className="cv-auto mt-16 bg-forest-950 text-[#faf7f2] sm:mt-20">
      {/* No card, no radius, no shadow. The footer used to be a neu-raised
          panel floating inside the page with a 30-36 px radius and two glow
          blobs behind it — the last "frame" a visitor saw on the way out. It
          now reads as the end of the document: a tinted band, one hairline. */}
      <div className="container-x py-10 sm:py-12">
        <div className="relative">
          {/* ── 1 · brand ──────────────────────────────────────────── */}
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between lg:gap-10">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-7">
              <Link
                href="/"
                className="group relative inline-flex w-fit shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f59e0b]"
                aria-label={t("বিশ্বাস এগ্রো — হোম", "Bishwas Agro — Home")}
              >
                <span
                  aria-hidden
                  className="pointer-events-none absolute -inset-3 rounded-full bg-[radial-gradient(circle,rgba(245,158,11,0.18)_0%,rgba(194,65,12,0.08)_42%,transparent_72%)] opacity-85 transition-opacity duration-300 group-hover:opacity-100"
                />
                <Image
                  src="/brand/bishwas-agro-logo.webp"
                  alt="বিশ্বাস এগ্রো — BISHWAS AGRO"
                  width={480}
                  height={435}
                  sizes="(max-width: 640px) 128px, 160px"
                  loading="lazy"
                  className="relative h-auto w-[124px] select-none drop-shadow-[0_10px_24px_rgba(0,0,0,0.5)] transition-transform duration-300 group-hover:scale-[1.03] sm:w-[152px]"
                />
              </Link>

              <div className="min-w-0">
                <Link href="/" className="inline-flex items-baseline gap-2">
                  <span className="text-[22px] font-extrabold leading-none tracking-tight text-[#faf7f2]">
                    {locale === "en" ? (
                      <>
                        Bishwas <span className="text-limeleaf">Agro</span>
                      </>
                    ) : (
                      <>
                        বিশ্বাস <span className="text-limeleaf">এগ্রো</span>
                      </>
                    )}
                  </span>
                  {locale === "bn" ? (
                    <span className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-[#d6cfc4]">
                      Bishwas Agro
                    </span>
                  ) : null}
                </Link>

                <p className="mt-2.5 max-w-md text-[13.5px] leading-relaxed text-[#d6cfc4]">
                  {t(
                    "২০২১ সাল থেকে বিশ্বাস এগ্রো বাংলাদেশের কৃষকদের কাছ থেকে সরাসরি তাজা ও নিরাপদ খাবার পরিবারের কাছে পৌঁছে দিচ্ছে। কোনো মধ্যস্বত্বভোগী নেই, কোনো ক্ষতিকর কেমিক্যাল নেই।",
                    "Since 2021 Bishwas Agro has delivered safe, traceable food from Bangladeshi farmers directly to families — no middlemen, no harmful chemicals."
                  )}
                </p>
                <p className="mt-3.5 inline-flex items-center gap-2 rounded-full border border-[#f59e0b]/25 bg-[#9a3412] px-3.5 py-1.5 text-[12px] font-semibold text-white">
                  <Wheat className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {t("বিশুদ্ধতার আস্থায়, খামার থেকে আপনার ঘরে", "Trust in purity — from our farms to your home")}
                </p>
                {socials ? <div className="mt-3">{socials}</div> : null}
              </div>
            </div>

            {/* two-up on phones: four stacked address rows stayed compact; on
                desktop it balances cleanly on the right of the brand lockup */}
            <ul className="grid max-w-md shrink-0 gap-2 text-[12.5px] text-[#faf7f2]/85 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-2.5 lg:w-[360px] lg:border-l lg:border-white/10 lg:pl-8">
              <li className="col-span-2 flex items-start gap-3">
                <ContactIcon>
                  <MapPin className="h-3.5 w-3.5" />
                </ContactIcon>
                <span className="pt-1.5">{t(store.address_bn, store.address_en)}</span>
              </li>
              <li>
                <a href={`tel:${store.phone}`} className="flex items-center gap-3 transition hover:text-white">
                  <ContactIcon>
                    <Phone className="h-3.5 w-3.5" />
                  </ContactIcon>
                  <span className="tabular-nums">{store.phone_display}</span>
                </a>
              </li>
              <li className="flex items-center gap-3">
                <ContactIcon>
                  <Clock className="h-3.5 w-3.5" />
                </ContactIcon>
                <span>{t(store.hours_bn, store.hours_en)}</span>
              </li>
              {/* email gets the full width: at 360 a half column cuts the
                  address in the middle — an address must never wrap mid-word */}
              <li className="col-span-2">
                <a href={`mailto:${store.email}`} className="flex items-center gap-3 transition hover:text-white">
                  <ContactIcon>
                    <Mail className="h-3.5 w-3.5" />
                  </ContactIcon>
                  <span className="break-all">{store.email}</span>
                </a>
              </li>
            </ul>
          </div>

          {/* ── 2 · link columns — accordion on phones, grid from md ──── */}
          <div className="relative mt-9 border-t border-white/10 pt-6 sm:mt-10 md:grid md:grid-cols-2 md:gap-x-8 md:gap-y-8 md:pt-9 lg:grid-cols-4 lg:gap-x-10">
            <FooterGroup id="shop" title={t("কেনাকাটা", "Shop")} links={footerLinks.shop} />
            <FooterGroup id="categories" title={t("ক্যাটাগরি", "Categories")} links={categoryLinks} />
            <FooterGroup id="support" title={t("সহায়তা", "Support")} links={footerLinks.help} />
            <FooterGroup id="company" title={t("প্রতিষ্ঠান", "Company")} links={footerLinks.company} />
          </div>

          {/* ── 3 · payments + legal ───────────────────────────────── */}
          {/* pr on desktop: the global back-to-top button (fixed bottom-6 right-6,
              44px) floats over the bottom-right corner of this footer, and the
              row's last tile / +N button would sit underneath it once the page
              is scrolled to the end. 64px of padding keeps that corner clear. */}
          <div className="relative mt-9 flex flex-col gap-5 border-t border-white/10 pt-6 sm:pr-16 lg:mt-10 lg:flex-row lg:items-center lg:justify-between">
            {paymentMethods.length > 0 ? <FooterPayments methods={paymentMethods} /> : null}

            {/* ml-auto: stays on the right even when there is no payment block */}
            <div className="flex flex-col items-center gap-2 text-center lg:ml-auto lg:items-end lg:text-right">
              <nav className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[12px] text-[#d6cfc4]" aria-label="আইনি">
                <LegalLink href="/policies/privacy">{t("প্রাইভেসি", "Privacy")}</LegalLink>
                <span aria-hidden className="text-neu-line">
                  ·
                </span>
                <LegalLink href="/policies/terms">{t("শর্তাবলী", "Terms")}</LegalLink>
                <span aria-hidden className="text-neu-line">
                  ·
                </span>
                <LegalLink href="/policies/refund">{t("রিফান্ড", "Refund")}</LegalLink>
              </nav>
              <p className="text-[11.5px] text-[#d6cfc4]/70">
                © {toBn(new Date().getFullYear())} {t(store.name, store.name_en)} ·{" "}
                {t("সর্বস্বত্ব সংরক্ষিত", "All rights reserved")}
              </p>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}

/* ── pieces ───────────────────────────────────────────────────────────────── */

function ContactIcon({ children }: { children: ReactNode }) {
  return (
    <span className="neu-raised-xs grid h-7 w-7 shrink-0 place-items-center rounded-lg text-neu-accent-strong">
      {children}
    </span>
  );
}

function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="transition hover:text-white">{children}</Link>;
}

/**
 * One footer link group.
 *
 * Phones get an accordion: four open columns of five links each made the footer
 * taller than two product pages, and every link competed with the ones above it.
 * Closed by default, the whole block is four rows high; a tap expands one group
 * with a height/opacity transition (grid-rows trick — no JS measuring, no
 * layout jump). From `md` the button is inert: every group is open and the
 * chevron disappears.
 */
function useIsDesktopMd() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(min-width: 768px)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(min-width: 768px)").matches,
    () => false
  );
}

function FooterGroup({ id, title, links }: { id: string; title: string; links: FooterLink[] }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const isDesktop = useIsDesktopMd();
  const panelId = `footer-${id}`;
  const headingLabel = (
    <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-limeleaf">
      <span aria-hidden className="h-0.5 w-5 rounded-full bg-limeleaf/50" />
      {title}
    </span>
  );

  return (
    <div className="border-b border-white/10 md:border-0">
      <h2 className="md:mb-3">
        {isDesktop ? (
          <span className="flex w-full items-center py-0 text-left">{headingLabel}</span>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            className="group flex w-full items-center justify-between gap-3 py-3.5 text-left"
          >
            {headingLabel}
            <ChevronDown
              aria-hidden
              className={`h-4 w-4 shrink-0 text-[#d6cfc4] transition-transform duration-300 ${
                open ? "rotate-180 text-limeleaf" : ""
              }`}
            />
          </button>
        )}
      </h2>

      <div
        id={panelId}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out md:!grid-rows-[1fr] md:opacity-100 ${
          open || isDesktop ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <ul className="overflow-hidden pb-2 md:pb-0">
          {links.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="group flex min-h-[36px] items-center gap-2.5 py-1 pl-1 text-[13.5px] text-[#d6cfc4] transition-colors hover:text-white focus-visible:text-white"
              >
                <span
                  aria-hidden
                  className="h-1 w-1 shrink-0 rounded-full bg-white/30 transition group-hover:scale-150 group-hover:bg-limeleaf"
                />
                <span className="border-b border-transparent transition-colors group-hover:border-limeleaf/60">
                  {t(l.labelBn, l.labelEn)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

