-- ============================================================================
-- 37 — more tables the browser never writes + no orders for unapproved goods
-- ----------------------------------------------------------------------------
-- The app reaches all of these through the server (service key). The grants
-- left to `anon` / `authenticated` only served someone calling Supabase's REST
-- API directly:
--   cameras   a seller (even unapproved) linked to a farm could read stream_url
--             and stream_key, and add channels past the app's limits;
--   push_subscriptions  an endpoint the server later POSTs to, unvalidated;
--   custom_combos, contact_messages, newsletter_subscribers  writes that skip
--             server validation and rate limits.
-- Safe to run more than once.
-- ============================================================================

revoke select, insert, update, delete, truncate on public.cameras from anon, authenticated;

revoke insert, update, delete, truncate on
  public.push_subscriptions,
  public.custom_combos,
  public.contact_messages,
  public.newsletter_subscribers
from anon, authenticated;

-- A pending or rejected product is hidden from the shop but could still be
-- ordered by sending its id. place_order() inserts the lines in its own
-- transaction, so refusing here cancels the whole order cleanly.
create or replace function public.refuse_unapproved_order_item()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_name text;
begin
  select name_bn into v_name
    from public.products
   where id = new.product_id and approval_status <> 'approved';
  if found then
    raise exception 'PRODUCT_UNAVAILABLE:%', v_name;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_order_items_approved on public.order_items;
create trigger trg_order_items_approved
  before insert on public.order_items
  for each row execute function public.refuse_unapproved_order_item();

-- Check 1: sellers linked to a farm that belongs to someone else, or to nobody.
-- The old application form let an applicant pick ANY farm. Review each row; if
-- the link is wrong, set sellers.farm_id to null for that seller.
--
--   select s.id, s.name_bn, s.phone, s.status, f.name_bn as farm, f.owner_user_id
--     from public.sellers s
--     join public.farms f on f.id = s.farm_id
--    where f.owner_user_id is distinct from s.user_id;

-- Check 2: TV channels, to spot any that you do not recognise.
--
--   select c.id, c.name_bn, c.stream_url, f.name_bn as farm
--     from public.cameras c join public.farms f on f.id = c.farm_id
--    where c.cloud_provider = 'tv';
