-- ==========================================================================
-- 56_wallet_cap_on_balance.sql
-- Wallet cap: percent of the BALANCE, not of the order total.
--
-- `wallet_max_percent` used to cap a wallet payment at that % of the ORDER
-- TOTAL (and at most the balance). With a ৳600 balance and 50% set, a ৳840
-- order showed ৳420 usable — 50% of the order, not of the balance.
--
-- The owner set the number meaning "the customer may use this % of their
-- balance in one order": ৳600 at 50% must be ৳300. This migration changes
-- the cap in place_order() to `round(wallet_balance * pct / 100)`, still
-- never more than the order total itself (so the payment-method floor
-- logic above it keeps working).
--
-- Source file 25 is updated with the same change, so a fresh build already
-- has the balance-based cap and this migration is a no-op there. The
-- guard below makes re-running it safe in every case: it only rewrites the
-- function when the old order-total expression is still present.
-- ==========================================================================

DO $$
DECLARE
  v_def text;
BEGIN
  v_def := pg_get_functiondef(
    'public.place_order(uuid, jsonb, jsonb, text, text, numeric)'::regprocedure
  );

  IF position('round(v_total * v_wallet_pct / 100.0, 2)' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      'round(v_total * v_wallet_pct / 100.0, 2)',
      'round(v_wallet_balance * v_wallet_pct / 100.0, 2), v_total'
    );
    EXECUTE v_def;
  END IF;
END $$;
