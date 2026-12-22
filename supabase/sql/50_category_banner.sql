-- ==========================================================================
-- 50_category_banner.sql
-- Adds an optional hero banner column to public.categories so admins can
-- upload a dedicated category card pic (`image`), logo/icon (`icon`), and
-- hero banner (`banner`) independently from /foisal/categories.
-- ==========================================================================

alter table public.categories
  add column if not exists banner text;

comment on column public.categories.image is 'Card thumbnail URL shown on /categories and homepage cards.';
comment on column public.categories.banner is 'Optional hero banner URL shown on /categories/[slug]; falls back to image.';
comment on column public.categories.icon is 'Lucide icon keyword, emoji, or uploaded logo URL rendered by CategoryIcon.';
