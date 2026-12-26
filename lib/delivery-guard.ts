/* ==========================================================================
   lib/delivery-guard.ts — may this order be marked delivered?
   --------------------------------------------------------------------------
   Kept deliberately pure and free of imports so it can be unit-tested without
   a database or a Supabase client, and so the QR scan route and
   `markDelivered()` cannot drift apart.

   WHY THIS EXISTS
     Scanning a parcel used to be a blind UPDATE: any known token turned its
     order into a delivered sale. A CANCELLED order has already had its stock
     put back and the customer's wallet money returned, so "delivering" it
     invents a sale that never happened and leaves the inventory believing a
     box is out that is not.
   ========================================================================== */

/** The Bangla sentence the scanner shows, or null when delivering is fine. */
export function deliveryRefusal(
  orderStatus: string | null | undefined,
  orderNo?: string | null
): string | null {
  if (orderStatus !== "cancelled") return null;
  const ref = orderNo ? `অর্ডার ${orderNo}` : "এই অর্ডারটি";
  return `${ref} বাতিল হয়ে গেছে — এই পার্সেল ডেলিভারি হিসেবে চিহ্নিত করা যাবে না। স্টক ও টাকা আগেই ফেরত দেওয়া হয়েছে; বাক্সটি সাপ্লায়ারে ফেরত দিন।`;
}
