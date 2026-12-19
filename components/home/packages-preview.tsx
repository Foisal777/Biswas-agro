import Link from "next/link";
import { Check, Sparkles } from "lucide-react";
import { BiText } from "@/components/i18n/bi-text";
import { money } from "@/lib/format";
import {
  ServerSectionHeader as SectionHeader,
  ServerViewAll as ViewAll,
} from "@/components/home/server-ui";
import type { Package } from "@/lib/types";

export function PackagesPreview({ packages }: { packages: Package[] }) {
  if (!packages.length) return null;

  return (
    <section className="section cv-auto container-x" aria-labelledby="pkg-heading">
      <SectionHeader
        eyebrow={<BiText bn="মাসিক ফুড সাবস্ক্রিপশন" en="Monthly Food Subscription" />}
        title={
          <span id="pkg-heading">
            <BiText bn="পরিবারের আকার অনুযায়ী ফ্যামিলি প্যাকেজ" en="Family packages for every household" />
          </span>
        }
        subtitle={
          <BiText
            bn="মাসে একবার পেমেন্ট, পুরো মাস তাজা খাবার। যেকোনো সময় পজ বা বাতিল করুন — কোনো লুকানো চার্জ নেই।"
            en="Pay once a month, get fresh food all month. Pause or cancel anytime — no hidden fees."
          />
        }
        action={<ViewAll href="/subscription" label="বিস্তারিত" labelEn="Details" />}
      />

      <div className="grid gap-4 md:grid-cols-3">
        {packages.map((pkg) => (
          <article
            key={pkg.id}
            className={`card relative flex flex-col p-6 ${
              pkg.is_popular
                ? "border-neu-accent/30 bg-gradient-to-b from-neu-accent-soft to-neu-raised shadow-neu"
                : ""
            }`}
          >
            {pkg.is_popular ? (
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-leaf-700 px-3 py-1 text-[10.5px] font-bold text-white">
                <Sparkles className="mr-1 inline h-3 w-3" aria-hidden />
                <BiText bn="সবচেয়ে জনপ্রিয়" en="Most popular" />
              </span>
            ) : null}

            <p className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-leaf-700">
              <BiText bn={pkg.members_label} en={`${pkg.members_min}–${pkg.members_max} members`} />
            </p>
            <h3 className="mt-2 text-xl font-bold">
              <BiText bn={pkg.name_bn} en={pkg.name_en ?? pkg.name_bn} />
            </h3>

            <p className="mt-4 flex items-baseline gap-1">
              <span className="text-3xl font-bold text-leaf-700">
                <BiText bn={money(pkg.price_monthly, true)} en={money(pkg.price_monthly, false)} />
              </span>
              <span className="text-[12px] text-neu-muted">
                / <BiText bn="মাস" en="month" />
              </span>
            </p>
            {pkg.saving_label ? (
              <p className="mt-1 text-[11.5px] font-medium text-amber-300">{pkg.saving_label}</p>
            ) : null}

            <ul className="mt-5 flex-1 space-y-2.5">
              {pkg.features.map((f) => (
                <li key={f} className="flex gap-2 text-[12.5px] leading-relaxed text-neu-muted">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-leaf-700" aria-hidden />
                  {f}
                </li>
              ))}
            </ul>

            <Link
              href={`/subscription?package=${pkg.slug}`}
              className={`mt-6 w-full ${pkg.is_popular ? "btn-mint" : "btn-ghost"}`}
            >
              <BiText bn="সাবস্ক্রাইব করুন" en="Subscribe now" />
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}
