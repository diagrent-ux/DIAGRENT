-- Align the suggested next available pickup with the configured weekly pickup hours.
-- A reservation or block ending at midnight must not produce a public 00:00 pickup suggestion.
begin;

create or replace function public.get_public_rental_availability_info(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_duration interval;
  v_candidate timestamptz;
  v_conflict_end timestamptz;
  v_unavailable_from timestamptz;
  v_unavailable_until timestamptz;
  v_candidate_local timestamp without time zone;
  v_candidate_date date;
  v_is_open boolean;
  v_opens_at time without time zone;
  v_closes_at time without time zone;
  v_schedule_found boolean;
  v_day_offset integer;
  v_step integer;
begin
  if p_product_id is null or p_from is null or p_until is null or p_until <= p_from then
    return jsonb_build_object(
      'available', false,
      'next_available_from', null,
      'unavailable_from', null,
      'unavailable_until', null
    );
  end if;

  if not exists (
    select 1
    from public.products p
    where p.id = p_product_id
      and p.active = true
  ) then
    return jsonb_build_object(
      'available', false,
      'next_available_from', null,
      'unavailable_from', null,
      'unavailable_until', null
    );
  end if;

  -- Identify the first actual interval overlapping the requested rental.
  -- Returning its dates does not expose who booked or why the interval is blocked.
  select conflicts.starts_at, conflicts.ends_at
    into v_unavailable_from, v_unavailable_until
  from (
    select ri.start_at as starts_at, ri.end_at as ends_at
    from public.rental_inquiries ri
    where ri.product_id = p_product_id
      and ri.status in ('pending', 'confirmed')
      and ri.start_at < p_until
      and ri.end_at > p_from

    union all

    select ab.starts_at, ab.ends_at
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = p_product_id)
      and ab.starts_at < p_until
      and ab.ends_at > p_from
  ) conflicts
  order by conflicts.starts_at, conflicts.ends_at desc
  limit 1;

  v_duration := p_until - p_from;
  v_candidate := p_from;

  -- Move through conflicts, but always snap the candidate to an allowed
  -- pickup time from rental_weekly_hours in the Europe/Warsaw business timezone.
  for v_step in 1..730 loop
    v_candidate_local := v_candidate at time zone 'Europe/Warsaw';
    v_schedule_found := false;

    -- Find the next day on which pickup is enabled. If the candidate is before
    -- opening, use opens_at; if it is after closing, continue to the next day.
    for v_day_offset in 0..14 loop
      v_candidate_date := v_candidate_local::date + v_day_offset;

      select h.is_open, h.opens_at, h.closes_at
        into v_is_open, v_opens_at, v_closes_at
      from public.rental_weekly_hours h
      where h.day_of_week = extract(isodow from v_candidate_date)::smallint;

      if found and coalesce(v_is_open, false) then
        if v_day_offset > 0 or v_candidate_local::time < v_opens_at then
          v_candidate := (v_candidate_date + v_opens_at) at time zone 'Europe/Warsaw';
        elsif v_candidate_local::time > v_closes_at then
          continue;
        end if;

        v_schedule_found := true;
        exit;
      end if;
    end loop;

    if not v_schedule_found then
      return jsonb_build_object(
        'available', false,
        'next_available_from', null,
        'unavailable_from', v_unavailable_from,
        'unavailable_until', v_unavailable_until
      );
    end if;

    -- Recheck after each schedule adjustment: the shifted interval may overlap
    -- another reservation or block. Continue until an unblocked pickup is found.
    select max(conflicts.ends_at)
      into v_conflict_end
    from (
      select ri.end_at as ends_at
      from public.rental_inquiries ri
      where ri.product_id = p_product_id
        and ri.status in ('pending', 'confirmed')
        and ri.start_at < v_candidate + v_duration
        and ri.end_at > v_candidate

      union all

      select ab.ends_at
      from public.availability_blocks ab
      where (ab.product_id is null or ab.product_id = p_product_id)
        and ab.starts_at < v_candidate + v_duration
        and ab.ends_at > v_candidate
    ) conflicts;

    if v_conflict_end is null then
      return jsonb_build_object(
        'available', v_candidate = p_from,
        'next_available_from', case when v_candidate = p_from then null else v_candidate end,
        'unavailable_from', v_unavailable_from,
        'unavailable_until', v_unavailable_until
      );
    end if;

    v_candidate := greatest(v_candidate, v_conflict_end);
  end loop;

  return jsonb_build_object(
    'available', false,
    'next_available_from', null,
    'unavailable_from', v_unavailable_from,
    'unavailable_until', v_unavailable_until
  );
end;
$$;

revoke all on function public.get_public_rental_availability_info(uuid, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.get_public_rental_availability_info(uuid, timestamptz, timestamptz)
  to anon, authenticated, service_role;

comment on function public.get_public_rental_availability_info(uuid, timestamptz, timestamptz)
  is 'Returns public availability and earliest subsequent free pickup aligned to weekly rental opening hours in Europe/Warsaw, plus the first overlapping unavailable interval; never exposes customer or calendar-block details.';

commit;
