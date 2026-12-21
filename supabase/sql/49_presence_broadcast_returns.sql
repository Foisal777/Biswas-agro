-- ==========================================================================
-- 49_presence_broadcast_returns.sql
-- Return previous product_id and updated counts from presence_heartbeat() and
-- presence_leave() so the server can broadcast instant (<200ms) count drops
-- and joins to every connected viewer via Supabase Realtime Broadcast.
-- ==========================================================================

-- Return type of presence_leave changes from void -> jsonb; drop first.
drop function if exists public.presence_leave(text);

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
  v_prev_product_id uuid := null;
  v_cutoff timestamptz := now() - interval '90 seconds';
  v_site_viewers integer := 0;
  v_product_viewers integer := 0;
  v_prev_product_viewers integer := 0;
begin
  if char_length(v_session) < 12 or char_length(v_session) > 64 then
    return jsonb_build_object(
      'site_viewers', 0,
      'product_viewers', 0,
      'prev_product_id', null,
      'prev_product_viewers', 0
    );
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

  -- Capture the previous product this session was viewing (for instant leave broadcast).
  select product_id into v_prev_product_id
  from public.site_presence
  where session_id = v_session;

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
    end,
    case
      when v_prev_product_id is null or v_prev_product_id = v_product_id then 0
      else count(*) filter (where product_id = v_prev_product_id)::integer
    end
  into v_site_viewers, v_product_viewers, v_prev_product_viewers
  from public.site_presence
  where last_seen >= v_cutoff;

  return jsonb_build_object(
    'site_viewers', v_site_viewers,
    'product_viewers', v_product_viewers,
    'prev_product_id', case when v_prev_product_id is distinct from v_product_id then v_prev_product_id else null end,
    'prev_product_viewers', v_prev_product_viewers
  );
end;
$$;

create or replace function public.presence_leave(p_session_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session text := trim(coalesce(p_session_id, ''));
  v_left_product_id uuid := null;
  v_cutoff timestamptz := now() - interval '90 seconds';
  v_site_viewers integer := 0;
  v_product_viewers integer := 0;
begin
  delete from public.site_presence
  where session_id = v_session
  returning product_id into v_left_product_id;

  select
    count(*)::integer,
    case
      when v_left_product_id is null then 0
      else count(*) filter (where product_id = v_left_product_id)::integer
    end
  into v_site_viewers, v_product_viewers
  from public.site_presence
  where last_seen >= v_cutoff;

  return jsonb_build_object(
    'left', v_left_product_id is not null,
    'product_id', v_left_product_id,
    'site_viewers', v_site_viewers,
    'product_viewers', v_product_viewers
  );
end;
$$;

-- Helper for fast fallback polling (GET /api/presence?productId=...)
create or replace function public.presence_counts(p_product_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'site_viewers', count(*)::integer,
    'product_viewers', case
      when p_product_id is null then 0
      else count(*) filter (where product_id = p_product_id)::integer
    end
  )
  from public.site_presence
  where last_seen >= now() - interval '90 seconds';
$$;

revoke all on function public.presence_heartbeat(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.presence_heartbeat(text, uuid, text, text) to service_role;

revoke all on function public.presence_leave(text) from public, anon, authenticated;
grant execute on function public.presence_leave(text) to service_role;

revoke all on function public.presence_counts(uuid) from public, anon, authenticated;
grant execute on function public.presence_counts(uuid) to service_role;
