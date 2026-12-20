-- Count rapid coupon validation attempts atomically per anonymized IP hash.
create or replace function public.record_request_rate_limit(
  p_key_hash text,
  p_window_seconds integer
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_now timestamptz := clock_timestamp();
begin
  if p_key_hash is null or length(p_key_hash) <> 64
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

  return v_count;
end;
$$;

revoke all on function public.record_request_rate_limit(text, integer) from public, anon, authenticated;
grant execute on function public.record_request_rate_limit(text, integer) to service_role;
