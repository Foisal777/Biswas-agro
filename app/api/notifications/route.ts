import { z } from "zod";
import { db } from "@/lib/db";
import { fail, handleError, limitGuard, ok, requireUser } from "@/lib/api";

export const dynamic = "force-dynamic";

/** GET /api/notifications?unread=1 — the current user's notification centre. */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const unreadOnly = new URL(req.url).searchParams.get("unread") === "1";

    let q = db()
      .from("notifications")
      .select("*")
      .eq("user_id", user.id)
      .eq("audience", "user")
      .order("created_at", { ascending: false })
      .limit(80);

    if (unreadOnly) q = q.eq("is_read", false);

    const { data, error } = await q;
    // DB unreachable is not an error the notification bell should surface.
    if (error) return ok({ items: [], unread: 0 });

    const { count } = await db()
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("audience", "user")
      .eq("is_read", false);

    return ok({ items: data ?? [], unread: count ?? 0 });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    return handleError(error);
  }
}

/** PATCH /api/notifications { id } | { all: true } — mark read. */
export async function PATCH(req: Request) {
  try {
    const limit = limitGuard(req, "api-notifications", 30, 60_000);
    if (limit) return limit;
    const user = await requireUser();
    // Validate before the query: a malformed id would otherwise reach Postgres
    // and come back as a raw "invalid input syntax for uuid" error.
    const body = z
      .object({ id: z.string().uuid().optional(), all: z.boolean().optional() })
      .parse(await req.json().catch(() => ({})));
    const client = db();

    if (body.all) {
      await client
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", user.id)
        .eq("audience", "user")
        .eq("is_read", false);
      return ok({ all: true });
    }

    if (!body.id) return fail("আইডি দিন", 422);

    const { error } = await client
      .from("notifications")
      .update({ is_read: true })
      .eq("id", body.id)
      .eq("user_id", user.id);

    if (error) throw error;
    return ok({ id: body.id });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    return handleError(error);
  }
}

/** DELETE /api/notifications { id } | { all: true } — delete one or all. */
export async function DELETE(req: Request) {
  try {
    const limit = limitGuard(req, "api-notifications", 30, 60_000);
    if (limit) return limit;
    const user = await requireUser();
    const body = z
      .object({ id: z.string().uuid().optional(), all: z.boolean().optional() })
      .parse(await req.json().catch(() => ({})));
    const client = db();

    if (body.all) {
      const { error } = await client
        .from("notifications")
        .delete()
        .eq("user_id", user.id)
        .eq("audience", "user");
      if (error) throw error;
      return ok({ all: true });
    }

    if (!body.id) return fail("আইডি দিন", 422);

    const { error } = await client
      .from("notifications")
      .delete()
      .eq("id", body.id)
      .eq("user_id", user.id)
      .eq("audience", "user");
    if (error) throw error;
    return ok({ id: body.id });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    return handleError(error);
  }
}
