"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Headset, MessageCircle, Phone, X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useStoreInfo } from "@/lib/store-info";
import { BackToTop } from "@/components/ui";

/* Lazy-load the live chat screen (and its Supabase realtime dependency) only
   when the customer actually taps "সরাসরি কথা বলুন". */
const LiveChatPanel = dynamic(
  () => import("@/components/chat/live-chat-panel").then((m) => m.LiveChatPanel),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-[16rem] place-items-center px-4 py-6 text-[12.5px] text-neu-muted">
        চ্যাট লোড হচ্ছে…
      </div>
    ),
  }
);

/* ==========================================================================
   components/chat/contact-bubble.tsx
   --------------------------------------------------------------------------
   Floating draggable support bubble. `pos` always tracks the 48×48 button
   itself (never the optional "সাপোর্ট" pill, which is positioned absolutely
   inward toward the viewport center) so dragging/docking to any edge or
   resizing the window can never push the button off-screen or behind the
   scrollbar.
   ========================================================================== */

const BUBBLE_POS_KEY = "ba_bubble_pos";
const BUBBLE_SIZE = 48;
const BUBBLE_PAD = 12;

function viewportSize() {
  const w = document.documentElement?.clientWidth || window.innerWidth;
  const h = window.visualViewport?.height || window.innerHeight;
  return { w, h };
}

function clampBubble(x: number, y: number, size = BUBBLE_SIZE) {
  const { w, h } = viewportSize();
  const maxX = Math.max(BUBBLE_PAD, w - size - BUBBLE_PAD);
  const maxY = Math.max(BUBBLE_PAD, h - size - BUBBLE_PAD);
  return {
    x: Math.round(Math.min(Math.max(BUBBLE_PAD, x), maxX)),
    y: Math.round(Math.min(Math.max(BUBBLE_PAD, y), maxY)),
  };
}

export function ContactBubble({ openChatRequest = 0 }: { openChatRequest?: number }) {
  const { t } = useLocale();
  const store = useStoreInfo();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"menu" | "chat">("menu");
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const handledOpenReq = useRef(0);

  useEffect(() => {
    if (openChatRequest <= handledOpenReq.current) return;
    handledOpenReq.current = openChatRequest;
    setView("chat");
    setOpen(true);
  }, [openChatRequest]);

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [labelOnRight, setLabelOnRight] = useState(false);
  const [dragging, setDragging] = useState(false);
  const latestPosRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const dragStart = useRef<{ dx: number; dy: number; x: number; y: number } | null>(null);

  const applyPos = (next: { x: number; y: number }) => {
    const clamped = clampBubble(next.x, next.y);
    latestPosRef.current = clamped;
    setPos(clamped);
    const { w } = viewportSize();
    setLabelOnRight(clamped.x + BUBBLE_SIZE / 2 < w / 2);
    return clamped;
  };

  /* Restore saved position (clamped to current viewport so previously
     off-screen values recover automatically). */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(BUBBLE_POS_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { x?: number; y?: number };
      if (typeof saved.x === "number" && typeof saved.y === "number") {
        if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
          const clamped = applyPos({ x: saved.x, y: saved.y });
          localStorage.setItem(BUBBLE_POS_KEY, JSON.stringify(clamped));
        }
      }
    } catch {
      /* ignore corrupt storage */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Re-clamp whenever the viewport resizes or rotates. */
  useEffect(() => {
    const onResize = () => {
      const current = latestPosRef.current;
      if (!current) return;
      const clamped = applyPos(current);
      try {
        localStorage.setItem(BUBBLE_POS_KEY, JSON.stringify(clamped));
      } catch {
        /* private mode */
      }
    };
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closePanel = () => {
    setOpen(false);
    setView("menu");
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const onBubblePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    dragStart.current = { dx: e.clientX - box.left, dy: e.clientY - box.top, x: e.clientX, y: e.clientY };
    movedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onBubblePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = dragStart.current;
    if (!start) return;
    if (!movedRef.current) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
      movedRef.current = true;
      setDragging(true);
    }
    applyPos({ x: e.clientX - start.dx, y: e.clientY - start.dy });
  };

  const onBubblePointerUp = () => {
    if (movedRef.current && latestPosRef.current) {
      const clamped = applyPos(latestPosRef.current);
      try {
        localStorage.setItem(BUBBLE_POS_KEY, JSON.stringify(clamped));
      } catch {
        /* private mode */
      }
    }
    dragStart.current = null;
    setDragging(false);
  };

  const waLink = `https://wa.me/${store.whatsapp}?text=${encodeURIComponent(
    t(`আসসালামু আলাইকুম, ${store.name} থেকে জানতে চাই।`, `Hello ${store.name_en}, I have a question.`)
  )}`;

  return (
    <>
      <BackToTop />

      {/* Render the open dialog outside the z-40 bubble wrapper so its z-[65]
          stacks cleanly above the sticky header (z-50) while staying beneath
          cart drawer, search dropdown, notification bell (z-[80]) & mobile nav (z-[90]). */}
      {open ? (
        <div
          role="dialog"
          aria-label={view === "chat" ? t("লাইভ চ্যাট", "Live chat") : t("কথা বলুন", "Talk to us")}
          className="print:hidden animate-fade-up fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[65] max-h-[calc(100dvh-4.75rem)] overflow-hidden rounded-2xl border border-neu-line/70 bg-neu-bg shadow-2xl sm:inset-x-auto sm:bottom-20 sm:right-4 sm:w-[22rem] sm:max-h-[calc(100dvh-6rem)]"
        >
          {view === "chat" ? (
            <LiveChatPanel onBack={() => setView("menu")} onClose={closePanel} />
          ) : (
            <>
              {/* header */}
              <div className="flex items-start justify-between gap-2 border-b border-neu-line/60 bg-neu-sunken/40 px-3.5 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[13px] font-bold text-neu-ink">
                    <Headset className="h-4 w-4 text-neu-accent" aria-hidden />
                    {t("কথা বলুন", "Talk to us")}
                  </p>
                  <p className="mt-0.5 text-[11px] text-neu-muted">
                    {t("সত্যিকারের মানুষ উত্তর দেন", "A real person replies")} · {t(store.hours_bn, store.hours_en)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closePanel}
                  aria-label={t("বন্ধ করুন", "Close")}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-neu-muted hover:bg-neu-line/40"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>

              {/* Live agent entry — opens dedicated in-widget chat view */}
              <div className="flex items-center justify-between gap-2 border-b border-neu-line/60 bg-leaf-500/[0.07] px-3.5 py-3">
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-neu-ink">
                  <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400/80" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
                  </span>
                  {t("লাইভ প্রতিনিধি এখন অনলাইনে", "A live agent is online")}
                </span>
                <button
                  type="button"
                  onClick={() => setView("chat")}
                  className="shrink-0 rounded-full bg-neu-accent px-3 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-neu-accent-strong"
                >
                  {t("সরাসরি কথা বলুন", "Talk live")}
                </button>
              </div>

              {/* Direct call and WhatsApp */}
              <div className="grid grid-cols-2 gap-2.5 p-3.5">
                <a
                  href={`tel:${store.phone}`}
                  className="rounded-xl border border-neu-line/70 px-3 py-2.5 transition hover:border-neu-accent/50"
                >
                  <span className="flex items-center gap-1.5 text-[10.5px] font-semibold text-neu-muted">
                    <Phone className="h-3.5 w-3.5 text-neu-accent" aria-hidden />
                    {t("সরাসরি কল", "Call")}
                  </span>
                  <span className="mt-1 block truncate text-[12.5px] font-bold tabular-nums text-neu-ink">
                    {store.phone_display}
                  </span>
                </a>
                <a
                  href={waLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl border border-neu-line/70 px-3 py-2.5 transition hover:border-neu-accent/60"
                >
                  <span className="flex items-center gap-1.5 text-[10.5px] font-semibold text-neu-muted">
                    <MessageCircle className="h-3.5 w-3.5 text-[#c2410c]" aria-hidden />
                    {t("হোয়াটসঅ্যাপ", "WhatsApp")}
                  </span>
                  <span className="mt-1 block truncate text-[12.5px] font-bold tabular-nums text-neu-ink">
                    {store.phone_display}
                  </span>
                </a>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* Fixed container matches the exact 48×48 button box so edge clamping
          always keeps the entire button inside the viewport. */}
      <div
        className={`print:hidden fixed z-40 h-12 w-12 ${open ? "hidden sm:block" : "block"}`}
        style={
          pos
            ? { left: pos.x, top: pos.y, bottom: "auto" }
            : {
                right: "max(0.85rem, env(safe-area-inset-right))",
                bottom: "calc(1rem + env(safe-area-inset-bottom))",
              }
        }
      >
        {!open ? (
          <span
            className={`pointer-events-none absolute top-1/2 hidden -translate-y-1/2 whitespace-nowrap rounded-full border border-neu-line/70 bg-neu-bg/95 px-3 py-1.5 text-[11px] font-semibold text-neu-ink shadow-lg sm:block ${
              labelOnRight ? "left-full ml-2" : "right-full mr-2"
            }`}
          >
            {t("সাপোর্ট", "Support")}
          </span>
        ) : null}
        <button
          ref={triggerRef}
          type="button"
          onPointerDown={onBubblePointerDown}
          onPointerMove={onBubblePointerMove}
          onPointerUp={onBubblePointerUp}
          onPointerCancel={onBubblePointerUp}
          onClick={() => {
            if (movedRef.current) return;
            if (open) {
              closePanel();
            } else {
              setView("menu");
              setOpen(true);
            }
          }}
          aria-label={t("যোগাযোগ ও লাইভ চ্যাট — টেনে যেকোনো জায়গায় রাখুন", "Contact and live chat — drag to move")}
          aria-expanded={open}
          title={t("টেনে সরাতে পারেন", "Drag to move")}
          className={`relative grid h-12 w-12 touch-none select-none place-items-center rounded-full text-white ring-1 ring-white/25 transition-transform ${
            open
              ? "bg-gradient-to-br from-forest-900 to-forest-950"
              : "bg-gradient-to-br from-[#c2410c] to-[#9a3412] shadow-[0_12px_30px_-8px_rgba(194,65,12,0.55)]"
          } ${dragging ? "scale-95 cursor-grabbing" : "cursor-grab hover:scale-105"}`}
        >
          {open ? <X className="h-5 w-5" aria-hidden /> : <Headset className="h-6 w-6" aria-hidden />}
        </button>
      </div>
    </>
  );
}
