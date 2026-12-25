import { db, isDbConfigured } from "@/lib/db";
import { fail, handleError, ok, requirePermission } from "@/lib/api";
import { computeOrderMoney } from "@/lib/order-money";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   GET /api/foisal/lookup?q=<phone | order_no | email | name>
   --------------------------------------------------------------------------
   Unified customer + full order detail search for support/ops teams answering
   live chats or phone calls. Access is controlled by `orders.lookup` inside
   /foisal/access (enabled for manager + admin by default).
   ========================================================================== */

function sanitizeFilter(raw: string): string {
  return raw
    .trim()
    .replace(/[%_,()*\\'"`]/g, "")
    .slice(0, 80);
}

/** Normalise Bangladesh phone strings so +88017…, 88017…, 017…, 017-… all match. */
function phoneVariants(raw: string): string[] {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return [];
  const variants = new Set<string>([digits]);
  if (digits.startsWith("880") && digits.length >= 10) {
    variants.add(digits.slice(2)); // 01...
    variants.add(`+88${digits.slice(2)}`);
  } else if (digits.startsWith("01") && digits.length >= 6) {
    variants.add(`88${digits}`);
    variants.add(`+88${digits}`);
    variants.add(digits.slice(1)); // 17...
  } else if (digits.startsWith("1") && digits.length === 10) {
    variants.add(`0${digits}`);
    variants.add(`880${digits}`);
  }
  return Array.from(variants).slice(0, 4);
}

export async function GET(req: Request) {
  try {
    await requirePermission("orders.lookup");
    if (!isDbConfigured()) {
      return ok({ query: "", customers: [], orders: [], items: [], subOrders: [], addresses: [], complaints: [] });
    }

    const url = new URL(req.url);
    const raw = (url.searchParams.get("q") ?? "").trim();
    if (!raw) {
      return ok({ query: "", customers: [], orders: [], items: [], subOrders: [], addresses: [], complaints: [] });
    }

    const clean = sanitizeFilter(raw);
    if (clean.length < 2) {
      return fail("কমপক্ষে ২টি অক্ষর বা সংখ্যা লিখুন।", 422);
    }

    const phones = phoneVariants(raw);
    const orderClauses = [
      `order_no.ilike.%${clean}%`,
      `payment_ref.ilike.%${clean}%`,
      `customer_email.ilike.%${clean}%`,
      `customer_name.ilike.%${clean}%`,
      ...phones.map((p) => `customer_phone.ilike.%${p}%`),
    ];
    const profileClauses = [
      `email.ilike.%${clean}%`,
      `full_name.ilike.%${clean}%`,
      ...phones.map((p) => `phone.ilike.%${p}%`),
    ];

    const client = db();
    const [directOrdersRes, directProfilesRes] = await Promise.all([
      client
        .from("orders")
        .select(
          "id, order_no, user_id, customer_name, customer_phone, customer_email, division, district, upazila, address, delivery_note, subtotal, delivery_charge, discount, wallet_used, total, coupon_code, payment_method, payment_status, payment_ref, payment_reject_count, payment_reject_reason, status, eta_days, admin_note, cancel_reason, delivered_at, created_at, updated_at"
        )
        .or(orderClauses.join(","))
        .order("created_at", { ascending: false })
        .limit(30),
      client
        .from("profiles")
        .select(
          "id, full_name, email, phone, role, custom_role, is_active, is_seller, premium_until, wallet_balance, wallet_earned, wallet_spent, referral_code, created_at, last_login_at"
        )
        .or(profileClauses.join(","))
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    if (directOrdersRes.error) throw directOrdersRes.error;
    if (directProfilesRes.error) throw directProfilesRes.error;

    const profileMap = new Map<string, Record<string, unknown>>();
    for (const p of (directProfilesRes.data ?? []) as unknown as Array<Record<string, unknown>>) {
      profileMap.set(String(p.id), p);
    }

    const orderMap = new Map<string, Record<string, unknown>>();
    for (const o of (directOrdersRes.data ?? []) as unknown as Array<Record<string, unknown>>) {
      orderMap.set(String(o.id), o);
    }

    // Expand: load profiles linked from matched orders, and recent orders linked from matched profiles.
    const missingProfileIds = Array.from(
      new Set(
        Array.from(orderMap.values())
          .map((o) => o.user_id as string | null)
          .filter((id): id is string => Boolean(id) && !profileMap.has(id as string))
      )
    );
    const matchedProfileIds = Array.from(profileMap.keys());

    const [extraProfilesRes, extraOrdersRes] = await Promise.all([
      missingProfileIds.length
        ? client
            .from("profiles")
            .select(
              "id, full_name, email, phone, role, custom_role, is_active, is_seller, premium_until, wallet_balance, wallet_earned, wallet_spent, referral_code, created_at, last_login_at"
            )
            .in("id", missingProfileIds)
        : Promise.resolve({ data: [] }),
      matchedProfileIds.length
        ? client
            .from("orders")
            .select(
              "id, order_no, user_id, customer_name, customer_phone, customer_email, division, district, upazila, address, delivery_note, subtotal, delivery_charge, discount, wallet_used, total, coupon_code, payment_method, payment_status, payment_ref, payment_reject_count, payment_reject_reason, status, eta_days, admin_note, cancel_reason, delivered_at, created_at, updated_at"
            )
            .in("user_id", matchedProfileIds)
            .order("created_at", { ascending: false })
            .limit(40)
        : Promise.resolve({ data: [] }),
    ]);

    for (const p of (extraProfilesRes.data ?? []) as unknown as Array<Record<string, unknown>>) {
      profileMap.set(String(p.id), p);
    }
    for (const o of (extraOrdersRes.data ?? []) as unknown as Array<Record<string, unknown>>) {
      const id = String(o.id);
      if (!orderMap.has(id)) {
        orderMap.set(id, o);
      }
    }

    const orders = Array.from(orderMap.values()).sort(
      (a, b) => new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime()
    );
    const allOrderIds = orders.map((o) => String(o.id));
    const allUserIds = Array.from(profileMap.keys());

    const [itemsRes, subOrdersRes, addressesRes, complaintsRes] = await Promise.all([
      allOrderIds.length
        ? client
            .from("order_items")
            .select("id, order_id, sub_order_id, name_bn, unit, price, quantity, image")
            .in("order_id", allOrderIds)
        : Promise.resolve({ data: [] }),
      allOrderIds.length
        ? client
            .from("sub_orders")
            .select("id, order_id, sub_no, seller_name, seller_phone, subtotal, status")
            .in("order_id", allOrderIds)
        : Promise.resolve({ data: [] }),
      allUserIds.length
        ? client
            .from("addresses")
            .select("id, user_id, label, full_name, phone, division, district, upazila, address, is_default")
            .in("user_id", allUserIds)
            .order("is_default", { ascending: false })
        : Promise.resolve({ data: [] }),
      allUserIds.length || allOrderIds.length
        ? (() => {
            const parts: string[] = [];
            if (allUserIds.length) parts.push(`user_id.in.(${allUserIds.join(",")})`);
            if (allOrderIds.length) parts.push(`order_id.in.(${allOrderIds.join(",")})`);
            return client
              .from("complaints")
              .select("id, ticket_no, user_id, order_id, problem_type, status, description, created_at")
              .or(parts.join(","))
              .order("created_at", { ascending: false })
              .limit(20);
          })()
        : Promise.resolve({ data: [] }),
    ]);

    // Compute per-customer summaries cleanly
    const customers = Array.from(profileMap.values()).map((profile) => {
      const uid = String(profile.id);
      const userOrders = orders.filter((o) => o.user_id === uid);
      const totalOrders = userOrders.length;
      const deliveredOrders = userOrders.filter((o) => o.status === "delivered").length;
      const cancelledOrders = userOrders.filter((o) => o.status === "cancelled").length;
      const totalSpent = userOrders
        .filter((o) => o.status !== "cancelled")
        .reduce((sum, o) => sum + computeOrderMoney(o).netPayable, 0);
      return {
        ...profile,
        stats: { totalOrders, deliveredOrders, cancelledOrders, totalSpent },
      };
    });

    return ok({
      query: raw,
      customers,
      orders,
      items: itemsRes.data ?? [],
      subOrders: subOrdersRes.data ?? [],
      addresses: addressesRes.data ?? [],
      complaints: complaintsRes.data ?? [],
    });
  } catch (error) {
    return handleError(error);
  }
}
