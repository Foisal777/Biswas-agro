-- ==========================================================================
-- 57_revert_wallet_cap_to_order_total.sql
-- Revert of migration 56: the wallet cap goes back to % of the ORDER TOTAL.
--
-- Migration 56 made `wallet_max_percent` a share of the customer's BALANCE
-- (৳600 at 50% → ৳300). The owner confirmed the previous rule was the
-- intended one: the cap is a share of the order total (and at most the
-- balance), so a ৳840 order at 50% allows ৳420 — the balance only limits
-- when it is smaller than that share.
--
-- Source file 25 already defines the order-total cap again, so a fresh
-- build never needs this migration; the guard below makes it a no-op there
-- and safe to re-run. It only rewrites place_order() when the balance-based
-- expression from migration 56 is still present.
-- ==========================================================================

DO $$
DECLARE
  v_def text;
BEGIN
  v_def := pg_get_functiondef(
    'public.place_order(uuid, jsonb, jsonb, text, text, numeric)'::regprocedure
  );

  IF position('round(v_wallet_balance * v_wallet_pct / 100.0, 2), v_total' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      'round(v_wallet_balance * v_wallet_pct / 100.0, 2), v_total',
      'round(v_total * v_wallet_pct / 100.0, 2)'
    );
    EXECUTE v_def;
  END IF;
END $$;
