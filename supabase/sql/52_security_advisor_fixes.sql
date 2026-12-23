-- ==========================================================================
-- 52_security_advisor_fixes.sql
-- Supabase Security Advisor findings (2026-12-23, production
-- qeutvdkivvjiffprmgiw): 2 errors + 19 warnings.
--
--   ERROR  SecurityDefiner View      public.public_sellers, public.public_cameras
--   WARN   function_search_path_mutable (7 functions)
--   WARN   anon_security_definer_function_executable (5 RLS helpers)
--   WARN   authenticated_security_definer_function_executable (5 helpers +
--          user_has_purchased_product)
--   WARN   auth_leaked_password_protection — GoTrue config flag, dashboard-only
--          (Authentication → Providers → Email → "Leaked password
--          protection"). Not settable from SQL; enable it in the dashboard.
--
-- Every statement below was checked against the live definitions first.
-- ==========================================================================


-- ---------------------------------------------------------------------------
-- 1. VIEWS → security_invoker
--
-- The views are sanitised projections (no NID / bank details / stream keys),
-- but with security_invoker = false they run as the view owner and bypass RLS
-- on the base tables for anyone who can SELECT the view.
--
-- The only runtime consumer is app/sitemap.ts, which queries through the
-- service-role client — that bypasses RLS with or without the view option,
-- so the app is unaffected. For anon / authenticated REST calls the view now
-- honours base-table RLS: farms (public read of active rows), sellers
-- (owner / admin only), cameras (owner / admin only). The SELECT grants on
-- the views themselves are unchanged.
-- ---------------------------------------------------------------------------
ALTER VIEW public.public_sellers SET (security_invoker = true);
ALTER VIEW public.public_cameras SET (security_invoker = true);


-- ---------------------------------------------------------------------------
-- 2. FUNCTION SEARCH PATHS
--
-- All seven bodies either qualify their tables as public.* or use only
-- built-in functions, so pinning the search path cannot change resolution.
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.set_updated_at() SET search_path = public;
ALTER FUNCTION public.touch_updated_at() SET search_path = public;
ALTER FUNCTION public.payment_ref_key(text) SET search_path = public;
ALTER FUNCTION public.gen_order_no() SET search_path = public;
ALTER FUNCTION public.set_complaint_ticket() SET search_path = public;
ALTER FUNCTION public.is_service_request() SET search_path = public;
ALTER FUNCTION public.role_permission_defaults() SET search_path = public;


-- ---------------------------------------------------------------------------
-- 3. RLS HELPER FUNCTIONS — close the anon RPC surface
--
-- has_role / is_admin / is_my_seller / is_seller / is_staff must stay
-- SECURITY DEFINER: they read public.profiles and public.sellers to decide
-- whether the *caller* is staff, and switching them to SECURITY INVOKER
-- would recurse through the very policies that call them.
--
-- They are, however, only ever invoked from RLS policies, and all 74
-- helper-using policies are role = {authenticated}. An anonymous caller gets
-- auth.uid() = NULL and every helper returns false, so EXECUTE via PUBLIC
-- buys an attacker nothing but an RPC endpoint. Revoke from PUBLIC and
-- re-grant only to the roles that evaluate policies (authenticated) and the
-- server (service_role).
--
-- The authenticated-role warnings for these five are inherent to the
-- RLS-helper pattern and are expected to remain; Supabase's guidance for
-- this exact case is to restrict EXECUTE, which is what this does.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION private.has_role(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_role(text[]) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_my_seller(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_my_seller(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_seller() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_seller() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_staff() TO authenticated, service_role;


-- ---------------------------------------------------------------------------
-- 4. user_has_purchased_product — purchase-history probe
--
-- Takes an arbitrary p_user and answers whether that user has delivered
-- orders. Any signed-in caller could enumerate other customers' purchases.
-- Nothing in the app calls this RPC (checkVerifiedPurchase in
-- lib/reviews.ts queries orders / pre_orders directly via the service
-- role), so authenticated EXECUTE is pure exposure. Keep service_role.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.user_has_purchased_product(uuid, uuid) FROM authenticated;
