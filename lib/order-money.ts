/* ==========================================================================
   Unified order money breakdown — ONE formula everywhere
   --------------------------------------------------------------------------
   Every surface in the app (checkout, payment page, order-success, customer
   orders, admin order table/modal, invoice, receipt, shipping label, QR scan,
   reports and notifications) MUST compute order money through this module so
   there is never a mismatch between gross total, discount, wallet deduction,
   net payable and paid/due status.

   Column contract in `public.orders` (matches `place_order()` in SQL):
     • subtotal         = sum of (price × quantity)
     • delivery_charge  = 0 when free/combo, else district/zone delivery fee
     • discount         = coupon discount (>= 0)
     • bundle_discount   = combo-builder tier discount (>= 0), see lib/bundle.ts
     • total            = max(0, subtotal + delivery_charge - discount - bundle_discount)
                          (pre-wallet total bill)
     • wallet_used      = amount deducted from customer referral wallet (>= 0)
     • netPayable       = max(0, total - wallet_used)
                          (what the customer actually has to pay / paid outside wallet)
   ========================================================================== */

export type OrderMoneyInput = {
  subtotal?: number | string | null;
  delivery_charge?: number | string | null;
  discount?: number | string | null;
  /** Combo-builder tier discount stored by place_order() (lib/bundle.ts). */
  bundle_discount?: number | string | null;
  wallet_used?: number | string | null;
  total?: number | string | null;
  coupon_code?: string | null;
  /** 0 / 5 / 8 — stored on the order with the discount (display only). */
  bundle_percent?: number | string | null;
  payment_status?: string | null;
  payment_method?: string | null;
};

export type OrderMoneySummary = {
  /** Product subtotal (before delivery and discounts). */
  subtotal: number;
  /** Delivery fee (0 means Free / ফ্রি). */
  delivery: number;
  /** Coupon / promo discount (>= 0). */
  couponDiscount: number;
  /** Combo-builder bundle discount (>= 0) — store-funded, not a coupon. */
  bundleDiscount: number;
  /** bundle_percent as stored (0 / 5 / 8), for the invoice line. */
  bundlePercent: number;
  /** Wallet / virtual balance deduction (>= 0, clamped to totalAfterCoupon). */
  walletUsed: number;
  /** subtotal + delivery — total before any coupon or discount. */
  grossBeforeDiscount: number;
  /** grossBeforeDiscount - couponDiscount (equals orders.total). */
  totalAfterCoupon: number;
  /** totalAfterCoupon - walletUsed — net cash/online amount to pay or paid. */
  netPayable: number;
  /** couponDiscount + walletUsed — total customer deductions/savings. */
  totalSavings: number;
  hasDiscount: boolean;
  hasBundle: boolean;
  hasWallet: boolean;
  hasAnyReduction: boolean;
  isPaid: boolean;
  isCod: boolean;
  paymentMethod: string;
  paidAmount: number;
  dueAmount: number;
  couponCode: string | null;
};

export function roundMoney(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function toNonNeg(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function computeOrderMoney(input: OrderMoneyInput): OrderMoneySummary {
  const subtotal = roundMoney(toNonNeg(input.subtotal));
  const delivery = roundMoney(toNonNeg(input.delivery_charge));
  const rawDiscount = roundMoney(toNonNeg(input.discount));

  const computedGross = roundMoney(subtotal + delivery);
  const couponDiscount = roundMoney(Math.min(rawDiscount, computedGross));
  /* Bundle discount is applied after the coupon, and never below zero. */
  const rawBundle = roundMoney(toNonNeg(input.bundle_discount));
  const bundleDiscount = roundMoney(Math.min(rawBundle, Math.max(0, computedGross - couponDiscount)));
  const computedTotalAfterCoupon = roundMoney(
    Math.max(0, computedGross - couponDiscount - bundleDiscount)
  );

  /* If an explicit stored `orders.total` is provided and differs from the sum
     (e.g. a manual historical adjustment in DB), honour it for `totalAfterCoupon`
     and keep `grossBeforeDiscount` consistent so the arithmetic always adds up. */
  const hasExplicitTotal =
    input.total !== null && input.total !== undefined && input.total !== "" && Number.isFinite(Number(input.total));
  const totalAfterCoupon = hasExplicitTotal
    ? roundMoney(Math.max(0, Number(input.total)))
    : computedTotalAfterCoupon;
  const grossBeforeDiscount =
    hasExplicitTotal && Math.abs(totalAfterCoupon - computedTotalAfterCoupon) > 0.01
      ? roundMoney(Math.max(totalAfterCoupon, subtotal + delivery, totalAfterCoupon + couponDiscount))
      : computedGross;

  const rawWallet = roundMoney(toNonNeg(input.wallet_used));
  const walletUsed = roundMoney(Math.min(rawWallet, totalAfterCoupon));
  const netPayable = roundMoney(Math.max(0, totalAfterCoupon - walletUsed));
  const totalSavings = roundMoney(couponDiscount + bundleDiscount + walletUsed);

  const isPaid = input.payment_status === "paid";
  const paymentMethod = (input.payment_method ?? "cod").trim() || "cod";
  const isCod = paymentMethod.toLowerCase() === "cod";
  const paidAmount = isPaid ? netPayable : 0;
  const dueAmount = isPaid ? 0 : netPayable;

  return {
    subtotal,
    delivery,
    couponDiscount,
    bundleDiscount,
    bundlePercent: Number(input.bundle_percent ?? 0) || 0,
    walletUsed,
    grossBeforeDiscount,
    totalAfterCoupon,
    netPayable,
    totalSavings,
    hasDiscount: couponDiscount > 0,
    hasBundle: bundleDiscount > 0,
    hasWallet: walletUsed > 0,
    hasAnyReduction: totalSavings > 0,
    isPaid,
    isCod,
    paymentMethod,
    paidAmount,
    dueAmount,
    couponCode: input.coupon_code?.trim() || null,
  };
}

/**
 * Clear Bangla label for the final net payable / paid row on invoices,
 * receipts, labels, checkout, order-success and admin order views.
 */
export function netPayableHeadingBn(m: OrderMoneySummary): string {
  const discounted = m.hasDiscount || m.hasBundle;
  if (m.isPaid) {
    if (discounted && m.hasWallet) return "পরিশোধিত (ছাড় ও ওয়ালেট কর্তনের পর)";
    if (discounted) return "পরিশোধিত (ছাড়ের পর)";
    if (m.hasWallet) return "পরিশোধিত (ওয়ালেট কর্তনের পর)";
    return "মোট পরিশোধিত";
  }
  if (discounted && m.hasWallet) return "পরিশোধযোগ্য (ছাড় ও ওয়ালেট কর্তনের পর)";
  if (discounted) return "পরিশোধযোগ্য (ছাড়ের পর)";
  if (m.hasWallet) return "পরিশোধযোগ্য (ওয়ালেট কর্তনের পর)";
  return "সর্বমোট পরিশোধযোগ্য";
}

/**
 * Clear Bangla payment / paid vs due explanation line under the final total.
 */
export function paymentBreakdownLineBn(m: OrderMoneySummary, formatMoney: (n: number) => string): string {
  if (m.isPaid) {
    return `পরিশোধিত: ${formatMoney(m.paidAmount)} · বকেয়া: ${formatMoney(m.dueAmount)}`;
  }
  if (m.isCod) {
    return `ক্যাশ অন ডেলিভারি — ডেলিভারিতে নিতে হবে (বকেয়া): ${formatMoney(m.dueAmount)}`;
  }
  return `পেমেন্ট বাকি — পরিশোধযোগ্য (বকেয়া): ${formatMoney(m.dueAmount)}`;
}
