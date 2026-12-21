import { z } from "zod";
import { db, isDbConfigured } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { currentUser, fail, handleError, ok, requirePermission, sanitizeText } from "@/lib/api";
import { can, isStaffRole } from "@/lib/permissions";
import { getRoleOverrides } from "@/lib/role-access";
import { notify } from "@/lib/notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   /api/foisal/chats — the team's side of live chat
   --------------------------------------------------------------------------
   GET    ?status=live|open|mine|all → queue + active chat's transcript
   POST   { action: "claim" }        → take ownership (only one wins)
   POST   { action: "reply" }        → send as staff (only the owner may)
   POST   { action: "close" }        → end the chat
   POST   { action: "sweep" }        → close timed-out chats
   DELETE ?chatId=<uuid>             → MAIN ADMIN ONLY: delete one chat
   DELETE ?scope=closed              → MAIN ADMIN ONLY: delete closed history
   DELETE ?scope=all&confirm=DELETE_ALL → MAIN ADMIN ONLY: wipe all history
   ========================================================================== */

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim"), chatId: z.string().uuid() }),
  z.object({ action: z.literal("reply"), chatId: z.string().uuid(), body: z.string().trim().min(1).max(2000) }),
  z.object({ action: z.literal("close"), chatId: z.string().uuid(), reason: z.enum(["staff", "customer"]).default("staff") }),
  z.object({ action: z.literal("sweep") }),
]);

type ChatRow = {
  id: string;
  user_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  page_path: string | null;
  subject: string | null;
  status: "open" | "claimed" | "closed";
  claimed_by: string | null;
  claimed_at: string | null;
  closed_reason: string | null;
  closed_at: string | null;
  last_customer_at: string;
  last_staff_at: string | null;
  reply_window_min: number;
  message_count: number;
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
  chat_id: string;
  author_role: "customer" | "staff";
  author_name: string | null;
  body: string;
  is_system: boolean;
  created_at: string;
};

function displayName(
  row:
    | {
        full_name?: string | null;
        name?: string | null;
        email?: string | null;
        user_metadata?: { full_name?: string | null } | null;
      }
    | null
): string {
  const candidates = [row?.full_name, row?.name, row?.user_metadata?.full_name];
  for (const candidate of candidates) {
    const value = (candidate ?? "").trim();
    if (value) return value;
  }
  return "টিম সদস্য";
}

async function staffNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean))) as string[];
  if (!unique.length) return new Map();
  const { data } = await db().from("profiles").select("id, full_name, email").in("id", unique);
  const map = new Map<string, string>();
  for (const row of data ?? []) map.set(row.id as string, displayName(row));
  return map;
}

function shapeChat(chat: ChatRow, names: Map<string, string>) {
  return {
    ...chat,
    claimed_by_name: chat.claimed_by ? (names.get(chat.claimed_by) ?? "টিম সদস্য") : null,
  };
}

export async function GET(req: Request) {
  try {
    const user = await currentUser();
    if (!user || !isStaffRole(user.role, user.customRole)) {
      return fail("এই পেজে ঢোকার অনুমতি নেই", 403);
    }
    const overrides = user.role === "admin" ? null : await getRoleOverrides();
    if (!can(user, "chats.handle", overrides)) {
      return fail("এই পেজে ঢোকার অনুমতি নেই", 403);
    }
    if (!isDbConfigured()) return ok({ chats: [], messages: [], me: user.id });

    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? "live";
    const chatId = url.searchParams.get("chatId");

    let query = db().from("support_chats").select("*");
    if (status === "open") query = query.eq("status", "open");
    else if (status === "mine") query = query.eq("claimed_by", user.id).neq("status", "closed");
    else if (status === "closed") query = query.eq("status", "closed");
    else if (status !== "all") query = query.neq("status", "closed");

    const { data, error } = await query
      .order("status", { ascending: true })
      .order("last_customer_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const chats = (data ?? []) as ChatRow[];
    const names = await staffNames(chats.map((c) => c.claimed_by));

    let messages: MessageRow[] = [];
    const openId = chatId && chats.some((c) => c.id === chatId) ? chatId : (chats[0]?.id ?? null);
    if (openId) {
      const { data: rows } = await db()
        .from("support_messages")
        .select("id, chat_id, author_role, author_name, body, is_system, created_at")
        .eq("chat_id", openId)
        .order("created_at", { ascending: true })
        .limit(400);
      messages = (rows ?? []) as MessageRow[];
    }

    return ok({
      chats: chats.map((c) => shapeChat(c, names)),
      messages,
      activeId: openId,
      me: user.id,
      canDelete: can(user, "records.delete", overrides),
      canLookup: can(user, "orders.lookup", overrides),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requirePermission("chats.handle");
    if (!isDbConfigured()) return fail("চ্যাট এখনো চালু হয়নি", 503);

    const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "অনুরোধ সঠিক নয়", 422);
    const input = parsed.data;

    if (input.action === "sweep") {
      const { data, error } = await db().rpc("chat_sweep" as never);
      if (error) throw error;
      return ok((data as { closed?: number } | null) ?? { closed: 0 });
    }

    const { data: chatRow, error: chatError } = await db()
      .from("support_chats")
      .select("*")
      .eq("id", input.chatId)
      .maybeSingle();
    if (chatError) throw chatError;
    if (!chatRow) return fail("চ্যাটটি পাওয়া যায়নি", 404);
    const chat = chatRow as ChatRow;

    if (input.action === "claim") {
      if (chat.status === "closed") return fail("চ্যাটটি ইতিমধ্যে বন্ধ", 409);

      const { data, error } = await db().rpc("chat_claim" as never, {
        p_chat: input.chatId,
        p_actor: user.id,
      } as never);
      if (error) throw error;
      const result = (data ?? {}) as { ok?: boolean; reason?: string; claimed_by_name?: string };

      if (!result.ok) {
        if (result.reason === "taken") {
          return fail(
            `${result.claimed_by_name ?? "অন্য একজন"} ইতিমধ্যে এই চ্যাটটি নিয়েছেন — আপনি দেখতে পারবেন, লিখতে পারবেন না।`,
            409
          );
        }
        if (result.reason === "closed") return fail("চ্যাটটি বন্ধ হয়ে গেছে", 409);
        return fail("চ্যাটটি নেওয়া যায়নি", 409);
      }

      await notify({
        userId: chat.user_id,
        kind: "system",
        title: "আপনার চ্যাটে সাড়া পাওয়া গেছে",
        body: `${result.claimed_by_name ?? "আমাদের টিম"} আপনার প্রশ্নটি নিয়েছেন — এখনই উত্তর দিচ্ছেন।`,
        link: "/contact",
      }).catch(() => {});

      return ok({ claimed_by: user.id, claimed_by_name: result.claimed_by_name ?? displayName(user) });
    }

    const isOwner = chat.claimed_by === user.id;
    const canOverride = user.role === "admin" || user.role === "manager";
    if (!isOwner && !canOverride && input.action !== "close") {
      return fail(
        chat.claimed_by
          ? "এই চ্যাটটি অন্য একজন নিয়েছেন — আপনি শুধু দেখতে পারবেন।"
          : "আগে চ্যাটটি নিন (গ্রহণ করুন), তারপর উত্তর দিন।",
        403
      );
    }

    if (input.action === "reply") {
      if (chat.status === "closed") return fail("চ্যাটটি বন্ধ — নতুন চ্যাট শুরু হলে উত্তর দেওয়া যাবে", 409);

      const clean = sanitizeText(input.body, 2000);
      if (!clean) return fail("বার্তাটি খালি", 422);

      const { data: message, error } = await db()
        .from("support_messages")
        .insert({
          chat_id: chat.id,
          author_role: "staff",
          author_id: user.id,
          author_name: displayName(user),
          body: clean,
        })
        .select("id, chat_id, author_role, author_name, body, is_system, created_at")
        .single();
      if (error) throw error;

      await notify({
        userId: chat.user_id,
        kind: "system",
        title: "নতুন বার্তা — বিশ্বাস এগ্রো",
        body: clean.slice(0, 120),
        link: "/contact",
      }).catch(() => {});

      return ok({ message });
    }

    const { data, error } = await db().rpc("chat_close" as never, {
      p_chat: chat.id,
      p_reason: input.reason,
      p_actor: user.id,
    } as never);
    if (error) throw error;
    return ok(data ?? { ok: true });
  } catch (error) {
    return handleError(error);
  }
}

/** DELETE /api/foisal/chats — main admin or roles granted `records.delete`. Deletes chat history (messages cascade). */
export async function DELETE(req: Request) {
  try {
    const user = await requirePermission("chats.handle");
    const overrides = user.role === "admin" ? null : await getRoleOverrides();
    if (!can(user, "records.delete", overrides)) {
      return fail("চ্যাট হিস্ট্রি ডিলিট করার অনুমতি নেই। রোল ও অ্যাক্সেসে 'ডিলিট অনুমতি' চালু করুন বা মেইন অ্যাডমিনের কাছে অনুরোধ পাঠান।", 403);
    }
    if (!isDbConfigured()) return fail("চ্যাট এখনো চালু হয়নি", 503);

    const url = new URL(req.url);
    const chatId = url.searchParams.get("chatId");
    const scope = url.searchParams.get("scope");

    if (chatId) {
      if (!z.string().uuid().safeParse(chatId).success) {
        return fail("সঠিক চ্যাট আইডি দিন", 400);
      }
      const { error, count } = await db()
        .from("support_chats")
        .delete({ count: "exact" })
        .eq("id", chatId);
      if (error) throw error;

      await recordAudit({
        actor: user,
        action: "delete",
        entity: "support_chats",
        entityId: chatId,
        meta: { scope: "single", deleted: count ?? 0 },
      });

      return ok({ deleted: count ?? 0, scope: "single" });
    }

    if (scope === "closed") {
      const { error, count } = await db()
        .from("support_chats")
        .delete({ count: "exact" })
        .eq("status", "closed");
      if (error) throw error;

      await recordAudit({
        actor: user,
        action: "delete",
        entity: "support_chats",
        meta: { scope: "closed", deleted: count ?? 0 },
      });

      return ok({ deleted: count ?? 0, scope: "closed" });
    }

    if (scope === "all") {
      if (url.searchParams.get("confirm") !== "DELETE_ALL") {
        return fail("সব চ্যাট ডিলিট করতে confirm=DELETE_ALL দিন", 400);
      }
      // Delete every row safely using a non-null filter on the primary key.
      const { error, count } = await db()
        .from("support_chats")
        .delete({ count: "exact" })
        .not("id", "is", null);
      if (error) throw error;

      await recordAudit({
        actor: user,
        action: "delete",
        entity: "support_chats",
        meta: { scope: "all", deleted: count ?? 0 },
      });

      return ok({ deleted: count ?? 0, scope: "all" });
    }

    return fail("ডিলিট করার জন্য chatId বা scope (closed/all) দিন", 400);
  } catch (error) {
    return handleError(error);
  }
}
