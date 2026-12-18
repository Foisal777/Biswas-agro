"use client";

import type { ElementType, ReactNode } from "react";
import { useLocale } from "@/lib/locale";

/**
 * components/i18n/localized-text.tsx
 * --------------------------------------------------------------------------
 * The one way a server component hands both languages to the browser and lets
 * the visitor's switch decide. Server pages stay static (no cookie read, so no
 * dynamic rendering) and the swap is instant, because both strings are already
 * in the payload.
 *
 *   <LocalizedText bn="আজকের বাছাই" en="Today's picks" />
 */
export function LocalizedText({
  bn,
  en,
  as: Tag = "span",
  className,
  children,
}: {
  bn: string | null | undefined;
  en?: string | null;
  as?: ElementType;
  className?: string;
  children?: ReactNode;
}) {
  const { t } = useLocale();
  const text = t(bn ?? "", en ?? undefined);
  return (
    <Tag className={className}>
      {text}
      {children}
    </Tag>
  );
}
