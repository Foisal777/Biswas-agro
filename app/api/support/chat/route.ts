import { z } from "zod";
import { db, isDbConfigured } from "@/lib/db";
import {
  clientKey,
  created,
  currentUser,
  fail,
  handleError,
  limitGuardShared,
  ok,
  rateLimitShared,
  sanitizeText,
  tooMany,
} from "@/lib/api";
import { notifyAdmins } from "@/lib/notify";
import { adminHref } from "@/lib/paths";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   /api/support/chat — the customer's side of live chat
   --------------------------------------------------------------------------
   GET    ?guest=<key>       → live chat OR closed chat within 30 min
   POST   { body, ... }      → send a message (opens a chat on first message)
   POST   { action:"reopen"} → reopen a closed chat within 20 min of closing
   POST   { action:"rate" }  → rate a closed chat (satisfied/unsatisfied, 1–5★)
   PATCH  ?guest=<key>       → close my chat (returns it so 30-min history stays)
   DELETE ?guest=<key>       → auto-close sweep

   Closed chat visibility: customers see the transcript, rating form, and
   (for the first 20 min) a "reopen" button for 30 minutes after `closed_at`.
   Once 30 min pass, GET stops returning it automatically; the team/admin
   copy remains in /foisal/chats until a main admin deletes it.
   ========================================================================== */

/** New chats one client (IP) may open per window: each one pings every admin. */
const NEW_CHAT_PER_IP = 3;
const NEW_CHAT_WINDOW_MS = 30 * 60_000;
/** Site-wide ceiling on admin notifications for new/reopened chats per hour.
    Past it the chat still opens (staff see it in /foisal/chats); only the
    extra pings are dropped, so a flood cannot bury the notification feed. */
const CHAT_NOTIFY_PER_HOUR = 40;

async function mayNotifyAdmins(): Promise<boolean> {
  const r = await rateLimitShared("support-chat-notify-global", CHAT_NOTIFY_PER_HOUR, 60 * 60_000);
  return r.ok;
}

const GUEST_RE = /^[A-Za-z0-9_-]{16,64}$/;
/** How long the store may stay silent before the chat closes itself. */
const REPLY_WINDOW_MIN = 15;
/** How long a customer may reopen the same closed chat thread. */
const REOPEN_WINDOW_MIN = 20;
/** How long a customer continues to see their closed chat transcript & rating. */
const HISTORY_VISIBLE_MIN = 30;

const sendSchema = z.object({
  body: z.string().trim().min(1, "কিছু লিখুন").max(2000, "বার্তা ২০০০ অক্ষরের মধ্যে রাখুন"),
  guest: z.string().regex(GUEST_RE).optional(),
  pagePath: z.string().max(300).optional(),
  phone: z.string().max(30).optional(),
  name: z.string().max(80).optional(),
});

const reopenSchema = z.object({
  action: z.literal("reopen"),
  chatId: z.string().uuid(),
  guest: z.string().regex(GUEST_RE).optional(),
});

const rateSchema = z.object({
  action: z.literal("rate"),
  chatId: z.string().uuid(),
  guest: z.string().regex(GUEST_RE).optional(),
  sentiment: z.enum(["satisfied", "unsatisfied"]),
  rating: z.number().int().min(1).max(5).optional(),
  comment: z.string().trim().max(500).optional(),
});

type ChatRow = {
  id: string;
  user_id: string | null;
  guest_key: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  status: "open" | "claimed" | "closed";
  claimed_by: string | null;
  claimed_at: string | null;
  closed_at: string | null;
  closed_reason: string | null;
  reply_window_min: number;
  last_customer_at: string;
  last_staff_at: string | null;
  created_at: string;
  rating?: number | null;
  rating_sentiment?: "satisfied" | "unsatisfied" | null;
  rating_comment?: string | null;
  rated_at?: string | null;
  reopened_count?: number | null;
  last_reopened_at?: string | null;
};

type MessageRow = {
  id: string;
  author_role: "customer" | "staff";
  author_name: string | null;
  body: string;
  is_system: boolean;
  created_at: string;
};

/** Helper to update newer columns not yet present in generated database.types.ts. */
function chatsTable() {
  return db().from("support_chats") as unknown as {
    update: (values: Record<string, unknown>) => {
      eq: (col: string, val: string) => {
        select: (cols: string) => {
          single: () => Promise<{ data: ChatRow | null; error: unknown }>;
        };
      };
    };
  };
}

async function claimerName(id: string | null): Promise<string | null> {
  if (!id) return null;
  const { data } = await db().from("profiles").select("full_name").eq("id", id).maybeSingle();
  const name = (data?.full_name ?? "").trim();
  return name || null;
}

function shape(chat: ChatRow, messages: MessageRow[], staffName: string | null) {
  const closedMs = chat.closed_at ? new Date(chat.closed_at).getTime() : null;
  const reopenUntilMs = closedMs !== null ? closedMs + REOPEN_WINDOW_MIN * 60_000 : null;
  const historyExpiresMs = closedMs !== null ? closedMs + HISTORY_VISIBLE_MIN * 60_000 : null;
  const canReopen = chat.status === "closed" && reopenUntilMs !== null && Date.now() < reopenUntilMs;

  return {
    id: chat.id,
    status: chat.status,
    claimed_by_name: staffName,
    reply_window_min: chat.reply_window_min ?? REPLY_WINDOW_MIN,
    last_customer_at: chat.last_customer_at,
    closed_at: chat.closed_at,
    closed_reason: chat.closed_reason,
    reopen_until: reopenUntilMs !== null ? new Date(reopenUntilMs).toISOString() : null,
    history_expires_at: historyExpiresMs !== null ? new Date(historyExpiresMs).toISOString() : null,
    can_reopen: canReopen,
    rating: chat.rating ?? null,
    rating_sentiment: chat.rating_sentiment ?? null,
    rating_comment: chat.rating_comment ?? null,
    rated_at: chat.rated_at ?? null,
    reopened_count: chat.reopened_count ?? 0,
    messages: messages.map((m) => ({
      id: m.id,
      role: m.author_role,
      name: m.author_name,
      body: m.body,
      system: m.is_system,
      at: m.created_at,
    })),
  };
}

async function loadMessages(chatId: string): Promise<MessageRow[]> {
  const { data } = await db()
    .from("support_messages")
    .select("id, author_role, author_name, body, is_system, created_at")
    .eq("chat_id", chatId)
    .order("created_at", { ascending: true })
    .limit(300);
  return (data ?? []) as MessageRow[];
}

async function findLiveChat(userId: string | null, guest: string | null) {
  let query = db().from("support_chats").select("*").neq("status", "closed");
  query = userId ? query.eq("user_id", userId) : query.eq("guest_key", guest ?? "__none__");
  const { data } = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
  return (data ?? null) as ChatRow | null;
}

/** Live chat if open/claimed; otherwise the most recent closed chat within 30 min. */
async function findVisibleChat(userId: string | null, guest: string | null) {
  const live = await findLiveChat(userId, guest);
  if (live) return live;

  const cutoff = new Date(Date.now() - HISTORY_VISIBLE_MIN * 60_000).toISOString();
  let query = db()
    .from("support_chats")
    .select("*")
    .eq("status", "closed")
    .gte("closed_at", cutoff);
  query = userId ? query.eq("user_id", userId) : query.eq("guest_key", guest ?? "__none__");
  const { data } = await query.order("closed_at", { ascending: false }).limit(1).maybeSingle();
  return (data ?? null) as ChatRow | null;
}

function ownsChat(chat: ChatRow, userId: string | null, guest: string | null): boolean {
  if (chat.user_id) return Boolean(userId && chat.user_id === userId);
  return Boolean(guest && chat.guest_key === guest);
}

export async function GET(req: Request) {
  try {
    if (!isDbConfigured()) return ok({ chat: null });

    const url = new URL(req.url);
    const guest = url.searchParams.get("guest");
    if (guest && !GUEST_RE.test(guest)) return fail("সঠিক চ্যাট আইডি দিন", 400);

    const user = await currentUser();
    if (!user && !guest) return ok({ chat: null });

    const chat = await findVisibleChat(user?.id ?? null, guest);
    if (!chat) return ok({ chat: null });

    const [messages, staff] = await Promise.all([loadMessages(chat.id), claimerName(chat.claimed_by)]);
    return ok({ chat: shape(chat, messages, staff) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    if (!isDbConfigured()) return fail("চ্যাট এখনো চালু হয়নি", 503);

    // Shared across instances, keyed on the platform-supplied client IP.
    const limited = await rateLimitShared(clientKey(req, "support-chat-send"), 25, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const raw = (await req.json().catch(() => ({}))) as { action?: unknown };

    // ── Reopen a recently closed chat (within 20 minutes) ───────────────────
    if (raw?.action === "reopen") {
      const parsed = reopenSchema.safeParse(raw);
      if (!parsed.success) return fail("অনুরোধ সঠিক নয়", 422);
      const user = await currentUser();
      const guest = parsed.data.guest ?? null;
      if (!user && !guest) return fail("চ্যাটটি খুঁজে পাওয়া যায়নি", 404);

      const { data: chatRow } = await db()
        .from("support_chats")
        .select("*")
        .eq("id", parsed.data.chatId)
        .maybeSingle();
      const chat = chatRow as ChatRow | null;
      if (!chat || !ownsChat(chat, user?.id ?? null, guest)) return fail("চ্যাটটি খুঁজে পাওয়া যায়নি", 404);

      // Already live (e.g. double-click): simply return current state.
      if (chat.status !== "closed") {
        const [messages, staff] = await Promise.all([loadMessages(chat.id), claimerName(chat.claimed_by)]);
        return ok({ chat: shape(chat, messages, staff) });
      }

      const closedMs = chat.closed_at ? new Date(chat.closed_at).getTime() : 0;
      if (!closedMs || Date.now() > closedMs + REOPEN_WINDOW_MIN * 60_000) {
        return fail("২০ মিনিটের সময়সীমা শেষ হয়েছে — অনুগ্রহ করে নতুন চ্যাট শুরু করুন।", 410);
      }

      // If another live chat already exists for this caller, return it instead.
      const existingLive = await findLiveChat(user?.id ?? null, guest);
      if (existingLive && existingLive.id !== chat.id) {
        const [messages, staff] = await Promise.all([
          loadMessages(existingLive.id),
          claimerName(existingLive.claimed_by),
        ]);
        return ok({ chat: shape(existingLive, messages, staff) });
      }

      const nowIso = new Date().toISOString();
      const { data: updated, error } = await chatsTable()
        .update({
          status: "open",
          closed_at: null,
          closed_by: null,
          closed_reason: null,
          claimed_by: null,
          claimed_at: null,
          last_customer_at: nowIso,
          reopened_count: (chat.reopened_count ?? 0) + 1,
          last_reopened_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", chat.id)
        .select("*")
        .single();
      if (error || !updated) throw error ?? new Error("চ্যাট পুনরায় চালু করা যায়নি");

      await db().from("support_messages").insert({
        chat_id: chat.id,
        author_role: "staff",
        author_id: user?.id ?? null,
        body: "কাস্টমার পুনরায় চ্যাটটি চালু করেছেন।",
        is_system: true,
      });

      if (await mayNotifyAdmins()) {
        await notifyAdmins({
          kind: "system",
          title: "লাইভ চ্যাট পুনরায় চালু হয়েছে",
          body: `${chat.customer_name ?? "একজন কাস্টমার"} আগের চ্যাটটি আবার শুরু করেছেন।`,
          link: adminHref("chats"),
          meta: { chat_id: chat.id },
        }).catch(() => {});
      }

      const messages = await loadMessages(chat.id);
      return ok({ chat: shape(updated, messages, null) });
    }

    // ── Rate a closed chat (within 30-min visibility window) ────────────────
    if (raw?.action === "rate") {
      const parsed = rateSchema.safeParse(raw);
      if (!parsed.success) return fail("রেটিং তথ্য সঠিক নয়", 422);
      const user = await currentUser();
      const guest = parsed.data.guest ?? null;
      if (!user && !guest) return fail("চ্যাটটি খুঁজে পাওয়া যায়নি", 404);

      const { data: chatRow } = await db()
        .from("support_chats")
        .select("*")
        .eq("id", parsed.data.chatId)
        .maybeSingle();
      const chat = chatRow as ChatRow | null;
      if (!chat || !ownsChat(chat, user?.id ?? null, guest)) return fail("চ্যাটটি খুঁজে পাওয়া যায়নি", 404);
      if (chat.status !== "closed") return fail("চ্যাট শেষ হওয়ার পর রেটিং দিন", 409);

      const closedMs = chat.closed_at ? new Date(chat.closed_at).getTime() : 0;
      if (!closedMs || Date.now() > closedMs + HISTORY_VISIBLE_MIN * 60_000) {
        return fail("রেটিং দেওয়ার সময়সীমা শেষ হয়েছে", 410);
      }

      const sentiment = parsed.data.sentiment;
      const rating = parsed.data.rating ?? (sentiment === "satisfied" ? 5 : 2);
      const comment = parsed.data.comment ? sanitizeText(parsed.data.comment, 500) : null;
      const nowIso = new Date().toISOString();

      const { data: updated, error } = await chatsTable()
        .update({
          rating,
          rating_sentiment: sentiment,
          rating_comment: comment || null,
          rated_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", chat.id)
        .select("*")
        .single();
      if (error || !updated) throw error ?? new Error("রেটিং সংরক্ষণ করা যায়নি");

      const [messages, staff] = await Promise.all([loadMessages(chat.id), claimerName(updated.claimed_by)]);
      return ok({ chat: shape(updated, messages, staff) });
    }

    // ── Send a normal message (creates chat if none is live) ────────────────
    const parsed = sendSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return fail(first?.message ?? "বার্তাটি সঠিক নয়", 422);
    }
    const { body, guest, pagePath, phone, name } = parsed.data;

    const user = await currentUser();
    if (!user && !guest) return fail("চ্যাট শুরু করতে আগে পেজটি রিলোড করুন", 400);

    const clean = sanitizeText(body, 2000);
    if (!clean) return fail("বার্তাটি খালি", 422);

    let chat = await findLiveChat(user?.id ?? null, guest ?? null);

    if (!chat) {
      /* A fresh guest key costs nothing, so cap NEW chats per client IP (and
         per account when signed in) in the shared store. */
      const newChat = await rateLimitShared(clientKey(req, "support-chat-new"), NEW_CHAT_PER_IP, NEW_CHAT_WINDOW_MS);
      if (!newChat.ok) return tooMany(newChat.retryAfter);
      if (user) {
        const perUser = await rateLimitShared(`support-chat-new-user:${user.id}`, NEW_CHAT_PER_IP, NEW_CHAT_WINDOW_MS);
        if (!perUser.ok) return tooMany(perUser.retryAfter);
      }

      const { data: profile } = user
        ? await db().from("profiles").select("full_name, phone, email").eq("id", user.id).maybeSingle()
        : { data: null };

      const insert = {
        user_id: user?.id ?? null,
        guest_key: user ? null : (guest as string),
        customer_name: sanitizeText(name ?? profile?.full_name ?? "", 80) || null,
        customer_phone: sanitizeText(phone ?? profile?.phone ?? "", 30) || null,
        customer_email: profile?.email ?? user?.email ?? null,
        page_path: pagePath ? sanitizeText(pagePath, 300) : null,
        subject: clean.slice(0, 120),
        reply_window_min: REPLY_WINDOW_MIN,
      };

      const { data, error } = await db().from("support_chats").insert(insert).select("*").single();

      if (error) {
        if ((error as { code?: string }).code === "23505") {
          chat = await findLiveChat(user?.id ?? null, guest ?? null);
        }
        if (!chat) throw error;
      } else {
        chat = data as ChatRow;

        if (await mayNotifyAdmins()) {
          await notifyAdmins({
            kind: "system",
            title: "নতুন লাইভ চ্যাট",
            body: `${insert.customer_name ?? "একজন কাস্টমার"}: ${insert.subject}`,
            link: adminHref("chats"),
            meta: { chat_id: chat.id, page: insert.page_path },
          }).catch(() => {});
        }
      }
    }

    const { data: message, error: msgError } = await db()
      .from("support_messages")
      .insert({
        chat_id: chat.id,
        author_role: "customer",
        author_id: user?.id ?? null,
        author_name: sanitizeText(name ?? "", 80) || "কাস্টমার",
        body: clean,
      })
      .select("id, author_role, author_name, body, is_system, created_at")
      .single();

    if (msgError) throw msgError;

    const messages = await loadMessages(chat.id);
    const staff = await claimerName(chat.claimed_by);
    return created({ chat: shape(chat, messages, staff), message });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  try {
    if (!isDbConfigured()) return fail("চ্যাট এখনো চালু হয়নি", 503);
    const guard = await limitGuardShared(req, "support-chat-close", 20, 60_000);
    if (guard) return guard;

    const url = new URL(req.url);
    const guest = url.searchParams.get("guest");
    const user = await currentUser();
    if (!user && !guest) return fail("কোনো চ্যাট নেই", 404);

    const chat = await findLiveChat(user?.id ?? null, guest);
    if (!chat) return ok({ closed: true, chat: null });

    if (!ownsChat(chat, user?.id ?? null, guest)) return fail("এই চ্যাটটি আপনার নয়", 403);

    const nowIso = new Date().toISOString();
    const { data: updated, error } = await chatsTable()
      .update({ status: "closed", closed_at: nowIso, closed_reason: "customer", updated_at: nowIso })
      .eq("id", chat.id)
      .select("*")
      .single();
    if (error || !updated) throw error ?? new Error("চ্যাটটি বন্ধ করা যায়নি");

    await db().from("support_messages").insert({
      chat_id: chat.id,
      author_role: "staff",
      author_id: user?.id ?? null,
      body: "কাস্টমার চ্যাটটি শেষ করেছেন।",
      is_system: true,
    });

    const [messages, staff] = await Promise.all([loadMessages(chat.id), claimerName(updated.claimed_by)]);
    return ok({ closed: true, chat: shape(updated, messages, staff) });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * The auto-close sweep. The customer's widget calls this periodically while open.
 */
export async function DELETE(req: Request) {
  try {
    if (!isDbConfigured()) return ok({ closed: 0 });
    // Unauthenticated: keep it cheap to call but not free to spam.
    const guard = await limitGuardShared(req, "support-chat-sweep", 30, 60_000);
    if (guard) return guard;
    const { data, error } = await db().rpc("chat_sweep" as never);
    if (error) throw error;
    return ok((data as { closed?: number } | null) ?? { closed: 0 });
  } catch (error) {
    return handleError(error);
  }
}
