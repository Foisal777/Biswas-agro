-- ============================================================================
-- 61_subscription_pending_status.sql
-- ----------------------------------------------------------------------------
-- Subscriptions used to insert as `active` the moment the form was submitted,
-- so a plan "started" before any payment was taken or verified. A new
-- `pending` state lets the request land first and go `active` only when an
-- admin confirms payment. The public API now inserts `pending`; the admin
-- panel can move it to `active` (or back to `pending`).
--
-- Idempotent: ADD VALUE IF NOT EXISTS is a no-op when the value is present,
-- and fresh installs already get it from 01_extensions_and_enums.sql.
-- ============================================================================

alter type public.subscription_status add value if not exists 'pending';
