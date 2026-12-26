import { z } from "zod";
import { db } from "@/lib/db";
import { created, fail, handleError, limitGuard, ok, requireUser } from "@/lib/api";
import { BUNDLE_MAX_DISCOUNT, bundlePercent, computeBundleDiscount } from "@/lib/bundle";

export const dynamic = "force-dynamic";

const itemSchema = z.object({
  productId: z.string().uuid(),
  qty: z.coerce.number().int().min(1).max(50),
});

const schema = z.object({
  /** Reorder a saved combo (`/account/combos` → "আবার অর্ডার করুন"). */
  combo_id: z.string().uuid().optional(),
  name_bn: z.string().trim().min(1).max(80).default("আমার কম্বো"),
  items: z.array(itemSchema).max(20).optional(),
  repeat_interval: z.enum(["none", "weekly", "monthly"]).default("none"),
  save: z.boolean().default(true),
});

type PricedLine = {
  productId: string;
  slug: string;
  name_bn: string;
  unit: string;
  price: number;
  qty: number;
  lineTotal: number;
  sellerId: string | null;
  image: string | null;
};

type ProductRow = {
  id: string;
  slug: string;
  name_bn: string;
  unit: string;
  price: number | string;
  compare_price: number | string | null;
  stock: number | string;
  image: string | null;
  images: string[] | null;
  seller_id: string | null;
  is_active: boolean | null;
  approval_status: string | null;
};

/**
 * POST /api/combos/custom
 * --------------------------------------------------------------------------
 * Prices a combo selection server-side (never trusts client prices), applies
 * the builder tier, and optionally stores it as a reusable custom combo.
 *
 * WHAT CHANGED AND WHY
 * The tier used to be applied to any cart with four items. Now it belongs to
 * the combo builder, so this route is also the place that PROVES eligibility:
 * it asks the database for a single-use `combo_bundles` token covering exactly
 * these lines (`public.bundle_issue()`), and returns it. The cart carries the
 * token to checkout, and `place_order()` discounts only what a live, unused,
 * owned token covers. A browser that invents a token, reuses one, or sends a
 * client-side price gets nothing — the token is the receipt, and only the
 * server can write receipts.
 *
 * The same route re-prices a saved combo (`combo_id`) so reordering from the
 * account page is eligible too, at today's prices rather than the cached ones.
 */
export async function POST(req: Request) {
  try {
    const guard = limitGuard(req, "custom-combo", 20, 60_000);
    if (guard) return guard;

    const user = await requireUser().catch(() => null);
    const data = schema.parse(await req.json());

    const client = db();

    /* ---- what did the customer ask for? ---------------------------------- */
    let wanted: { productId: string; qty: number }[] = [];
    let savedComboId: string | null = null;
    let nameBn = data.name_bn;

    if (data.combo_id) {
      if (!user) return fail("লগইন করুন", 401);
      const { data: combo, error: comboError } = await client
        .from("custom_combos")
        .select("id, name_bn, items")
        .eq("id", data.combo_id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (comboError) throw comboError;
      if (!combo) return fail("কম্বোটি পাওয়া যায়নি", 404);

      const stored = Array.isArray(combo.items) ? (combo.items as unknown[]) : [];
      wanted = stored
        .map((row) => {
          const r = (row ?? {}) as { productId?: unknown; qty?: unknown };
          return { productId: String(r.productId ?? ""), qty: Math.trunc(Number(r.qty) || 0) };
        })
        .filter((r) => r.productId && r.qty > 0);

      savedComboId = combo.id;
      nameBn = combo.name_bn ?? nameBn;
    } else {
      wanted = data.items ?? [];
    }

    if (wanted.length < 2) return fail("কমপক্ষে ২টি বৈধ পণ্য বেছে নিন", 422);
    if (wanted.length > 20) return fail("এক কম্বোতে সর্বোচ্চ ২০টি পণ্য", 422);

    /* ---- price them from the database, never from the request ------------ */
    const ids = Array.from(new Set(wanted.map((i) => i.productId)));
    const { data: products, error } = await client
      .from("products")
      .select(
        "id, slug, name_bn, name_en, unit, price, compare_price, stock, image, images, seller_id, is_active, approval_status"
      )
      .in("id", ids);

    if (error) throw error;

    const byId = new Map(((products ?? []) as ProductRow[]).map((p) => [p.id, p]));
    const lines: PricedLine[] = [];
    const tokenLines: { product_id: string; qty: number }[] = [];
    let subtotal = 0;
    let compareTotal = 0;

    for (const item of wanted) {
      const product = byId.get(item.productId);
      if (
        !product ||
        product.is_active === false ||
        (product.approval_status && product.approval_status !== "approved")
      ) {
        continue;
      }
      if (Number(product.stock) < item.qty) {
        if (data.combo_id) continue; // a saved combo may hold a sold-out line
        return fail(`"${product.name_bn}" এর পর্যাপ্ত স্টক নেই`, 409);
      }

      const price = Number(product.price);
      const compare = Number(product.compare_price ?? price);
      subtotal += price * item.qty;
      compareTotal += (compare > price ? compare : price) * item.qty;

      lines.push({
        productId: product.id,
        slug: product.slug,
        name_bn: product.name_bn,
        unit: product.unit,
        price,
        qty: item.qty,
        lineTotal: Math.round(price * item.qty * 100) / 100,
        sellerId: product.seller_id,
        image: product.image ?? product.images?.[0] ?? null,
      });
      tokenLines.push({ product_id: product.id, qty: item.qty });
    }

    if (lines.length < 2) return fail("কমপক্ষে ২টি বৈধ পণ্য বেছে নিন", 422);

    subtotal = Math.round(subtotal * 100) / 100;
    compareTotal = Math.round(compareTotal * 100) / 100;

    /* ---- the receipt ------------------------------------------------------
       `bundle_issue()` is service-role only: it refuses anon/authenticated
       calls, so the token cannot be minted from a browser. If the database has
       not been migrated yet the call fails and the selection is simply priced
       without a tier — the preview below uses the same token, so what the
       customer sees is still exactly what will be charged. */
    let token: string | null = null;
    let expiresAt: string | null = null;
    let bundlePercentValue = 0;
    let bundleDiscount = 0;

    const { data: issued, error: issueError } = await client.rpc("bundle_issue", {
      /* Guests may build a combo too, so `p_user` is genuinely nullable even
         though the generated signature says `string` (uuid columns are). */
      p_user: (user?.id ?? null) as unknown as string,
      p_lines: tokenLines as unknown as import("@/lib/database.types").Json,
    });

    if (!issueError) {
      const receipt = (issued ?? null) as { token?: string; expires_at?: string } | null;
      token = receipt?.token ?? null;
      expiresAt = receipt?.expires_at ?? null;
    }

    if (token) {
      const totalQty = tokenLines.reduce((n, i) => n + i.qty, 0);
      bundlePercentValue = bundlePercent(totalQty);
      bundleDiscount = computeBundleDiscount(totalQty, subtotal);
    }

    const total = Math.round((subtotal - bundleDiscount) * 100) / 100;

    /* ---- optionally keep it as a reusable combo -------------------------- */
    let saved = null;
    if (user && data.save && !savedComboId) {
      const { data: row, error: saveError } = await client
        .from("custom_combos")
        .insert({
          user_id: user.id,
          name_bn: nameBn,
          items: lines as unknown as import("@/lib/database.types").Json,
          item_count: tokenLines.reduce((n, i) => n + i.qty, 0),
          price_cached: total,
          repeat_interval: data.repeat_interval,
          is_active: true,
        })
        .select()
        .single();

      if (saveError) throw saveError;
      saved = row;
    }

    return created({
      id: saved?.id ?? savedComboId,
      name_bn: nameBn,
      items: lines,
      item_count: tokenLines.reduce((n, i) => n + i.qty, 0),
      subtotal,
      compare_total: compareTotal,
      bundle_discount: bundleDiscount,
      bundle_percent: bundlePercentValue,
      bundle_cap: BUNDLE_MAX_DISCOUNT,
      /* The cart stores exactly this and sends the token back at checkout. */
      token,
      expires_at: expiresAt,
      total,
      repeat_interval: data.repeat_interval,
      signedIn: Boolean(user),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function GET() {
  try {
    const user = await requireUser();
    const { data, error } = await db()
      .from("custom_combos")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return ok(data ?? []);
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    return handleError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser();
    const { id } = await req.json();
    if (!id) return fail("আইডি দিন", 422);

    const { error } = await db().from("custom_combos").delete().eq("id", id).eq("user_id", user.id);
    if (error) throw error;
    return ok({ deleted: true });
  } catch (error) {
    const code = (error as { status?: number }).status;
    if (code === 401) return fail("লগইন করুন", 401);
    return handleError(error);
  }
}
