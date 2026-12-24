-- ==========================================================================
-- 58_order_no_max_plus_one.sql
-- gen_order_no() / set_complaint_ticket(): number after the HIGHEST used
-- today, not `count(*) + 1`.
--
-- The count-based version breaks permanently once a row is deleted (admin
-- order delete, migration 43): with orders 0001, 0002, 0004, 0005, 0006
-- present, count(*) + 1 = 6 — so every new order generates BA-…-0006,
-- hits 23505, and the customer sees the generic "অর্ডার সম্পন্ন করা
-- যায়নি" until the day rolls over. Source file 07 is updated the same
-- way; this migration rewrites the two live functions in place.
-- ==========================================================================

create or replace function public.gen_order_no()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  seq int;
begin
  perform pg_advisory_xact_lock(hashtext('gen_order_no_' || current_date::text));
  select coalesce(max(substring(order_no from '(\d+)$')::int), 0) + 1
    into seq
    from public.orders
   where created_at::date = current_date;
  return 'BA-' || to_char(now(), 'YYMMDD') || '-' || lpad(seq::text, 4, '0');
end;
$$;

create or replace function public.set_complaint_ticket()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  seq int;
begin
  if new.ticket_no is null or new.ticket_no = '' then
    perform pg_advisory_xact_lock(hashtext('set_complaint_ticket_' || current_date::text));
    select coalesce(max(substring(ticket_no from '(\d+)$')::int), 0) + 1
      into seq
      from public.complaints
     where created_at::date = current_date;
    new.ticket_no := 'CMP-' || to_char(now(), 'YYMMDD') || '-' || lpad(seq::text, 4, '0');
  end if;
  return new;
end;
$$;
