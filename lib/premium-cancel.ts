/* ==========================================================================
   lib/premium-cancel.ts — what a customer's "cancel" is allowed to mean
   --------------------------------------------------------------------------
   Cancelling a PAID plan stops RENEWAL; it does not revoke the period the
   customer already paid for.

   This used to write status='cancelled', and getActiveSubscription() only
   reads active / grace / pending — so the row disappeared from the check the
   instant it was cancelled and the plan ended on the spot, while the UI
   promised "মেয়াদ শেষ পর্যন্ত অ্যাক্সেস থাকবে". The customer lost months they
   had paid for.

   The row therefore keeps its status and only records that it will not renew;
   sweepExpired() ends it at expires_at like any other plan. An UNPAID request
   (pending) has no paid period to protect, so it really is cancelled.

   Pure (no imports) so the rule can be tested directly — see
   scripts/test-cancel-refund.mjs.
   ========================================================================== */

export type PremiumCancelPatch = {
  status?: "cancelled";
  auto_renew: false;
  cancelled_at: string;
  cancel_reason: string;
  updated_at: string;
};

export function premiumCancelPatch(
  status: string | null | undefined,
  now: Date = new Date()
): PremiumCancelPatch {
  const stamp = now.toISOString();
  if (status === "pending") {
    return {
      status: "cancelled",
      auto_renew: false,
      cancelled_at: stamp,
      cancel_reason: "customer_before_payment",
      updated_at: stamp,
    };
  }
  return {
    auto_renew: false,
    cancelled_at: stamp,
    cancel_reason: "customer",
    updated_at: stamp,
  };
}
