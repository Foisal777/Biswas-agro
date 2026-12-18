-- ============================================================================
-- 39_blog_english.sql — English columns for the blog
-- ============================================================================
-- WHY / কেন
--   The language switch can repaint chrome from a client dictionary, but a blog
--   post IS text, and that text lives in the database. These three optional
--   columns hold the owner's English copy. Anything left empty falls back to the
--   Bangla column in the UI (components/blog/localized-blog.tsx), so a post
--   without a translation still reads correctly instead of going blank.
--
--   title_en already existed from 03_catalog_tables.sql; this file adds the
--   rest. Safe to run any number of times (IF NOT EXISTS).
-- ============================================================================

alter table public.blog_posts
  add column if not exists excerpt_en text,
  add column if not exists content_en text,
  add column if not exists tag_en     text;

comment on column public.blog_posts.content_en is
  'English body (markdown). Empty → the Bangla body is shown.';

comment on column public.blog_posts.excerpt_en is
  'English summary. Empty → excerpt_bn is shown.';

select json_build_object(
  'blog_en_columns', (
    select json_agg(column_name order by ordinal_position)
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'blog_posts'
       and column_name like '%\_en'
  )
) as summary;
