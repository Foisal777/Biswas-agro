import { z } from "zod";
import { db, dbDynamic } from "@/lib/db";
import { fail, handleError, ok, requirePermission } from "@/lib/api";
import { can, type Permission } from "@/lib/permissions";
import { getRoleOverrides } from "@/lib/role-access";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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

async function safeCount(
  run: () => Promise<{ count: number | null; error: unknown }>
): Promise<number> {
  try {
    const res = await run();
    if (res.error) return 0;
    return res.count ?? 0;
  } catch {
    return 0;
  }
}

/**
 * GET /api/foisal/notifications
 * Returns:
 *   - items: recent admin notifications visible to this staff/admin user
 *   - unread: unread count for the right-side header Bell badge
 *   - sectionCounts: live numeric badge counts per sidebar route slug
 */
export async function GET() {
  try {
    const user = await requirePermission("admin.access");
    const overrides = user.role === "admin" ? null : await getRoleOverrides();
    const hold = (perm: Permission) => can(user, perm, overrides);
    const isAdmin = user.role === "admin";

    const client = db();
    const dyn = dbDynamic();

    /* Load notification inbox items (admins see their own audience='admin' feed;
       staff/custom roles see items explicitly addressed to them). */
    let items: AdminNotifItem[] = [];
    let unread = 0;
    try {
      const { data } = await client
        .from("notifications")
        .select("id, kind, title_bn, body_bn, link, is_read, created_at")
        .eq("user_id", user.id)
        .eq("audience", "admin")
        .order("created_at", { ascending: false })
        .limit(40);
      items = (data ?? []) as AdminNotifItem[];

      const { count } = await client
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("audience", "admin")
        .eq("is_read", false);
      unread = count ?? 0;
    } catch {
      items = [];
      unread = 0;
    }

    /* Compute live per-section numeric badges (`1`, `2`, `3`, ...),
       strictly scoped to sections this user is allowed to open. */
    const sectionCounts: SectionCounts = {};
    const tasks: Promise<void>[] = [];

    if (isAdmin || hold("orders.read")) {
      tasks.push(
        safeCount(async () =>
          await client
            .from("orders")
            .select("id", { count: "exact", head: true })
            .in("status", ["received", "packing"])
        ).then((n) => {
          sectionCounts.orders = n;
        })
      );
    }

    if (isAdmin || hold("subscriptions.manage")) {
      tasks.push(
        safeCount(async () =>
          await client
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .eq("audience", "admin")
            .eq("is_read", false)
            .ilike("link", "%/subscriptions%")
        ).then((n) => {
          sectionCounts.subscriptions = n;
        })
      );
    }

    if (isAdmin) {
      tasks.push(
        safeCount(async () =>
          await dyn
            .from("admin_change_requests")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending")
        ).then((n) => {
          sectionCounts.requests = n;
        })
      );
    }

    if (isAdmin || hold("premium.manage")) {
      tasks.push(
        safeCount(async () =>
          await client
            .from("user_subscriptions")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending")
        ).then((n) => {
          sectionCounts.premium = n;
        })
      );
    }

    if (isAdmin || hold("sellers.read")) {
      tasks.push(
        safeCount(async () =>
          await client
            .from("sellers")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending")
        ).then((n) => {
          sectionCounts.sellers = n;
        })
      );
    }

    if (isAdmin || hold("cams.manage")) {
      tasks.push(
        safeCount(async () =>
          await client
            .from("camera_requests")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending")
        ).then((n) => {
          sectionCounts["camera-requests"] = n;
        })
      );
    }

    if (isAdmin || hold("products.read")) {
      tasks.push(
        safeCount(async () =>
          await dyn
            .from("products")
            .select("id", { count: "exact", head: true })
            .eq("approval_status", "pending")
        ).then((n) => {
          sectionCounts.products = n;
        })
      );
    }

    if (isAdmin || hold("complaints.handle")) {
      tasks.push(
        safeCount(async () =>
          await client
            .from("complaints")
            .select("id", { count: "exact", head: true })
            .in("status", ["open", "in_review"])
        ).then((n) => {
          sectionCounts.complaints = n;
        })
      );
      tasks.push(
        safeCount(async () =>
          await dyn
            .from("contact_messages")
            .select("id", { count: "exact", head: true })
            .eq("status", "new")
        ).then((n) => {
          sectionCounts.messages = n;
        })
      );
    }

    if (isAdmin || hold("chats.handle")) {
      tasks.push(
        safeCount(async () =>
          await dyn
            .from("support_chats")
            .select("id", { count: "exact", head: true })
            .in("status", ["open", "waiting"])
        ).then((n) => {
          sectionCounts.chats = n;
        })
      );
    }

    if (isAdmin || hold("reviews.moderate")) {
      tasks.push(
        safeCount(async () =>
          await client
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .eq("audience", "admin")
            .eq("is_read", false)
            .ilike("link", "%/reviews%")
        ).then((n) => {
          sectionCounts.reviews = n;
        })
      );
    }

    await Promise.allSettled(tasks);

    /* Ensure non-admin roles with section counts still see an accurate bell total
       even if their profile wasn't in the admin fan-out list. */
    const sectionTotal = Object.values(sectionCounts).reduce((sum, n) => sum + (n > 0 ? n : 0), 0);

    return ok({
      items,
      unread: isAdmin ? unread : Math.max(unread, sectionTotal),
      unreadInApp: unread,
      sectionCounts,
      sectionTotal,
      pendingPremium: sectionCounts.premium ?? 0,
    });
  } catch (error) {
    return handleError(error);
  }
}

/** PATCH /api/foisal/notifications — mark one or all admin notifications read. */
export async function PATCH(req: Request) {
  try {
    const user = await requirePermission("admin.access");
    const body = z
      .object({ id: z.string().uuid().optional(), all: z.boolean().optional() })
      .parse(await req.json().catch(() => ({})));

    const client = db();
    if (body.all) {
      await client
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", user.id)
        .eq("audience", "admin")
        .eq("is_read", false);
      return ok({ all: true });
    }

    if (!body.id) return fail("আইডি দিন", 422);

    const { error } = await client
      .from("notifications")
      .update({ is_read: true })
      .eq("id", body.id)
      .eq("user_id", user.id)
      .eq("audience", "admin");
    if (error) throw error;
    return ok({ id: body.id });
  } catch (error) {
    return handleError(error);
  }
}

/** DELETE /api/foisal/notifications { id } | { all: true } — delete one or all
    of this staff member's own admin notifications. */
export async function DELETE(req: Request) {
  try {
    const user = await requirePermission("admin.access");
    const body = z
      .object({ id: z.string().uuid().optional(), all: z.boolean().optional() })
      .parse(await req.json().catch(() => ({})));

    const client = db();
    if (body.all) {
      const { error } = await client
        .from("notifications")
        .delete()
        .eq("user_id", user.id)
        .eq("audience", "admin");
      if (error) throw error;
      return ok({ all: true });
    }

    if (!body.id) return fail("আইডি দিন", 422);

    const { error } = await client
      .from("notifications")
      .delete()
      .eq("id", body.id)
      .eq("user_id", user.id)
      .eq("audience", "admin");
    if (error) throw error;
    return ok({ id: body.id });
  } catch (error) {
    return handleError(error);
  }
}
