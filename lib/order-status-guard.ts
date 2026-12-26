/* ==========================================================================
   lib/order-status-guard.ts — the admin panel may not resurrect an order
   --------------------------------------------------------------------------
   Two different people can act on the same order at the same moment: the
   customer taps "বাতিল করুন" in their account while staff move the same order
   to "shipped" in the admin panel. Before this guard the panel did what the
   screen said:

       read  → status: received
                    …customer cancels (stock, wallet and coupon go back)…
       write → status: shipped

   and the order came back to life as a shipped sale of goods that were never
   reserved and money that was already returned. Delivery then failed or, worse,
   `credit_referral()` paid a commission on a sale that never happened.

   Two layers, both here so they can be tested without a browser:

     1. `guardAdminStatusPatch()` — decisions on what the panel may ask for.
        A cancelled order is terminal: payment/refund facts may still be
        recorded (that is how a claimed TrxID gets settled), but nothing may
        move it forward again.

     2. `conditionalStatus()` / `describeConcurrentChange()` — the write is
        made conditional on the status the panel actually read. If the row
        moved underneath, the UPDATE matches zero rows instead of overwriting,
        and the panel says so instead of pretending it worked.

   Pure and dependency-free on purpose: the same functions run in the route
   handler and in `scripts/test-combo-referral-guard.mjs`.
   ========================================================================== */

/** Terms that make an order still "in flight" — anything a staff member edits. */
export const CANCELLED_STATUS = "cancelled";

/** The panel read `received`, the customer cancelled, the panel saved. */
export const CONCURRENT_CANCEL_MESSAGE =
  "এই অর্ডারটি এর মধ্যে বাতিল হয়ে গেছে — আপনার পরিবর্তনটি সংরক্ষণ করা হয়নি। পেজ রিফ্রেশ করে আবার দেখুন।";

/** Someone else moved the order somewhere else (not a cancellation). */
export const CONCURRENT_CHANGE_MESSAGE =
  "এই অর্ডারটি এর মধ্যে অন্য কোথাও থেকে বদলে গেছে — আপনার পরিবর্তনটি সংরক্ষণ করা হয়নি। পেজ রিফ্রেশ করে আবার দেখুন।";

/** Moving a cancelled order forward again. */
export const CANCELLED_IS_FINAL_MESSAGE =
  "বাতিল হওয়া অর্ডার আর বদলানো যায় না — নতুন অর্ডার তৈরি করুন";

export type StatusGuardResult = { ok: true } | { ok: false; message: string };

export type StatusPatchLike = {
  status?: string | null;
  payment_status?: string | null;
};

/**
 * What the panel is allowed to ask for, given the row it read.
 *
 * Only one rule blocks: a cancelled order may not be given a different status.
 * Settling its payment or opening/recording a refund is allowed elsewhere in
 * the route (payment_status/refund_* on a cancelled row) — that is the manual
 * refund flow, not a resurrection.
 */
export function guardAdminStatusPatch(
  before: { status?: string | null },
  patch: StatusPatchLike
): StatusGuardResult {
  const current = String(before?.status ?? "");
  const next = patch?.status ?? null;

  if (current === CANCELLED_STATUS && next !== null && next !== CANCELLED_STATUS) {
    return { ok: false, message: CANCELLED_IS_FINAL_MESSAGE };
  }

  return { ok: true };
}

/** The status filter a write must carry so it cannot overwrite a newer row. */
export function conditionalStatus(before: { status?: string | null }): string {
  return String(before?.status ?? "");
}

/** Did the conditional write match? PostgREST returns no row when it did not. */
export function isStaleWrite(rowsUpdated: number, beforeStatus: string, currentStatus: string): boolean {
  return rowsUpdated === 0 || String(currentStatus ?? "") !== String(beforeStatus ?? "");
}

/** The sentence the panel shows when the row moved underneath it. */
export function describeConcurrentChange(currentStatus: string | null | undefined): string {
  return String(currentStatus ?? "") === CANCELLED_STATUS
    ? CONCURRENT_CANCEL_MESSAGE
    : CONCURRENT_CHANGE_MESSAGE;
}
