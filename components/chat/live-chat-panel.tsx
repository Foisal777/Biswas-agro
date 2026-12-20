"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronUp,
  Clock,
  RotateCcw,
  Send,
  ShieldCheck,
  Star,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useRealtimeTable } from "@/lib/use-realtime";

/* ==========================================================================
   components/chat/live-chat-panel.tsx
   --------------------------------------------------------------------------
   Customer live-chat widget with:
     • 30-min post-close history visibility (auto-clears after 30 min)
     • 20-min "Open chat again" reopen button (resumes same conversation)
     • Post-close rating card (Satisfied / Unsatisfied + 1–5★ + optional note)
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
  closed_at: string | null;
  closed_reason: string | null;
  reopen_until: string | null;
  history_expires_at: string | null;
  can_reopen: boolean;
  rating: number | null;
  rating_sentiment: "satisfied" | "unsatisfied" | null;
  rating_comment: string | null;
  rated_at: string | null;
  messages: ChatMessage[];
};

const GUEST_KEY_STORE = "ba_chat_guest";
/** Keep the compact widget clean by rendering the latest messages first;
    older messages stay a tap away (and scroll seamlessly inside the box). */
const INITIAL_VISIBLE_MESSAGES = 6;
const LOAD_MORE_STEP = 12;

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
  const [reopening, setReopening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [guest, setGuest] = useState("");

  // Rating state for closed chats
  const [sentiment, setSentiment] = useState<"satisfied" | "unsatisfied" | null>(null);
  const [stars, setStars] = useState<number>(5);
  const [comment, setComment] = useState("");
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingSaved, setRatingSaved] = useState(false);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_MESSAGES);

  const scroller = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevChatIdRef = useRef<string | null>(null);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const prevStatusRef = useRef<ChatState["status"] | null>(null);
  const prependAnchorRef = useRef<number | null>(null);
  const forceBottomRef = useRef(false);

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

  // Sync saved rating state whenever chat changes
  useEffect(() => {
    if (!chat) {
      setSentiment(null);
      setStars(5);
      setComment("");
      setRatingSaved(false);
      return;
    }
    if (chat.rated_at) {
      setSentiment(chat.rating_sentiment);
      setStars(chat.rating ?? (chat.rating_sentiment === "unsatisfied" ? 2 : 5));
      setComment(chat.rating_comment ?? "");
      setRatingSaved(true);
    } else {
      setRatingSaved(false);
    }
  }, [chat]);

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

  // Auto-hide closed chat history once the 30-min visibility window expires.
  useEffect(() => {
    if (!chat || chat.status !== "closed" || !chat.history_expires_at) return;
    if (now >= new Date(chat.history_expires_at).getTime()) {
      setChat(null);
    }
  }, [chat, now]);

  // Reset progressive message window when switching to a different chat thread.
  const chatId = chat?.id ?? null;
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_MESSAGES);
    prependAnchorRef.current = null;
  }, [chatId]);

  // Preserve reading position when prepending older messages; scroll to latest
  // on initial load, thread switch, status change to closed, or new messages
  // when already near the bottom.
  const totalMessages = chat?.messages.length ?? 0;
  const lastMsgId = totalMessages > 0 ? chat!.messages[totalMessages - 1].id : null;
  const chatStatus = chat?.status ?? null;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;

    const chatChanged = prevChatIdRef.current !== chatId;
    const msgAppended = lastMsgId !== prevLastMsgIdRef.current;
    const statusChanged = prevStatusRef.current !== chatStatus;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 96;

    prevChatIdRef.current = chatId;
    prevLastMsgIdRef.current = lastMsgId;
    prevStatusRef.current = chatStatus;

    if (prependAnchorRef.current !== null) {
      const delta = el.scrollHeight - prependAnchorRef.current;
      el.scrollTop = Math.max(0, el.scrollTop + delta);
      prependAnchorRef.current = null;
      return;
    }

    if (chatChanged || forceBottomRef.current || statusChanged || (msgAppended && nearBottom)) {
      el.scrollTop = el.scrollHeight;
      forceBottomRef.current = false;
    }
  }, [chatId, lastMsgId, chatStatus, visibleCount]);

  const hiddenCount = Math.max(0, totalMessages - visibleCount);
  const visibleMessages = useMemo(() => {
    const list = chat?.messages ?? [];
    if (list.length <= visibleCount) return list;
    return list.slice(list.length - visibleCount);
  }, [chat?.messages, visibleCount]);

  const loadOlderMessages = () => {
    const el = scroller.current;
    if (el) prependAnchorRef.current = el.scrollHeight;
    setVisibleCount((prev) => prev + LOAD_MORE_STEP);
  };

  const minutesLeft = useMemo(() => {
    if (!chat || chat.status === "closed") return null;
    const last = new Date(chat.last_customer_at).getTime();
    const elapsed = Math.max(0, (now - last) / 60000);
    return Math.max(0, Math.ceil(chat.reply_window_min - elapsed));
  }, [chat, now]);

  const historyMinutesLeft = useMemo(() => {
    if (!chat || chat.status !== "closed" || !chat.history_expires_at) return null;
    const ms = new Date(chat.history_expires_at).getTime() - now;
    return Math.max(0, Math.ceil(ms / 60_000));
  }, [chat, now]);

  const reopenMinutesLeft = useMemo(() => {
    if (!chat || chat.status !== "closed" || !chat.reopen_until) return 0;
    const ms = new Date(chat.reopen_until).getTime() - now;
    return Math.max(0, Math.ceil(ms / 60_000));
  }, [chat, now]);

  const canReopenNow = Boolean(chat && chat.status === "closed" && reopenMinutesLeft > 0);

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
      forceBottomRef.current = true;
      setChat(json.data.chat);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function endChat() {
    setError(null);
    try {
      const res = await fetch(withGuest("/api/support/chat"), { method: "PATCH" });
      const json = await res.json();
      if (json?.ok && json.data?.chat) {
        setChat(json.data.chat as ChatState);
      } else {
        void load();
      }
    } catch {
      void load();
    }
  }

  async function reopenChat() {
    if (!chat || reopening) return;
    setReopening(true);
    setError(null);
    try {
      const res = await fetch("/api/support/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reopen",
          chatId: chat.id,
          guest: guest || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "চ্যাট পুনরায় চালু করা যায়নি");
      setChat(json.data.chat as ChatState);
      setTimeout(() => inputRef.current?.focus(), 60);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setReopening(false);
    }
  }

  async function submitRating(nextSentiment?: "satisfied" | "unsatisfied") {
    if (!chat || ratingBusy) return;
    const chosen = nextSentiment ?? sentiment;
    if (!chosen) return;
    setRatingBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/support/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rate",
          chatId: chat.id,
          guest: guest || undefined,
          sentiment: chosen,
          rating: nextSentiment ? (nextSentiment === "satisfied" ? Math.max(stars, 4) : Math.min(stars, 2)) : stars,
          comment: comment.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "রেটিং পাঠানো যায়নি");
      setChat(json.data.chat as ChatState);
      setRatingSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRatingBusy(false);
    }
  }

  const status = (() => {
    if (!chat) return null;
    if (chat.status === "closed") {
      return {
        tone: "muted" as const,
        text:
          chat.closed_reason === "timeout"
            ? t(
                `নির্ধারিত সময়ে উত্তর দেওয়া হয়নি — চ্যাটটি বন্ধ হয়েছে।${historyMinutesLeft ? ` এই হিস্ট্রি ${historyMinutesLeft} মিনিট পর মুছে যাবে।` : ""}`,
                `Nobody answered in time, so this chat closed.${historyMinutesLeft ? ` History clears in ${historyMinutesLeft} min.` : ""}`
              )
            : t(
                `চ্যাটটি বন্ধ হয়েছে।${historyMinutesLeft ? ` এই হিস্ট্রি ${historyMinutesLeft} মিনিট পর আপনার এখান থেকে অটো মুছে যাবে।` : ""}`,
                `This chat is closed.${historyMinutesLeft ? ` History auto-clears here in ${historyMinutesLeft} min.` : ""}`
              ),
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
    <div className="flex h-[clamp(16rem,56dvh,24.5rem)] max-h-[calc(100dvh-4.75rem)] flex-col sm:h-[clamp(19rem,62dvh,26.5rem)] sm:max-h-[calc(100dvh-6rem)]">
      {/* chat header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-neu-line/60 bg-neu-sunken/40 px-2.5 py-2">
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
                <span
                  className={`absolute inline-flex h-full w-full rounded-full ${
                    chat?.status === "closed" ? "bg-neu-faint/40" : "animate-ping bg-[#25D366]/70"
                  }`}
                />
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    chat?.status === "closed" ? "bg-neu-faint" : "bg-[#25D366]"
                  }`}
                />
              </span>
              {t("লাইভ চ্যাট", "Live chat")}
            </p>
            <p className="truncate text-[10.5px] text-neu-muted">
              {chat?.status === "closed" && historyMinutesLeft !== null
                ? t(`হিস্ট্রি ${historyMinutesLeft} মিনিট পর্যন্ত থাকবে`, `History visible for ${historyMinutesLeft}m`)
                : t("সত্যিকারের মানুষ উত্তর দেন", "A real person replies")}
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

      {/* scrollable transcript + post-close feedback */}
      <div
        ref={scroller}
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] px-2.5 py-2.5"
      >
        {!chat?.messages.length ? (
          <p className="rounded-xl bg-neu-sunken/50 px-3 py-2 text-[12px] leading-relaxed text-neu-muted">
            {t(
              "নিচে লিখুন — অর্ডার, পণ্য বা ডেলিভারি নিয়ে যেকোনো প্রশ্ন। চ্যাটে উত্তর দিলে এখানেই দেখতে পাবেন।",
              "Type below — anything about an order, a product or delivery. The answer appears right here."
            )}
          </p>
        ) : (
          <>
            {hiddenCount > 0 ? (
              <div className="flex justify-center pb-1">
                <button
                  type="button"
                  onClick={loadOlderMessages}
                  className="inline-flex items-center gap-1 rounded-full border border-neu-line/80 bg-neu-sunken/70 px-3 py-1 text-[10.5px] font-semibold text-neu-accent-strong transition hover:bg-neu-accent/10 active:scale-[0.98]"
                >
                  <ChevronUp className="h-3 w-3" aria-hidden />
                  {t(
                    `আগের মেসেজ দেখুন (${hiddenCount})`,
                    `Load previous (${hiddenCount})`
                  )}
                </button>
              </div>
            ) : null}
            {visibleMessages.map((m) =>
              m.system ? (
                <p key={m.id} className="text-center text-[10.5px] leading-snug text-neu-faint">
                  {m.body}
                </p>
              ) : (
                <div
                  key={m.id}
                  className={`flex ${m.role === "customer" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-2.5 py-1.5 text-[12px] leading-relaxed ${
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
            )}
          </>
        )}

        {/* Closed-chat feedback card: Satisfied / Unsatisfied + 1-5 stars + comment */}
        {chat && chat.status === "closed" ? (
          <div className="mt-2 rounded-2xl border border-neu-line/70 bg-neu-sunken/45 p-2.5">
            {ratingSaved ? (
              <div className="space-y-1 text-center">
                <p className="text-[12px] font-bold text-neu-accent-strong">
                  {t("ধন্যবাদ! আপনার মতামত সংরক্ষিত হয়েছে।", "Thank you! Your feedback has been saved.")}
                </p>
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-neu-muted">
                  <span>
                    {chat.rating_sentiment === "satisfied"
                      ? t("সন্তুষ্ট (ভালো)", "Satisfied")
                      : t("অসন্তুষ্ট (খারাপ)", "Unsatisfied")}
                  </span>
                  {chat.rating ? (
                    <span className="inline-flex items-center gap-0.5 font-semibold text-amber-600">
                      <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                      {chat.rating}/5
                    </span>
                  ) : null}
                </div>
                {chat.rating_comment ? (
                  <p className="text-[11px] italic text-neu-muted">“{chat.rating_comment}”</p>
                ) : null}
                <button
                  type="button"
                  onClick={() => setRatingSaved(false)}
                  className="text-[10.5px] font-semibold text-neu-accent-strong underline-offset-2 hover:underline"
                >
                  {t("মতামত বদলান", "Edit rating")}
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-center text-[11.5px] font-bold text-neu-ink">
                  {t("আমাদের সেবা কেমন লেগেছে?", "How was our support?")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSentiment("satisfied");
                      setStars((prev) => (prev >= 4 ? prev : 5));
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11.5px] font-semibold transition ${
                      sentiment === "satisfied"
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700"
                        : "border-neu-line/70 bg-neu-bg text-neu-ink hover:bg-white/60"
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    {t("ভালো (Satisfied)", "Satisfied")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSentiment("unsatisfied");
                      setStars((prev) => (prev <= 2 ? prev : 2));
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11.5px] font-semibold transition ${
                      sentiment === "unsatisfied"
                        ? "border-red-500/50 bg-red-500/15 text-red-700"
                        : "border-neu-line/70 bg-neu-bg text-neu-ink hover:bg-white/60"
                    }`}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                    {t("খারাপ (Unsatisfied)", "Unsatisfied")}
                  </button>
                </div>

                {sentiment ? (
                  <>
                    <div className="flex items-center justify-center gap-1">
                      {[1, 2, 3, 4, 5].map((value) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => {
                            setStars(value);
                            setSentiment(value >= 3 ? "satisfied" : "unsatisfied");
                          }}
                          aria-label={`${value} star`}
                          className="p-0.5"
                        >
                          <Star
                            className={`h-5 w-5 transition ${
                              value <= stars
                                ? "fill-amber-400 text-amber-500"
                                : "text-neu-line hover:text-amber-400"
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <textarea
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      rows={2}
                      maxLength={500}
                      placeholder={t("কোনো মন্তব্য থাকলে লিখুন (ঐচ্ছিক)…", "Optional comment…")}
                      className="w-full resize-none rounded-xl border border-neu-line/70 bg-neu-bg px-2.5 py-1.5 text-[11.5px] text-neu-ink outline-none focus:border-neu-accent/60"
                    />
                    <button
                      type="button"
                      disabled={ratingBusy}
                      onClick={() => void submitRating()}
                      className="w-full rounded-xl bg-neu-accent py-2 text-[12px] font-semibold text-white transition hover:bg-neu-accent-strong disabled:opacity-50"
                    >
                      {ratingBusy ? t("সংরক্ষণ হচ্ছে…", "Saving…") : t("রেটিং পাঠান", "Submit rating")}
                    </button>
                  </>
                ) : null}
              </div>
            )}

            {/* Reopen button (within 20 minutes of closing) */}
            {canReopenNow ? (
              <div className="mt-2.5 border-t border-neu-line/50 pt-2.5">
                <button
                  type="button"
                  disabled={reopening}
                  onClick={() => void reopenChat()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-neu-accent/40 bg-neu-accent/10 py-2 text-[12px] font-semibold text-neu-accent-strong transition hover:bg-neu-accent/20 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {reopening
                    ? t("চালু হচ্ছে…", "Reopening…")
                    : t("আবার কথা বলুন (Open chat again)", "Open chat again")}
                </button>
                <p className="mt-1 flex items-center justify-center gap-1 text-[10px] text-neu-faint">
                  <Clock className="h-2.5 w-2.5" />
                  {t(
                    `${reopenMinutesLeft} মিনিটের মধ্যে এই চ্যাটটি পুনরায় চালু করতে পারবেন`,
                    `You can reopen this chat for ${reopenMinutesLeft} more min`
                  )}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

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
          className={`shrink-0 border-t border-neu-line/60 px-3 py-1.5 text-[10.5px] leading-snug ${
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
        <p className="shrink-0 border-t border-red-500/20 bg-red-500/10 px-3 py-1.5 text-[11px] text-red-600">
          {error}
        </p>
      ) : null}

      {/* composer — live chat sends normally; closed chat allows starting a fresh chat */}
      <div className="shrink-0 border-t border-neu-line/60 p-2">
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
            placeholder={
              chat?.status === "closed"
                ? t("নতুন চ্যাট শুরু করতে লিখুন…", "Write to start a new chat…")
                : t("আপনার প্রশ্ন লিখুন…", "Type your question…")
            }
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
