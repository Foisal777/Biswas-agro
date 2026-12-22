-- ==========================================================================
-- 48_live_presence.sql
-- Anonymous real-time presence tracking (zero PII, zero IP storage, zero
-- browser Supabase SDK needed). Service-role only via server API routes.
-- ==========================================================================

create table if not exists public.site_presence (
  session_id text primary key check (char_length(session_id) between 12 and 64),
  product_id uuid references public.products(id) on delete cascade,
  path text not null default '/' check (char_length(path) between 1 and 160),
  device_kind text not null default 'desktop' check (device_kind in ('mobile', 'desktop')),
  last_seen timestamptz not null default now()
);

create index if not exists site_presence_last_seen_idx
  on public.site_presence (last_seen desc);

create index if not exists site_presence_product_seen_idx
  on public.site_presence (product_id, last_seen desc)
  where product_id is not null;

alter table public.site_presence enable row level security;

revoke all on public.site_presence from public, anon, authenticated;
grant all on public.site_presence to service_role;

-- --------------------------------------------------------------------------
-- Record a heartbeat and return live counts for the site & optional product.
-- Active window = 90 seconds; stale rows (> 10 min) are pruned inline.
-- --------------------------------------------------------------------------
create or replace function public.presence_heartbeat(
  p_session_id text,
  p_product_id uuid default null,
  p_path text default '/',
  p_device text default 'desktop'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session text := trim(coalesce(p_session_id, ''));
  v_path text := left(coalesce(nullif(trim(p_path), ''), '/'), 160);
  v_device text := case when p_device = 'mobile' then 'mobile' else 'desktop' end;
  v_product_id uuid := null;
  v_cutoff timestamptz := now() - interval '90 seconds';
  v_site_viewers integer := 0;
  v_product_viewers integer := 0;
begin
  if char_length(v_session) < 12 or char_length(v_session) > 64 then
    return jsonb_build_object('site_viewers', 0, 'product_viewers', 0);
  end if;

  if left(v_path, 1) <> '/' then
    v_path := '/';
  end if;

  if p_product_id is not null then
    select id into v_product_id
    from public.products
    where id = p_product_id
      and is_active = true;
  end if;

  insert into public.site_presence (session_id, product_id, path, device_kind, last_seen)
  values (v_session, v_product_id, v_path, v_device, now())
  on conflict (session_id) do update
    set product_id = excluded.product_id,
        path = excluded.path,
        device_kind = excluded.device_kind,
        last_seen = now();

  delete from public.site_presence
  where last_seen < now() - interval '10 minutes';

  select
    count(*)::integer,
    case
      when v_product_id is null then 0
      else count(*) filter (where product_id = v_product_id)::integer
    end
  into v_site_viewers, v_product_viewers
  from public.site_presence
  where last_seen >= v_cutoff;

  return jsonb_build_object(
    'site_viewers', v_site_viewers,
    'product_viewers', v_product_viewers
  );
end;
$$;

-- --------------------------------------------------------------------------
-- Remove a session immediately when a tab closes or navigates away.
-- Only create when absent so re-running 48 after 49_presence_broadcast_returns.sql
-- neither fails on return-type mismatch nor downgrades jsonb -> void.
-- --------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.presence_leave(text)') is null then
    execute $fn$
      create function public.presence_leave(p_session_id text)
      returns void
      language sql
      security definer
      set search_path = public, pg_temp
      as $body$
        delete from public.site_presence
        where session_id = trim(coalesce(p_session_id, ''));
      $body$;
    $fn$;
  end if;
end $$;

-- --------------------------------------------------------------------------
-- Full real-time snapshot for the admin panel (/foisal).
-- --------------------------------------------------------------------------
create or replace function public.presence_snapshot(p_window_seconds integer default 90)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seconds integer := greatest(30, least(coalesce(p_window_seconds, 90), 600));
  v_cutoff timestamptz := now() - make_interval(secs => v_seconds);
  v_site_viewers integer := 0;
  v_mobile_viewers integer := 0;
  v_desktop_viewers integer := 0;
  v_product_page_viewers integer := 0;
  v_products jsonb := '[]'::jsonb;
  v_pages jsonb := '[]'::jsonb;
begin
  delete from public.site_presence
  where last_seen < now() - interval '10 minutes';

  select
    count(*)::integer,
    count(*) filter (where device_kind = 'mobile')::integer,
    count(*) filter (where device_kind = 'desktop')::integer,
    count(*) filter (where product_id is not null)::integer
  into
    v_site_viewers,
    v_mobile_viewers,
    v_desktop_viewers,
    v_product_page_viewers
  from public.site_presence
  where last_seen >= v_cutoff;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'product_id', agg.product_id,
        'slug', agg.slug,
        'name_bn', agg.name_bn,
        'name_en', agg.name_en,
        'image', agg.image,
        'price', agg.price,
        'viewers', agg.viewers,
        'mobile_viewers', agg.mobile_viewers
      )
      order by agg.viewers desc, agg.name_bn asc
    ),
    '[]'::jsonb
  )
  into v_products
  from (
    select
      sp.product_id,
      p.slug,
      p.name_bn,
      p.name_en,
      p.image,
      p.price,
      count(*)::integer as viewers,
      count(*) filter (where sp.device_kind = 'mobile')::integer as mobile_viewers
    from public.site_presence sp
    join public.products p on p.id = sp.product_id
    where sp.last_seen >= v_cutoff
      and sp.product_id is not null
    group by sp.product_id, p.slug, p.name_bn, p.name_en, p.image, p.price
    order by viewers desc, p.name_bn asc
    limit 20
  ) agg;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'path', pg.path,
        'viewers', pg.viewers
      )
      order by pg.viewers desc, pg.path asc
    ),
    '[]'::jsonb
  )
  into v_pages
  from (
    select
      sp.path,
      count(*)::integer as viewers
    from public.site_presence sp
    where sp.last_seen >= v_cutoff
    group by sp.path
    order by viewers desc, sp.path asc
    limit 12
  ) pg;

  return jsonb_build_object(
    'site_viewers', v_site_viewers,
    'mobile_viewers', v_mobile_viewers,
    'desktop_viewers', v_desktop_viewers,
    'product_page_viewers', v_product_page_viewers,
    'window_seconds', v_seconds,
    'products', v_products,
    'pages', v_pages
  );
end;
$$;

revoke all on function public.presence_heartbeat(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.presence_heartbeat(text, uuid, text, text) to service_role;

revoke all on function public.presence_leave(text) from public, anon, authenticated;
grant execute on function public.presence_leave(text) to service_role;

revoke all on function public.presence_snapshot(integer) from public, anon, authenticated;
grant execute on function public.presence_snapshot(integer) to service_role;
