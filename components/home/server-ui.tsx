import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { BiText } from "@/components/i18n/bi-text";

/**
 * Pure Server-Component equivalents of the non-interactive UI primitives from
 * components/ui.tsx (which is marked "use client" for StarRating's interactive
 * mode and Pagination). Using these on the homepage avoids hydrating ~100+
 * redundant client component fibers.
 */

export function ServerSectionHeader({
  eyebrow,
  title,
  subtitle,
  align = "left",
  action,
  as: Heading = "h2",
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  align?: "left" | "center";
  action?: ReactNode;
  as?: "h1" | "h2";
}) {
  return (
    <div
      className={`mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between ${
        align === "center" ? "text-center sm:flex-col sm:items-center sm:text-center" : ""
      }`}
    >
      <div className={align === "center" ? "mx-auto max-w-2xl" : "max-w-2xl"}>
        {eyebrow ? <span className="eyebrow mb-3">{eyebrow}</span> : null}
        <Heading className="h-section">{title}</Heading>
        {subtitle ? <p className="mt-3 text-[15px] leading-relaxed text-neu-muted">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function ServerViewAll({
  href,
  label = "সবগুলো দেখুন",
  labelEn = "View all",
}: {
  href: string;
  label?: ReactNode;
  labelEn?: string;
}) {
  return (
    <Link href={href} className="btn-ghost btn-sm whitespace-nowrap">
      {typeof label === "string" ? <BiText bn={label} en={labelEn} /> : label}
      <ChevronRight className="h-4 w-4" aria-hidden />
    </Link>
  );
}

export function ServerStarRating({
  value,
  size = 14,
  className = "",
}: {
  value: number;
  size?: number;
  className?: string;
}) {
  const filledCount = Math.round(Math.max(0, Math.min(5, value)));
  return (
    <span
      className={`inline-flex items-center leading-none tracking-[1px] ${className}`}
      role="img"
      aria-label={`Rating ${value} / 5`}
      style={{ fontSize: `${size + 1}px` }}
    >
      <span aria-hidden className="text-[#c27803]">
        {"★".repeat(filledCount)}
      </span>
      {filledCount < 5 ? (
        <span aria-hidden className="text-neu-line">
          {"★".repeat(5 - filledCount)}
        </span>
      ) : null}
    </span>
  );
}

export function ServerStockBadge({ stock }: { stock: number }) {
  if (stock <= 0) {
    return (
      <span className="badge bg-red-500/10 text-[#c0392b]">
        <BiText bn="স্টকে নেই" en="Out of stock" />
      </span>
    );
  }
  if (stock <= 10) {
    return (
      <span className="badge bg-amber-500/15 text-[#a35c07]">
        <BiText bn={`মাত্র ${stock}টি বাকি`} en={`Only ${stock} left`} />
      </span>
    );
  }
  return (
    <span className="badge bg-neu-accent-soft text-neu-accent-strong">
      <BiText bn="স্টকে আছে" en="In stock" />
    </span>
  );
}
