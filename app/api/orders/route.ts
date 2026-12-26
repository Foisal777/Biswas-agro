import { NextResponse } from "next/server";
import { clientKey, created, currentUser, fail, handleError, rateLimit, tooMany } from "@/lib/api";
import { db } from "@/lib/db";
import { checkoutSchema } from "@/lib/validation";
import { createOrder } from "@/lib/orders";
import { rememberOrder } from "@/lib/order-access";
import { notify, notifyAdmins } from "@/lib/notify";
import { ADMIN_BASE } from "@/lib/paths";
import { computeOrderMoney } from "@/lib/order-money";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const limited = rateLimit(clientKey(req, "order"), 8, 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const body = await req.json();
    const data = checkoutSchema.parse(body);

    const user = await currentUser().catch(() => null);

    const { order } = await createOrder({
      userId: user?.id ?? null,
      customer: {
        customer_name: data.customer_name,
        phone: data.phone,
        email: data.email || undefined,
        division: data.division,
        district: data.district,
        upazila: data.upazila,
        address: data.address,
        delivery_note: data.delivery_note || undefined,
      },
      paymentMethod: data.payment_method,
      items: data.items,
      couponCode: data.coupon_code || undefined,
      walletAmount: data.wallet_amount ?? 0,
      bundles: data.bundles ?? [],
    });

    const orderMoney = computeOrderMoney({
      subtotal: order.subtotal,
      delivery_charge: order.delivery_charge,
      discount: order.discount,
      wallet_used: order.wallet_used,
      total: order.total,
      payment_status: order.payment_status,
      payment_method: order.payment_method,
    });

    /* Sub-orders, the payment row, the parcel/QR token and the in-app
       notifications are all written inside place_order()'s transaction. Here
       we only fan out the extra channels (push/email/SMS) — `storeInApp:false`
       keeps the notification centre free of duplicates. */
    const notifyTasks = [
      notifyAdmins({
        kind: "order",
        title: `নতুন অর্ডার #${order.order_no}`,
        body: `${order.customer_name} · ${money(orderMoney.netPayable, true)}${orderMoney.hasWallet ? ` (মোট ${money(orderMoney.totalAfterCoupon, true)}, ওয়ালেট −${money(orderMoney.walletUsed, true)})` : ""} · ${order.district}`,
        link: `${ADMIN_BASE}/orders`,
        storeInApp: false,
      }),
    ];
    if (user?.id) {
      notifyTasks.push(
        notify({
          userId: user.id,
          kind: "order",
          title: `অর্ডার #${order.order_no} গ্রহণ করা হয়েছে`,
          body: `${orderMoney.hasAnyReduction ? `পরিশোধযোগ্য ${money(orderMoney.netPayable, true)}` : `মোট ${money(orderMoney.netPayable, true)}`}। আমরা শীঘ্রই প্যাকিং শুরু করব।`,
          link: `/track?order=${order.order_no}`,
          phone: data.phone,
          email: data.email || undefined,
          storeInApp: false,
        })
      );
    } else {
      notifyTasks.push(
        notify({
          userId: null,
          kind: "order",
          title: `অর্ডার #${order.order_no}`,
          body: `${data.phone} — পরিশোধযোগ্য ${money(orderMoney.netPayable, true)}। অর্ডার ট্র্যাক করতে অর্ডার নম্বর ও ফোন ব্যবহার করুন।`,
          phone: data.phone,
          email: data.email || undefined,
          push: false,
          storeInApp: false,
        })
      );
    }
    await Promise.allSettled(notifyTasks);

    /* Clear the signed-in customer's mirrored server cart immediately so
       CartSync never re-hydrates ghost "Saved item · ৳0" rows after redirect
       before the client's 600ms debounced delete can fire. */
    if (user?.id) {
      await db()
        .from("cart_items")
        .delete()
        .eq("user_id", user.id)
        .then(
          () => undefined,
          () => undefined
        );
    }

    /* Lets this browser (guest or not) open its own confirmation page. */
    await rememberOrder(order.order_no).catch(() => {});

    return created({
      order_no: order.order_no,
      total: order.total,
      payment_method: order.payment_method,
      status: order.status,
    });
  } catch (error) {
    const status = (error as { status?: number }).status;
    const unavailable = (error as { unavailable?: unknown }).unavailable;

    /* Product-level rejection: send the list back so the cart can offer a
       one-tap "remove these" instead of a dead end. */
    if (status === 409 && Array.isArray(unavailable)) {
      return NextResponse.json(
        { ok: false, message: (error as Error).message, code: "CART_UNAVAILABLE", unavailable },
        { status: 409 }
      );
    }
    /* Every translated refusal is an intentional answer, not a server crash:
       422 (cart/customer/coupon/wallet), 403 (coupon not for this account),
       503 (database unreachable, thrown by handleError below). Without this
       pass-through a 403 lost its status and the browser showed a bare
       "অর্ডার ব্যর্থ হয়েছে" with the generic 500 text — which is what made a
       perfectly explainable refusal look like a broken shop. */
    if (status && ((status >= 400 && status < 500) || status === 503)) {
      return fail((error as Error).message, status);
    }

    console.error("[orders] placement failed:", (error as Error).message, error);
    return handleError(error);
  }
}
