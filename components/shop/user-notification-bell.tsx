"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Award,
  Bell,
  CheckCheck,
  CreditCard,
  Package,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { useLocale } from "@/lib/locale";

type UserNotifItem = {
  id: string;
  kind: string;
  title_bn: string;
  body_bn: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
};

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

function NotifIcon({ kind }: { kind: string }) {
  switch (kind) {
    case "order":
      return <ShoppingBag className="h-4 w-4 text-forest-700" />;
    case "payment":
      return <CreditCard className="h-4 w-4 text-[#c2410c]" />;
    case "premium":
      return <Award className="h-4 w-4 text-amber-600" />;
    default:
      return <Package className="h-4 w-4 text-forest-700" />;
  }
}

export function UserNotificationBell() {
  const { user } = useAuth();
  const { t, locale } = useLocale();
  const en = locale === "en";
  const pathname = usePathname();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<UserNotifItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { items?: UserNotifItem[]; unread?: number };
      };
      if (!json.ok || !json.data) return;
      setItems((json.data.items ?? []).slice(0, 15));
      setUnread(typeof json.data.unread === "number" ? json.data.unread : 0);
    } catch {
      /* silent */
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setItems([]);
      setUnread(0);
      return;
    }
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [user, load, pathname]);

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

  if (!user) return null;

  async function markOne(item: UserNotifItem) {
    if (!item.is_read) {
      setItems((prev) => prev.map((r) => (r.id === item.id ? { ...r, is_read: true } : r)));
      setUnread((n) => Math.max(0, n - 1));
      fetch("/api/notifications", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      }).catch(() => undefined);
    }
    setOpen(false);
    router.push(item.link || "/account/notifications");
  }

  async function markAll() {
    const res = await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    if (res.ok) {
      setItems((prev) => prev.map((r) => ({ ...r, is_read: true })));
      setUnread(0);
    }
  }

  async function deleteOne(item: UserNotifItem) {
    const wasUnread = !item.is_read;
    setItems((prev) => prev.filter((r) => r.id !== item.id));
    if (wasUnread) setUnread((n) => Math.max(0, n - 1));
    try {
      const res = await fetch("/api/notifications", {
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
      const res = await fetch("/api/notifications", {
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
        className="neu-icon-btn relative h-11 w-11 lg:h-10 lg:w-10"
        aria-label={t(`নোটিফিকেশন (${unread}টি নতুন)`, `Notifications (${unread} unread)`)}
        aria-expanded={open}
      >
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white shadow-sm">
            {badgeText}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          className="fixed right-3 top-[66px] z-[80] w-[min(340px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-forest-900/10 bg-white shadow-xl sm:absolute sm:right-0 sm:top-full sm:mt-2"
          role="dialog"
          aria-label={t("নোটিফিকেশন", "Notifications")}
        >
          <div className="flex items-center justify-between border-b border-forest-900/10 px-3.5 py-2.5">
            <span className="text-[13px] font-bold text-forest-900">
              {t("নোটিফিকেশন", "Notifications")}
              {unread > 0 ? (
                <span className="ml-1.5 rounded-full bg-red-600/15 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                  {badgeText}
                </span>
              ) : null}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {unread > 0 ? (
                <button
                  type="button"
                  onClick={() => void markAll()}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-forest-700 hover:bg-forest-900/5"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  {t("সব পড়া", "Read all")}
                </button>
              ) : null}
              {items.length > 0 ? (
                <button
                  type="button"
                  onClick={() => void deleteAll()}
                  disabled={deletingAll}
                  aria-label={t("সব নোটিফিকেশন মুছুন", "Delete all notifications")}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                    confirmDeleteAll
                      ? "bg-red-600 text-white hover:bg-red-700"
                      : "text-red-700 hover:bg-red-50"
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {confirmDeleteAll
                    ? t("নিশ্চিত করুন?", "Confirm?")
                    : t("সব মুছুন", "Delete all")}
                </button>
              ) : null}
            </span>
          </div>

          <div className="mob-scroll max-h-[60vh] divide-y divide-forest-900/10 overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12.5px] text-neu-muted">
                {t("কোনো নোটিফিকেশন নেই", "No notifications yet")}
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start gap-1 pr-1.5 transition hover:bg-forest-900/[0.03] ${
                    item.is_read ? "opacity-70" : "bg-leaf-600/[0.08]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void markOne(item)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 px-3.5 py-2.5 text-left"
                  >
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white shadow-sm">
                      <NotifIcon kind={item.kind} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-[12px] font-semibold leading-snug text-forest-900">
                          {item.title_bn}
                        </span>
                        {!item.is_read ? (
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-leaf-600" aria-hidden />
                        ) : null}
                      </span>
                      {item.body_bn ? (
                        <span className="mt-0.5 block line-clamp-2 text-[11px] text-neu-muted">
                          {item.body_bn}
                        </span>
                      ) : null}
                      <span className="mt-0.5 block text-[10px] text-neu-faint">
                        {relativeTime(item.created_at, en)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteOne(item)}
                    aria-label={t("নোটিফিকেশন মুছুন", "Delete notification")}
                    className="mt-2 shrink-0 rounded-full p-1.5 text-neu-muted transition hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <Link
            href="/account/notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-forest-900/10 px-3.5 py-2.5 text-center text-[12px] font-semibold text-forest-700 hover:bg-forest-900/[0.03]"
          >
            {t("সব নোটিফিকেশন দেখুন →", "View all notifications →")}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
