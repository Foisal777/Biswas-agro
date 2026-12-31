-- ============================================================================
-- PATCH_WALLET_GUARD.sql — run this ONE file in Supabase SQL Editor (live DB)
-- ============================================================================
-- Fix: wallet/identity columns on profiles become admin/service-only.
-- Before this, guard_profile_role() blocked role/is_seller/premium_until/
-- is_active/mfa_enrolled but NOT wallet_balance, wallet_earned, wallet_spent,
-- referral_code, custom_role or phone_verified. If the section-36 revoke of
-- client writes had not run live, a signed-in customer could raise their own
-- wallet_balance through PostgREST.
--
-- Service-role paths (wallet_apply, place_order, referral clawback) run with
-- auth.uid() null and keep working. Admins keep working.
-- referral_code may still be assigned once when empty, never changed after.
-- Idempotent: safe to run more than once. No data is deleted or changed.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
begin
  if auth.uid() is not null and not private.is_admin() then
    if new.role is distinct from old.role
       or new.is_seller is distinct from old.is_seller
       or new.premium_until is distinct from old.premium_until
       or new.is_active is distinct from old.is_active
       or new.mfa_enrolled is distinct from old.mfa_enrolled
       or new.wallet_balance is distinct from old.wallet_balance
       or new.wallet_earned is distinct from old.wallet_earned
       or new.wallet_spent is distinct from old.wallet_spent
       or new.custom_role is distinct from old.custom_role
       or new.phone_verified is distinct from old.phone_verified
       or (new.referral_code is distinct from old.referral_code
           and coalesce(old.referral_code, '') <> '') then
      raise exception 'PROFILE_FIELDS_ADMIN_ONLY';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();

-- Verify (both should answer false):
select has_table_privilege('authenticated','public.profiles','update') as client_can_update_profiles;
select has_table_privilege('authenticated','public.products','update') as client_can_update_products;
select has_table_privilege('authenticated','public.orders','update')   as client_can_update_orders;
