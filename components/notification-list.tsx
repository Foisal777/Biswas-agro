"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Award,
  Bell,
  BellOff,
  CheckCheck,
  Leaf,
  Package,
  Store,
  Trash2,
  Truck,
  Video,
  type LucideIcon,
} from "lucide-react";

type Item = {
  id: string;
  kind: string;
  title_bn: string;
  body_bn: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
};

const KIND_ICON: Record<string, LucideIcon> = {
  order: Package,
  status: Truck,
  premium: Award,
  seller: Store,
  product: Leaf,
  camera: Video,
  system: Bell,
};

export function NotificationList({ initial }: { initial: Item[] }) {
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  const unread = items.filter((i) => !i.is_read).length;

  const markAll = async () => {
    setBusy(true);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      setItems((prev) => prev.map((i) => ({ ...i, is_read: true })));
    } finally {
      setBusy(false);
    }
  };

  const markOne = (id: string) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, is_read: true } : i)));
    fetch("/api/notifications", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => undefined);
  };

  const deleteOne = async (id: string) => {
    const prev = items;
    setItems(prev.filter((i) => i.id !== id));
    try {
      const res = await fetch("/api/notifications", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) setItems(prev);
    } catch {
      setItems(prev);
    }
  };

  const deleteAll = async () => {
    if (!confirmDeleteAll) {
      setConfirmDeleteAll(true);
      return;
    }
    setConfirmDeleteAll(false);
    const prev = items;
    setDeletingAll(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (res.ok) setItems([]);
      else setItems(prev);
    } catch {
      setItems(prev);
    } finally {
      setDeletingAll(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="card border-dashed p-10 text-center">
        <BellOff className="mx-auto h-7 w-7 text-sand-100/25" />
        <p className="mt-3 text-[13px] text-sand-100/70">এখনো কোনো নোটিফিকেশন নেই</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11.5px] text-sand-100/60">
          {unread > 0 ? `${unread}টি অপঠিত` : `${items.length}টি নোটিফিকেশন`}
        </p>
        <span className="flex shrink-0 items-center gap-3">
          {unread > 0 && (
            <button
              type="button"
              onClick={markAll}
              disabled={busy}
              className="inline-flex items-center gap-1 text-[11px] text-mint hover:underline disabled:opacity-50"
            >
              <CheckCheck className="h-3 w-3" /> সব পড়া হয়েছে
            </button>
          )}
          <button
            type="button"
            onClick={() => void deleteAll()}
            disabled={deletingAll}
            className={`inline-flex items-center gap-1 text-[11px] font-semibold transition disabled:opacity-50 ${
              confirmDeleteAll ? "text-red-400" : "text-red-300/80 hover:text-red-300"
            }`}
          >
            <Trash2 className="h-3 w-3" />
            {confirmDeleteAll ? "নিশ্চিত করুন?" : "সব মুছুন"}
          </button>
        </span>
      </div>

      <ul className="space-y-1.5">
        {items.map((item) => {
          const content = (
            <>
              {(() => {
                const Icon = KIND_ICON[item.kind] ?? Bell;
                return (
                  <Icon
                    className="mt-0.5 h-5 w-5 shrink-0 text-neu-accent"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                );
              })()}
              <span className="min-w-0 flex-1">
                <span className="flex items-start gap-2">
                  <span className={`text-[12.5px] ${item.is_read ? "font-medium text-neu-muted" : "font-semibold text-neu-ink"}`}>
                    {item.title_bn}
                  </span>
                  {!item.is_read && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-mint" />}
                </span>
                {item.body_bn && (
                  <span className="mt-0.5 block text-[11.5px] leading-relaxed text-neu-muted">{item.body_bn}</span>
                )}
                <span className="mt-1 block text-[10px] text-sand-100/30">
                  {item.created_at
                    ? new Date(item.created_at).toLocaleString("bn-BD", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : ""}
                </span>
              </span>
            </>
          );

          return (
            <li key={item.id} className="flex items-start gap-1">
              <div className="min-w-0 flex-1">
                {item.link ? (
                  <Link
                    href={item.link}
                    onClick={() => markOne(item.id)}
                    className={`flex gap-2.5 rounded-xl border p-3 transition hover:border-mint/30 ${
                      item.is_read ? "border-white/5 bg-white/[0.01]" : "border-mint/20 bg-mint/[0.05]"
                    }`}
                  >
                    {content}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => markOne(item.id)}
                    className={`flex w-full gap-2.5 rounded-xl border p-3 text-left transition ${
                      item.is_read ? "border-white/5 bg-white/[0.01]" : "border-mint/20 bg-mint/[0.05]"
                    }`}
                  >
                    {content}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => void deleteOne(item.id)}
                aria-label="নোটিফিকেশন মুছুন"
                className="mt-3 shrink-0 rounded-full p-1.5 text-sand-100/40 transition hover:bg-red-500/10 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
