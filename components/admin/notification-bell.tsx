"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Award,
  Bell,
  Camera,
  CheckCheck,
  CreditCard,
  Package,
  ShoppingCart,
  Store,
  AlertCircle,
  Trash2,
} from "lucide-react";
import { BiText } from "@/components/i18n/bi-text";
import { useLocale } from "@/lib/locale";

export type AdminNotifItem = {
  id: string;
  kind: string;
  title_bn: string;
  body_bn: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
};

export type SectionCounts = Record<string, number>;

function relativeTime(iso: string, en: boolean): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return en ? "just now" : "এইমাত্র";
  const min = Math.floor(diffSec / 60);
  if (min < 60) return en ? `${min}m ago` : `${min} মি. আগে`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return en ? `${hr}h ago` : `${hr} ঘ. আগে`;
  const day = Math.floor(hr / 24);
  return en ? `${day}d ago` : `${day} দিন আগে`;
}

function KindIcon({ kind }: { kind: string }) {
  switch (kind) {
    case "order":
      return <ShoppingCart className="h-4 w-4 text-leaf-700" />;
    case "payment":
      return <CreditCard className="h-4 w-4 text-[#c2410c]" />;
    case "premium":
      return <Award className="h-4 w-4 text-amber-600" />;
    case "seller":
      return <Store className="h-4 w-4 text-sky-700" />;
    case "product":
      return <Package className="h-4 w-4 text-indigo-700" />;
    case "camera":
      return <Camera className="h-4 w-4 text-teal-700" />;
    default:
      return <AlertCircle className="h-4 w-4 text-slate-600" />;
  }
}

export function AdminNotificationBell({
  onSectionCounts,
}: {
  onSectionCounts: (counts: SectionCounts) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = useLocale();
  const en = locale === "en";

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AdminNotifItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [markingAll, setMarkingAll] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/foisal/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        data?: {
          items?: AdminNotifItem[];
          unread?: number;
          sectionCounts?: SectionCounts;
        };
      };
      if (!json.ok || !json.data) return;
      setItems(json.data.items ?? []);
      setUnread(typeof json.data.unread === "number" ? json.data.unread : 0);
      if (json.data.sectionCounts) onSectionCounts(json.data.sectionCounts);
    } catch {
      /* silent */
    }
  }, [onSectionCounts]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [load, pathname]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markOne(item: AdminNotifItem) {
    if (!item.is_read) {
      setItems((prev) => prev.map((r) => (r.id === item.id ? { ...r, is_read: true } : r)));
      setUnread((n) => Math.max(0, n - 1));
      fetch("/api/foisal/notifications", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      }).catch(() => undefined);
    }
    setOpen(false);
    if (item.link) router.push(item.link);
  }

  async function markAll() {
    if (markingAll) return;
    setMarkingAll(true);
    try {
      const res = await fetch("/api/foisal/notifications", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (res.ok) {
        setItems((prev) => prev.map((r) => ({ ...r, is_read: true })));
        setUnread(0);
        void load();
      }
    } finally {
      setMarkingAll(false);
    }
  }

  async function deleteOne(item: AdminNotifItem) {
    const wasUnread = !item.is_read;
    setItems((prev) => prev.filter((r) => r.id !== item.id));
    if (wasUnread) setUnread((n) => Math.max(0, n - 1));
    try {
      const res = await fetch("/api/foisal/notifications", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      if (!res.ok) void load();
    } catch {
      void load();
    }
  }

  async function deleteAll() {
    if (!confirmDeleteAll) {
      setConfirmDeleteAll(true);
      return;
    }
    setConfirmDeleteAll(false);
    setDeletingAll(true);
    try {
      const res = await fetch("/api/foisal/notifications", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (res.ok) {
        setItems([]);
        setUnread(0);
      } else {
        void load();
      }
    } catch {
      void load();
    } finally {
      setDeletingAll(false);
    }
  }

  const badgeText = unread > 99 ? "99+" : String(unread);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void load();
        }}
        className="neu-icon-btn relative h-9 w-9 text-neu-ink"
        aria-label={en ? `Notifications (${unread} unread)` : `নোটিফিকেশন (${unread}টি অপঠিত)`}
        aria-expanded={open}
      >
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white shadow-sm">
            {badgeText}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          className="fixed right-3 top-[68px] z-[90] w-[min(360px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-neu-line/80 bg-white shadow-xl sm:absolute sm:right-0 sm:top-full sm:mt-2"
          role="dialog"
          aria-label={en ? "Admin notifications" : "অ্যাডমিন নোটিফিকেশন"}
        >
          <div className="flex items-center justify-between border-b border-neu-line/50 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <p className="text-[13px] font-bold text-neu-ink">
                <BiText bn="নোটিফিকেশন" en="Notifications" />
              </p>
              {unread > 0 ? (
                <span className="rounded-full bg-red-600/15 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                  {badgeText}
                </span>
              ) : null}
            </div>
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void markAll()}
                disabled={markingAll || items.every((i) => i.is_read)}
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-leaf-700 transition hover:bg-leaf-600/10 disabled:opacity-40"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <BiText bn="সব পড়া" en="Mark all read" />
              </button>
              {items.length > 0 ? (
                <button
                  type="button"
                  onClick={() => void deleteAll()}
                  disabled={deletingAll}
                  aria-label={en ? "Delete all notifications" : "সব নোটিফিকেশন মুছুন"}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold transition disabled:opacity-40 ${
                    confirmDeleteAll
                      ? "bg-red-600 text-white hover:bg-red-700"
                      : "text-red-700 hover:bg-red-50"
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {confirmDeleteAll ? (
                    <BiText bn="নিশ্চিত করুন?" en="Confirm?" />
                  ) : (
                    <BiText bn="সব মুছুন" en="Delete all" />
                  )}
                </button>
              ) : null}
            </span>
          </div>

          <div className="mob-scroll max-h-[65vh] divide-y divide-neu-line/35 overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto mb-2 h-6 w-6 text-neu-muted/50" />
                <p className="text-[12.5px] font-medium text-neu-muted">
                  <BiText bn="এখনো কোনো নোটিফিকেশন নেই" en="No notifications yet" />
                </p>
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start gap-1 pr-1.5 transition hover:bg-black/[0.03] ${
                    item.is_read ? "opacity-70" : "bg-leaf-600/[0.06]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void markOne(item)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 px-3.5 py-3 text-left"
                  >
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white shadow-sm">
                      <KindIcon kind={item.kind} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-[12.5px] font-semibold leading-snug text-neu-ink">
                          {item.title_bn}
                        </span>
                        {!item.is_read ? (
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-leaf-600" aria-hidden />
                        ) : null}
                      </span>
                      {item.body_bn ? (
                        <span className="mt-0.5 block line-clamp-2 text-[11px] leading-relaxed text-neu-muted">
                          {item.body_bn}
                        </span>
                      ) : null}
                      <span className="mt-1 block text-[10px] text-neu-faint">
                        {relativeTime(item.created_at, en)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteOne(item)}
                    aria-label={en ? "Delete notification" : "নোটিফিকেশন মুছুন"}
                    className="mt-2 shrink-0 rounded-full p-1.5 text-neu-muted transition hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
