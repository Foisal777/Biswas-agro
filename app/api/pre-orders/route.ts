import crypto from "node:crypto";
import { clientKey, created, currentUser, fail, handleError, rateLimitShared, tooMany } from "@/lib/api";
import { db } from "@/lib/db";
import { preOrderCreateSchema } from "@/lib/validation";
import { getMethodByCode } from "@/lib/payment-methods";
import { rememberOrder } from "@/lib/order-access";
import { notify, notifyAdmins } from "@/lib/notify";
import { ADMIN_BASE } from "@/lib/paths";
import {
  bdTodayIso,
  formatShortDate,
  preorderMaxDate,
  slotLabel,
  weekdayLabelBn,
} from "@/lib/preorder-helpers";

export const dynamic = "force-dynamic";

function generatePreOrderNo(): string {
  const datePart = bdTodayIso().replace(/-/g, "");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `PO-${datePart}-${rand}`;
}

export async function POST(req: Request) {
  try {
    const limited = await rateLimitShared(clientKey(req, "preorder"), 6, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const body = await req.json();
    const data = preOrderCreateSchema.parse(body);

    const today = bdTodayIso();
    const maxDate = preorderMaxDate();
    if (data.preferred_date <= today) {
      return fail("প্রি-অর্ডারের জন্য আজকের পরের কোনো তারিখ নির্বাচন করুন।", 422);
    }
    if (data.preferred_date > maxDate) {
      return fail("সর্বোচ্চ ১৮০ দিনের মধ্যে তারিখ নির্বাচন করুন।", 422);
    }

    const client = db();
    const { data: product, error: prodErr } = await client
      .from("products")
      .select("id, slug, name_bn, name_en, image, unit, price, seller_id, is_active, approval_status, preorder_available_from")
      .eq("id", data.product_id)
      .maybeSingle();

    if (prodErr) throw prodErr;
    if (
      !product ||
      !product.is_active ||
      (product.approval_status && product.approval_status !== "approved")
    ) {
      return fail("এই পণ্যটি এখন পাওয়া যাচ্ছে না।", 404);
    }

    if (
      product.preorder_available_from &&
      data.preferred_date < product.preorder_available_from
    ) {
      return fail(
        `এই পণ্যটি ${formatShortDate(product.preorder_available_from, true)} তারিখ থেকে প্রি-অর্ডার ডেলিভারির জন্য পাওয়া যাবে।`,
        422
      );
    }

    const user = await currentUser().catch(() => null);
    const unitPrice = Number(product.price);
    const total = Number((unitPrice * data.quantity).toFixed(2));
    const preferredDay = weekdayLabelBn(data.preferred_date);
    const preorderNo = generatePreOrderNo();

    // Verify the chosen payment method is active in admin settings (and check min/max).
    const method = await getMethodByCode(data.payment_method).catch(() => null);
    if (!method) {
      return fail("নির্বাচিত পেমেন্ট মাধ্যমটি এখন চালু নেই — অন্য মাধ্যম বেছে নিন।", 422);
    }
    if (method.min_amount != null && total < Number(method.min_amount)) {
      return fail(`এই পেমেন্ট মাধ্যমের জন্য সর্বনিম্ন পরিমাণ ৳${Number(method.min_amount)}।`, 422);
    }
    if (method.max_amount != null && total > Number(method.max_amount)) {
      return fail(`এই পেমেন্ট মাধ্যমের জন্য সর্বোচ্চ পরিমাণ ৳${Number(method.max_amount)}।`, 422);
    }

    const { data: row, error: insertErr } = await client
      .from("pre_orders")
      .insert({
        preorder_no: preorderNo,
        user_id: user?.id ?? null,
        product_id: product.id,
        seller_id: product.seller_id ?? null,
        product_slug: product.slug,
        product_name_bn: product.name_bn,
        product_name_en: product.name_en ?? "",
        product_image: product.image ?? null,
        unit: product.unit ?? "কেজি",
        unit_price: unitPrice,
        quantity: data.quantity,
        total,
        preferred_date: data.preferred_date,
        preferred_day: preferredDay,
        preferred_slot: data.preferred_slot,
        customer_name: data.customer_name,
        customer_phone: data.phone,
        customer_email: data.email || null,
        address: data.address,
        note: data.note || null,
        status: "pending",
        payment_method: method.code,
        payment_status: "pending",
      })
      .select(
        "id, preorder_no, product_name_bn, product_slug, unit, quantity, total, preferred_date, preferred_day, preferred_slot, payment_method, payment_status, status, created_at"
      )
      .single();

    if (insertErr) throw insertErr;

    // Remember this pre-order number in the signed httpOnly cookie so guest
    // customers can open /payment/[method]?preorder=PO-... and poll status.
    await rememberOrder(preorderNo).catch(() => undefined);

    const paymentUrl =
      method.kind === "cod"
        ? null
        : `/payment/${encodeURIComponent(method.code)}?preorder=${encodeURIComponent(preorderNo)}`;

    const dateText = `${preferredDay}, ${formatShortDate(data.preferred_date, true)} (${slotLabel(data.preferred_slot, true)})`;

    const tasks = [
      notifyAdmins({
        kind: "order",
        title: `নতুন প্রি-অর্ডার #${preorderNo}`,
        body: `${product.name_bn} × ${data.quantity} · ${data.customer_name} · ${method.name_bn} · ${dateText}`,
        link: `${ADMIN_BASE}/pre-orders`,
      }),
    ];

    if (user?.id) {
      tasks.push(
        notify({
          userId: user.id,
          kind: "order",
          title: `প্রি-অর্ডার #${preorderNo} গ্রহণ করা হয়েছে`,
          body: `${product.name_bn} × ${data.quantity} · ডেলিভারি: ${dateText} · মোট ৳${total} (${method.name_bn})`,
          link: paymentUrl ?? `/products/${product.slug}`,
          phone: data.phone,
          email: data.email || undefined,
        })
      );
    }

    await Promise.allSettled(tasks);

    return created({
      pre_order: row,
      payment_url: paymentUrl,
      payment_kind: method.kind,
      payment_method_name_bn: method.name_bn,
    });
  } catch (error) {
    return handleError(error);
  }
}
