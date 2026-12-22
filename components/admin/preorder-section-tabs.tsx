"use client";

import Link from "next/link";
import { CalendarClock, ClipboardList } from "lucide-react";
import { toBn } from "@/lib/format";
import { ADMIN_BASE } from "@/lib/paths";

export function PreOrderSectionTabs({
  activeTab,
  ordersCount,
  productsCount,
}: {
  activeTab: "orders" | "products";
  ordersCount: number;
  productsCount: number;
}) {
  return (
    <div className="mb-5 flex flex-wrap gap-2 border-b border-neu-line pb-3" role="tablist">
      <Link
        href={`${ADMIN_BASE}/pre-orders`}
        role="tab"
        aria-selected={activeTab === "orders"}
        className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-semibold transition ${
          activeTab === "orders"
            ? "bg-neu-accent text-white shadow-neu-accent-sm"
            : "border border-neu-line bg-neu-surface text-neu-ink hover:bg-neu-bg"
        }`}
      >
        <ClipboardList className="h-4 w-4" aria-hidden />
        গ্রাহকদের প্রি-অর্ডার ({toBn(ordersCount)})
      </Link>
      <Link
        href={`${ADMIN_BASE}/pre-orders?tab=products`}
        role="tab"
        aria-selected={activeTab === "products"}
        className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-semibold transition ${
          activeTab === "products"
            ? "bg-[#c2410c] text-white shadow-neu-xs"
            : "border border-neu-line bg-neu-surface text-neu-ink hover:bg-neu-bg"
        }`}
      >
        <CalendarClock className="h-4 w-4" aria-hidden />
        প্রি-অর্ডার পণ্য ({toBn(productsCount)})
      </Link>
    </div>
  );
}
