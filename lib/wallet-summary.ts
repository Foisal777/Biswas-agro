/* ==========================================================================
   lib/wallet-summary.ts — what the wallet total is actually made of
   --------------------------------------------------------------------------
   `profiles.wallet_earned` is a lifetime total of EVERY credit: referral
   commission, a refund from a cancelled order, an admin bonus, a campaign
   adjustment. It is a fine audit number and a terrible headline: a customer
   who earned nothing from referrals still saw "মোট আয় ৳১,৮০০" on the
   referral page, because their own ৳৯০০ refund and a ৳৯০০ admin bonus were
   sitting inside it. That reads as "referral income" and it is wrong.

   So the headline is derived from the ledger itself, per kind:

     referral → রেফারেল কমিশন      (an earning)
     refund   → রিফান্ড             (money that came back, not income)
     bonus    → বোনাস               (a gift from the shop)
     admin    → অ্যাডমিন সমন্বয়    (a correction, either direction)
     order    → অর্ডারে ব্যবহার     (a debit)

   Pure and dependency-free on purpose: the same function runs on the server
   (rendering the page) and in `scripts/test-pricing-invoices.mjs`, which is how
   the arithmetic is actually tested instead of eyeballed.
   ========================================================================== */

export type WalletLedgerKind = "referral" | "order" | "refund" | "admin" | "bonus";

export type WalletLedgerLike = { kind: string; amount: number | string };

export type WalletBreakdown = {
  /** Referral commission credited (net of any reversal). */
  referral: number;
  /** Referral commission that was taken back, as a positive number. */
  referralReversed: number;
  /** Money returned from cancelled / refunded orders — NOT income. */
  refund: number;
  /** Manual / campaign bonuses. */
  bonus: number;
  /** Admin corrections, split by direction. */
  adminCredit: number;
  adminDebit: number;
  /** Wallet spend on orders, as a positive number. */
  orderSpent: number;
  /** Everything that came in, whatever the reason. */
  credited: number;
  /** Everything that went out, whatever the reason. */
  debited: number;
  /** Credits that are not referral commission (refund + bonus + admin …). */
  otherCredits: number;
};

const EMPTY: WalletBreakdown = {
  referral: 0,
  referralReversed: 0,
  refund: 0,
  bonus: 0,
  adminCredit: 0,
  adminDebit: 0,
  orderSpent: 0,
  credited: 0,
  debited: 0,
  otherCredits: 0,
};

/** Round to the paisa so floating-point dust never reaches a screen. */
function round(n: number): number {
  return Math.round(n * 100) / 100;
}

export function summariseWallet(rows: WalletLedgerLike[] | null | undefined): WalletBreakdown {
  const byKind: Record<string, { credit: number; debit: number }> = {};
  let credited = 0;
  let debited = 0;

  for (const row of rows ?? []) {
    const amount = Number(row?.amount ?? 0);
    if (!Number.isFinite(amount) || amount === 0) continue;
    const kind = String(row?.kind ?? "").trim().toLowerCase();
    const slot = (byKind[kind] ??= { credit: 0, debit: 0 });
    if (amount > 0) {
      slot.credit += amount;
      credited += amount;
    } else {
      slot.debit += -amount;
      debited += -amount;
    }
  }

  const of = (kind: string) => byKind[kind] ?? { credit: 0, debit: 0 };
  const referral = of("referral");
  const refund = of("refund");
  const bonus = of("bonus");
  const admin = of("admin");
  const order = of("order");

  const referralEarned = Math.max(0, referral.credit - referral.debit);

  return {
    ...EMPTY,
    referral: round(referralEarned),
    referralReversed: round(Math.min(referral.credit, referral.debit)),
    refund: round(refund.credit),
    bonus: round(bonus.credit),
    adminCredit: round(admin.credit),
    adminDebit: round(admin.debit),
    orderSpent: round(order.debit),
    credited: round(credited),
    debited: round(debited),
    otherCredits: round(credited - referralEarned),
  };
}
