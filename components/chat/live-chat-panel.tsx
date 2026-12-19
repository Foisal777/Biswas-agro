"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Send, ShieldCheck, X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useRealtimeTable } from "@/lib/use-realtime";

/* ==========================================================================
   components/chat/live-chat-panel.tsx
   --------------------------------------------------------------------------
   Dedicated in-widget live chat screen opened when the customer clicks
   "সরাসরি কথা বলুন" inside ContactBubble. Splitting this into its own lazy
   chunk keeps the realtime / Supabase client completely out of the initial
   contact menu and off the critical mobile load path.
   ========================================================================== */

type ChatMessage = {
  id: string;
  role: "customer" | "staff";
  name: string | null;
  body: string;
  system: boolean;
  at: string;
};

type ChatState = {
  id: string;
  status: "open" | "claimed" | "closed";
  claimed_by_name: string | null;
  reply_window_min: number;
  last_customer_at: string;
  closed_reason: string | null;
  messages: ChatMessage[];
};

const GUEST_KEY_STORE = "ba_chat_guest";

function guestKey(): string {
  try {
    const existing = window.localStorage.getItem(GUEST_KEY_STORE);
    if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) return existing;
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const key = Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 32);
    window.localStorage.setItem(GUEST_KEY_STORE, key);
    return key;
  } catch {
    return "";
  }
}

export function LiveChatPanel({
  onBack,
  onClose,
}: {
  onBack: () => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const [chat, setChat] = useState<ChatState | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [guest, setGuest] = useState("");
  const scroller = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setGuest(guestKey());
    inputRef.current?.focus();
  }, []);

  const withGuest = useCallback(
    (path: string) =>
      guest ? `${path}${path.includes("?") ? "&" : "?"}guest=${encodeURIComponent(guest)}` : path,
    [guest]
  );

  const load = useCallback(async () => {
    if (!guest) return;
    try {
      const res = await fetch(withGuest("/api/support/chat"), { cache: "no-store" });
      const json = await res.json();
      if (json?.ok) setChat(json.data.chat ?? null);
    } catch {
      /* offline: keep the last transcript on screen */
    }
  }, [guest, withGuest]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeTable({
    table: "support_messages",
    enabled: Boolean(guest),
    pollMs: 15_000,
    onChange: () => void load(),
  });
  useRealtimeTable({
    table: "support_chats",
    enabled: Boolean(guest),
    pollMs: 0,
    onChange: () => void load(),
  });

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const sweep = setInterval(() => {
      fetch(withGuest("/api/support/chat"), { method: "DELETE" })
        .then(() => load())
        .catch(() => {});
    }, 60_000);
    return () => {
      clearInterval(tick);
      clearInterval(sweep);
    };
  }, [load, withGuest]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat?.messages.length]);

  const minutesLeft = useMemo(() => {
    if (!chat || chat.status === "closed") return null;
    const last = new Date(chat.last_customer_at).getTime();
    const elapsed = Math.max(0, (now - last) / 60000);
    return Math.max(0, Math.ceil(chat.reply_window_min - elapsed));
  }, [chat, now]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/support/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body,
          guest: guest || undefined,
          pagePath: window.location.pathname,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "বার্তা পাঠানো যায়নি");
      setText("");
      setChat(json.data.chat);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function endChat() {
    await fetch(withGuest("/api/support/chat"), { method: "PATCH" }).catch(() => {});
    setChat(null);
    void load();
  }

  const status = (() => {
    if (!chat) return null;
    if (chat.status === "closed") {
      return {
        tone: "muted" as const,
        text:
          chat.closed_reason === "timeout"
            ? t(
                "নির্ধারিত সময়ে উত্তর দেওয়া হয়নি — চ্যাটটি বন্ধ হয়েছে। আবার লিখলেই নতুন করে যুক্ত হব।",
                "Nobody answered in time, so this chat closed. Send a message to start again."
              )
            : t("চ্যাটটি বন্ধ হয়েছে।", "This chat is closed."),
      };
    }
    if (chat.status === "claimed") {
      const who = chat.claimed_by_name ?? t("আমাদের টিম", "our team");
      return {
        tone: "live" as const,
        text: t(
          `${who} আপনার চ্যাটটি নিয়েছেন — উত্তর আসছে।`,
          `${who} picked up your chat — a reply is coming.`
        ),
      };
    }
    return {
      tone: "wait" as const,
      text:
        minutesLeft !== null && minutesLeft <= 15
          ? t(
              `আপনার বার্তা টিমের কাছে পৌঁছেছে — সাধারণত কয়েক মিনিটে উত্তর আসে। ${minutesLeft} মিনিটে উত্তর না এলে চ্যাটটি বন্ধ হয়ে যাবে।`,
              `Your message reached the team — usually a few minutes. It closes in ${minutesLeft} min if nobody answers.`
            )
          : t("আপনার বার্তা টিমের কাছে পৌঁছেছে।", "Your message reached the team."),
    };
  })();

  return (
    <div className="flex max-h-[min(74vh,34rem)] flex-col">
      {/* chat page header with back arrow */}
      <div className="flex items-center justify-between gap-2 border-b border-neu-line/60 bg-neu-sunken/40 px-2.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label={t("পেছনে যান", "Back")}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-neu-ink hover:bg-neu-line/40"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </button>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[13px] font-bold text-neu-ink">
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#25D366]/70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#25D366]" />
              </span>
              {t("লাইভ চ্যাট", "Live chat")}
            </p>
            <p className="truncate text-[10.5px] text-neu-muted">
              {t("সত্যিকারের মানুষ উত্তর দেন", "A real person replies")}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("বন্ধ করুন", "Close")}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-neu-muted hover:bg-neu-line/40"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {/* full-height scrollable transcript */}
      <div ref={scroller} className="min-h-[14rem] flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-3">
        {!chat?.messages.length ? (
          <p className="rounded-xl bg-neu-sunken/50 px-3 py-2.5 text-[12px] leading-relaxed text-neu-muted">
            {t(
              "নিচে লিখুন — অর্ডার, পণ্য বা ডেলিভারি নিয়ে যেকোনো প্রশ্ন। চ্যাটে উত্তর দিলে এখানেই দেখতে পাবেন।",
              "Type below — anything about an order, a product or delivery. The answer appears right here."
            )}
          </p>
        ) : (
          chat.messages.map((m) =>
            m.system ? (
              <p key={m.id} className="text-center text-[10.5px] leading-relaxed text-neu-faint">
                {m.body}
              </p>
            ) : (
              <div
                key={m.id}
                className={`flex ${m.role === "customer" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed ${
                    m.role === "customer"
                      ? "bg-neu-accent text-white"
                      : "border border-neu-line/70 bg-neu-sunken/40 text-neu-ink"
                  }`}
                >
                  {m.role === "staff" ? (
                    <span className="mb-0.5 block text-[10px] font-bold opacity-70">
                      {m.name ?? t("টিম", "Team")}
                    </span>
                  ) : null}
                  {m.body}
                </div>
              </div>
            )
          )
        )}

        {chat && chat.status !== "closed" && chat.messages.length > 0 ? (
          <p className="flex items-center justify-center gap-1 pt-0.5 text-[10.5px] text-neu-faint">
            <ShieldCheck className="h-3 w-3" aria-hidden />
            {t("আপনার কথোপকথন শুধু আমাদের টিম দেখতে পান", "Only our team can see this conversation")}
          </p>
        ) : null}
      </div>

      {/* status strip */}
      {status ? (
        <p
          className={`border-t border-neu-line/60 px-3.5 py-2 text-[10.5px] leading-relaxed ${
            status.tone === "live"
              ? "bg-neu-accent/10 font-semibold text-neu-accent-strong"
              : status.tone === "wait"
                ? "text-neu-muted"
                : "text-neu-faint"
          }`}
        >
          {status.text}
        </p>
      ) : null}

      {error ? (
        <p className="border-t border-red-500/20 bg-red-500/10 px-3.5 py-2 text-[11px] text-red-600">
          {error}
        </p>
      ) : null}

      {/* composer — lives solely inside this live chat view */}
      <div className="border-t border-neu-line/60 p-2.5">
        <div className="flex items-end gap-1.5">
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            maxLength={2000}
            id="ba-chat-input"
            placeholder={t("আপনার প্রশ্ন লিখুন…", "Type your question…")}
            className="max-h-24 min-h-9 flex-1 resize-none rounded-xl border border-neu-line/70 bg-neu-bg px-3 py-2 text-[12.5px] text-neu-ink outline-none focus:border-neu-accent/60"
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending || !text.trim()}
            aria-label={t("পাঠান", "Send")}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-neu-accent text-white disabled:opacity-40"
          >
            <Send className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {chat && chat.status !== "closed" ? (
          <button
            type="button"
            onClick={() => void endChat()}
            className="mt-1.5 text-[10.5px] text-neu-faint underline-offset-2 hover:underline"
          >
            {t("চ্যাট শেষ করুন", "End chat")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
