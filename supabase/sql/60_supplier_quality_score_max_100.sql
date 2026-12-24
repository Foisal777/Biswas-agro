-- ============================================================================
-- 60_supplier_quality_score_max_100.sql
-- ----------------------------------------------------------------------------
-- quality_score could exceed 100. The view blended rating (max 60) +
-- complaints (max 40) + delivered volume (max 20) = 120, so a perfect seller
-- with a few deliveries displayed e.g. 107/100. Rescale the weights to sum to
-- exactly 100: rating 60, complaints 30, delivery volume 10. Same view,
-- same columns — only the final expression changes. Idempotent
-- (CREATE OR REPLACE VIEW).
-- ============================================================================

create or replace view public.v_supplier_quality
with (security_invoker = false) as
with review_stats as (
  select seller_id,
         count(*)::int                                        as review_count,
         coalesce(round(avg(rating)::numeric, 2), 0)          as avg_rating,
         coalesce(round(avg(seller_rating)::numeric, 2), 0)   as avg_seller_rating,
         count(*) filter (where rating <= 2)::int             as low_rating_count
    from public.reviews
   where seller_id is not null and status = 'published'
   group by seller_id
),
complaint_stats as (
  select seller_id,
         count(*)::int                                        as complaint_count,
         count(*) filter (where status = 'resolved')::int     as resolved_count
    from public.complaints
   where seller_id is not null
   group by seller_id
),
order_stats as (
  select seller_id,
         count(*)::int                                        as sub_order_count,
         count(*) filter (where status = 'delivered')::int    as delivered_count
    from public.sub_orders
   where seller_id is not null
   group by seller_id
)
select
  s.id      as seller_id,
  s.slug,
  s.name_bn,
  s.status,
  coalesce(r.review_count, 0)                                  as review_count,
  coalesce(r.avg_rating, 0)                                    as avg_rating,
  coalesce(r.avg_seller_rating, 0)                             as avg_seller_rating,
  coalesce(r.low_rating_count, 0)                              as low_rating_count,
  coalesce(c.complaint_count, 0)                               as complaint_count,
  coalesce(c.resolved_count, 0)                               as resolved_count,
  coalesce(o.sub_order_count, 0)                               as sub_order_count,
  coalesce(o.delivered_count, 0)                               as delivered_count,
  case when coalesce(o.sub_order_count, 0) = 0 then 0
       else round(coalesce(c.complaint_count, 0)::numeric / o.sub_order_count, 4) end as complaint_rate,
  case when coalesce(o.sub_order_count, 0) = 0 then 1
       else round(coalesce(o.delivered_count, 0)::numeric / o.sub_order_count, 4) end as on_time_rate,
  /* Weights sum to exactly 100 (rating 60 + complaints 30 + delivery
     volume 10). The old 60/40/20 weights capped at 120, so a perfect
     seller displayed 107/100 — see migration 60. */
  round(
    coalesce(r.avg_rating, 0) * 12
    + (100 * (1 - least(1, case when coalesce(o.sub_order_count, 0) = 0 then 0
                                else coalesce(c.complaint_count, 0)::numeric / o.sub_order_count end))) * 0.3
    + least(10, coalesce(o.delivered_count, 0))
  , 2)                                                          as quality_score
from public.sellers s
left join review_stats r    on r.seller_id = s.id
left join complaint_stats c on c.seller_id = s.id
left join order_stats o     on o.seller_id = s.id;
