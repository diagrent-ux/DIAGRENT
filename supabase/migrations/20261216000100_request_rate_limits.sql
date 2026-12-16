-- DIAGRENT: atomic server-side rate limiting for public inquiry endpoints.
create table if not exists public.request_rate_limits (
  key_hash text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now()
);

alter table public.request_rate_limits enable row level security;
revoke all on public.request_rate_limits from anon, authenticated;
grant usage on schema public to service_role;

create or replace function public.consume_request_rate_limit(
  p_key_hash text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_now timestamptz := clock_timestamp();
begin
  if p_key_hash is null or length(p_key_hash) <> 64
     or p_max_requests < 1 or p_max_requests > 1000
     or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.request_rate_limits(key_hash, window_started_at, request_count, updated_at)
  values (p_key_hash, v_now, 1, v_now)
  on conflict (key_hash) do update
    set window_started_at = case
          when public.request_rate_limits.window_started_at <= v_now - make_interval(secs => p_window_seconds)
          then v_now else public.request_rate_limits.window_started_at end,
        request_count = case
          when public.request_rate_limits.window_started_at <= v_now - make_interval(secs => p_window_seconds)
          then 1 else public.request_rate_limits.request_count + 1 end,
        updated_at = v_now
  returning request_count into v_count;

  -- Periodic lightweight cleanup; stale IP hashes are not retained indefinitely.
  if mod(extract(epoch from v_now)::bigint, 100) = 0 then
    delete from public.request_rate_limits
    where updated_at < v_now - interval '2 days';
  end if;

  return v_count <= p_max_requests;
end;
$$;

revoke all on function public.consume_request_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_request_rate_limit(text, integer, integer) to service_role;
