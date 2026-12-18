"use client";

/**
 * components/blog/localized-blog.tsx
 *
 * The blog is the one surface where the words are content, not chrome: the
 * language switch cannot repaint it from a client dictionary, because the text
 * arrives from the database. So the server renders BOTH languages and these
 * three tiny client components pick the right one at render time — the switch
 * takes effect instantly, with no reload and no cookie round-trip.
 *
 * The English columns are optional by design (the owner writes them herself).
 * Until a post has English text, the English view keeps the Bangla version
 * rather than showing an empty article, and says so once at the top so nobody
 * mistakes it for a broken translator.
 */

import type { ElementType, ReactNode } from "react";
import { Languages } from "lucide-react";
import { useLocale } from "@/lib/locale";

type TextProps = {
  bn: string | null | undefined;
  en: string | null | undefined;
  as?: ElementType;
  className?: string;
};

/** A heading / label that swaps language. */
export function BlogText({ bn, en, as: Tag = "span", className }: TextProps) {
  const { t } = useLocale();
  return <Tag className={className}>{t(bn ?? "", en ?? undefined)}</Tag>;
}

/** Plain paragraph text with the same rule. */
export function BlogBody({
  bn,
  en,
  className,
}: {
  /* ReactNode, not a string: the server renders the markdown, and its output is
     JSX — passing elements down keeps that work on the server. */
  bn: ReactNode;
  en: ReactNode | null;
  className?: string;
}) {
  const { isBn } = useLocale();
  const useEnglish = !isBn && Boolean(en);

  return (
    <div>
      {!isBn && !useEnglish ? (
        <p className="mb-4 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11.5px] text-sand-100/70">
          <Languages className="h-3.5 w-3.5 shrink-0" />
          The English version of this article is coming soon — showing the Bangla text.
        </p>
      ) : null}
      <div className={className}>{useEnglish && en ? en : bn}</div>
    </div>
  );
}
