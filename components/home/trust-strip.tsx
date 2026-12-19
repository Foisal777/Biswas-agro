"use client";

import { Phone } from "lucide-react";
import { SiteIcon } from "@/components/icons/site-icon";
import { useLocale } from "@/lib/locale";
import { trustBadges } from "@/lib/site";

export function TrustStrip() {
  const { t } = useLocale();
  return (
    <div className="border-y border-neu-line/60 bg-neu-surface/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_1px_0_rgba(163,177,198,0.18)]">
      <div className="container-x no-scrollbar flex items-center justify-start gap-6 overflow-x-auto py-3.5 sm:justify-between">
        {trustBadges.map((b) => (
          <div key={b.bn} className="flex shrink-0 items-center gap-2">
            <SiteIcon name={b.icon} className="h-5 w-5 shrink-0 text-neu-accent" />
            <span className="whitespace-nowrap text-[12px] font-medium text-neu-ink/75">
              {t(b.bn, b.en)}
            </span>
          </div>
        ))}
        <div className="hidden items-center gap-2 lg:flex">
          <Phone className="h-5 w-5 shrink-0 text-neu-accent" strokeWidth={1.75} aria-hidden />
          <span className="whitespace-nowrap text-[12px] font-medium text-neu-ink/75">
            {t("সকাল ৭টা–রাত ১০টা সাপোর্ট", "Support 7am–10pm")}
          </span>
        </div>
      </div>
    </div>
  );
}
