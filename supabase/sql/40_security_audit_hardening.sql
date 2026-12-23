-- ============================================================================
-- 40 — security audit hardening (live verification follow-up)
-- ----------------------------------------------------------------------------
-- Closes gaps identified during the live Supabase security audit:
--   1. Revokes default PUBLIC/anon/authenticated EXECUTE on internal and
--      trigger-only SECURITY DEFINER functions (notably role_permissions_effective,
--      coupon_allows_user, recalc_product_rating, and sync_product_images, which
--      are only called by server-side service_role routes or triggers).
--      NOTE: RLS helper functions (is_admin, is_staff, is_seller, is_my_seller,
--      has_role) intentionally remain executable by authenticated/anon callers.
--   2. Adds pg_temp to search_path on functions previously set to public only.
--   3. Drops unused public INSERT WITH CHECK (true) policies on contact_messages
--      and newsletter_subscribers (client INSERT was already revoked in 37;
--      /api/contact and /api/newsletter write through service_role).
--   4. Revokes write/DDL privileges on read-only views and unnecessary
--      TRUNCATE/REFERENCES/TRIGGER privileges on core tables.
--   5. Removes direct client upload/update/delete for complaint-photos (all
--      uploads go through server-side /api/upload with MIME & size validation).
-- Safe to run more than once.
-- ============================================================================

-- 1. Lock down internal / server-only RPCs
revoke execute on function public.role_permissions_effective(text) from public, anon, authenticated;
grant execute on function public.role_permissions_effective(text) to service_role;

revoke execute on function public.coupon_allows_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.coupon_allows_user(uuid, uuid) to service_role;

revoke execute on function public.recalc_product_rating(uuid) from public, anon, authenticated;
grant execute on function public.recalc_product_rating(uuid) to service_role;

revoke execute on function public.sync_product_images(uuid) from public, anon, authenticated;
grant execute on function public.sync_product_images(uuid) to service_role;

-- Trigger-only SECURITY DEFINER functions (PostgreSQL executes triggers as owner)
revoke execute on function public.guard_profile_role() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.notify_admins_on_new_order() from public, anon, authenticated;
revoke execute on function public.notify_seller_on_new_sub_order() from public, anon, authenticated;
revoke execute on function public.on_order_delivered() from public, anon, authenticated;
revoke execute on function public.support_touch_chat() from public, anon, authenticated;
revoke execute on function public.trg_product_images_sync() from public, anon, authenticated;
revoke execute on function public.trg_review_photos_sync() from public, anon, authenticated;
revoke execute on function public.trg_reviews_recalc() from public, anon, authenticated;

-- 2. Harden search_path to include pg_temp (guards against temp-object shadowing)
alter function public.notify_admins_on_new_order() set search_path = public, pg_temp;
alter function public.notify_seller_on_new_sub_order() set search_path = public, pg_temp;
alter function public.support_touch_chat() set search_path = public, pg_temp;
alter function public.refuse_unapproved_order_item() set search_path = public, pg_temp;
alter function public.chat_claim(uuid, uuid) set search_path = public, pg_temp;
alter function public.chat_close(uuid, text, uuid) set search_path = public, pg_temp;
alter function public.chat_sweep() set search_path = public, pg_temp;

-- 3. Drop obsolete permissive INSERT policies (writes go through service_role APIs)
drop policy if exists "anyone can send a contact message" on public.contact_messages;
drop policy if exists "anyone can subscribe" on public.newsletter_subscribers;

-- 4. Least-privilege grants on read-only views and core tables
revoke insert, update, delete, truncate, references, trigger
  on public.public_cameras, public.public_sellers, public.v_team_members
  from anon, authenticated;

revoke truncate, references, trigger
  on public.orders,
     public.complaints,
     public.profiles,
     public.cameras,
     public.contact_messages,
     public.custom_combos,
     public.newsletter_subscribers,
     public.push_subscriptions
  from anon, authenticated;

-- 5. Keep complaint-photos uploads strictly server-side (via /api/upload)
drop policy if exists "users upload own public images" on storage.objects;
create policy "users upload own public images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = any (array['avatars'::text, 'review-photos'::text])
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "users update own public images" on storage.objects;
create policy "users update own public images"
  on storage.objects for update to authenticated
  using (
    bucket_id = any (array['avatars'::text, 'review-photos'::text])
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "users delete own public images" on storage.objects;
create policy "users delete own public images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = any (array['avatars'::text, 'review-photos'::text])
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
