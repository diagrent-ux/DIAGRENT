create or replace function public.get_public_rental_availability_info(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_duration interval;
  v_candidate timestamptz;
  v_candidate_local timestamp without time zone;
  v_candidate_end timestamptz;
  v_candidate_start_day date;
  v_candidate_end_day date;
  v_requested_time time without time zone;
  v_conflict_end_day date;
  v_unavailable_from timestamptz;
  v_unavailable_until timestamptz;
  v_day_offset integer;
  v_step integer;
  v_is_open boolean;
  v_opens_at time without time zone;
  v_closes_at time without time zone;
  v_schedule_found boolean;
begin
  if p_product_id is null or p_from is null or p_until is null or p_until <= p_from
     or not exists (select 1 from public.products p where p.id = p_product_id and p.active = true) then
    return jsonb_build_object('available', false, 'next_available_from', null, 'unavailable_from', null, 'unavailable_until', null);
  end if;
  v_duration := p_until - p_from;
  v_candidate := p_from;
  v_candidate_local := p_from at time zone 'Europe/Warsaw';
  v_requested_time := v_candidate_local::time;

  select conflicts.starts_at, conflicts.ends_at into v_unavailable_from, v_unavailable_until
  from (
    select ri.start_at as starts_at, ri.end_at as ends_at
    from public.rental_inquiries ri
    where ri.product_id = p_product_id and ri.status in ('pending', 'confirmed')
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= (p_until at time zone 'Europe/Warsaw')::date
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= (p_from at time zone 'Europe/Warsaw')::date
    union all
    select ab.starts_at, ab.ends_at
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = p_product_id)
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= (p_until at time zone 'Europe/Warsaw')::date
      and (ab.ends_at at time zone 'Europe/Warsaw')::date >= (p_from at time zone 'Europe/Warsaw')::date
  ) conflicts
  order by conflicts.starts_at, conflicts.ends_at desc limit 1;

  for v_step in 1..730 loop
    v_candidate_local := v_candidate at time zone 'Europe/Warsaw';
    v_schedule_found := false;
    for v_day_offset in 0..14 loop
      select h.is_open, h.opens_at, h.closes_at into v_is_open, v_opens_at, v_closes_at
      from public.rental_weekly_hours h
      where h.day_of_week = extract(isodow from (v_candidate_local::date + v_day_offset))::smallint;
      if found and coalesce(v_is_open, false) then
        if v_day_offset > 0 or v_candidate_local::time < v_opens_at then
          v_candidate_local := (v_candidate_local::date + v_day_offset) + v_opens_at;
        elsif v_candidate_local::time > v_closes_at then
          continue;
        else
          v_candidate_local := v_candidate_local::date + v_candidate_local::time;
        end if;
        v_schedule_found := true;
        exit;
      end if;
    end loop;
    if not v_schedule_found then
      return jsonb_build_object('available', false, 'next_available_from', null, 'unavailable_from', v_unavailable_from, 'unavailable_until', v_unavailable_until);
    end if;
    v_candidate := v_candidate_local at time zone 'Europe/Warsaw';
    v_candidate_end := v_candidate + v_duration;
    v_candidate_start_day := (v_candidate at time zone 'Europe/Warsaw')::date;
    v_candidate_end_day := (v_candidate_end at time zone 'Europe/Warsaw')::date;

    select max(conflicts.last_day) into v_conflict_end_day
    from (
      select (ri.end_at at time zone 'Europe/Warsaw')::date as last_day
      from public.rental_inquiries ri
      where ri.product_id = p_product_id and ri.status in ('pending', 'confirmed')
        and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_candidate_end_day
        and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_candidate_start_day
      union all
      select (ab.ends_at at time zone 'Europe/Warsaw')::date
      from public.availability_blocks ab
      where (ab.product_id is null or ab.product_id = p_product_id)
        and (ab.starts_at at time zone 'Europe/Warsaw')::date <= v_candidate_end_day
        and (ab.ends_at at time zone 'Europe/Warsaw')::date >= v_candidate_start_day
    ) conflicts;

    if v_conflict_end_day is null then
      return jsonb_build_object(
        'available', v_candidate = p_from,
        'next_available_from', case when v_candidate = p_from then null else v_candidate end,
        'unavailable_from', v_unavailable_from,
        'unavailable_until', v_unavailable_until
      );
    end if;
    -- Whole calendar days are blocked; restart after the last blocked day.
    -- The weekly-hours loop then selects the next open day's actual opening time.
    v_candidate_local := (v_conflict_end_day + 1)::timestamp without time zone + interval '10 hours';
    v_candidate := v_candidate_local at time zone 'Europe/Warsaw';
  end loop;
  return jsonb_build_object('available', false, 'next_available_from', null, 'unavailable_from', v_unavailable_from, 'unavailable_until', v_unavailable_until);
end;
$function$;
