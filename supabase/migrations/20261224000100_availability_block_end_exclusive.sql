-- Availability block end timestamps are exclusive. A block ending at midnight
-- does not occupy the calendar day that begins at that midnight.

CREATE OR REPLACE FUNCTION public.check_rental_day_availability(p_product_id uuid, p_from timestamp with time zone, p_until timestamp with time zone, p_exclude_inquiry_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_from_day date;
  v_until_day date;
begin
  if p_product_id is null or p_from is null or p_until is null or p_until <= p_from then
    return false;
  end if;

  v_from_day := (p_from at time zone 'Europe/Warsaw')::date;
  v_until_day := (p_until at time zone 'Europe/Warsaw')::date;

  return not exists (
    select 1
    from public.rental_inquiries ri
    where ri.product_id = p_product_id
      and ri.status in ('pending', 'confirmed')
      and (p_exclude_inquiry_id is null or ri.id <> p_exclude_inquiry_id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_until_day
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_from_day
  )
  and not exists (
    select 1
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = p_product_id)
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= v_until_day
      and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= v_from_day
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.get_public_rental_availability_info(p_product_id uuid, p_from timestamp with time zone, p_until timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_duration interval;
  v_candidate timestamptz;
  v_candidate_local timestamp without time zone;
  v_candidate_end timestamptz;
  v_candidate_start_day date;
  v_candidate_end_day date;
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
    return jsonb_build_object(
      'available', false,
      'next_available_from', null,
      'unavailable_from', null,
      'unavailable_until', null
    );
  end if;

  v_duration := p_until - p_from;
  v_candidate := p_from;

  -- Report the first unavailable interval intersecting the requested calendar days.
  select conflicts.starts_at, conflicts.ends_at
    into v_unavailable_from, v_unavailable_until
  from (
    select ri.start_at as starts_at, ri.end_at as ends_at
    from public.rental_inquiries ri
    where ri.product_id = p_product_id
      and ri.status in ('pending', 'confirmed')
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= (p_until at time zone 'Europe/Warsaw')::date
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= (p_from at time zone 'Europe/Warsaw')::date

    union all

    select ab.starts_at, ab.ends_at
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = p_product_id)
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= (p_until at time zone 'Europe/Warsaw')::date
      and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= (p_from at time zone 'Europe/Warsaw')::date
  ) conflicts
  order by conflicts.starts_at, conflicts.ends_at desc
  limit 1;

  for v_step in 1..730 loop
    v_candidate_local := v_candidate at time zone 'Europe/Warsaw';
    v_schedule_found := false;

    for v_day_offset in 0..14 loop
      select h.is_open, h.opens_at, h.closes_at
        into v_is_open, v_opens_at, v_closes_at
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
      return jsonb_build_object(
        'available', false,
        'next_available_from', null,
        'unavailable_from', v_unavailable_from,
        'unavailable_until', v_unavailable_until
      );
    end if;

    v_candidate := v_candidate_local at time zone 'Europe/Warsaw';
    v_candidate_end := v_candidate + v_duration;
    v_candidate_start_day := (v_candidate at time zone 'Europe/Warsaw')::date;
    v_candidate_end_day := (v_candidate_end at time zone 'Europe/Warsaw')::date;

    select max(conflicts.last_day)
      into v_conflict_end_day
    from (
      select (ri.end_at at time zone 'Europe/Warsaw')::date as last_day
      from public.rental_inquiries ri
      where ri.product_id = p_product_id
        and ri.status in ('pending', 'confirmed')
        and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_candidate_end_day
        and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_candidate_start_day

      union all

      select ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date as last_day
      from public.availability_blocks ab
      where (ab.product_id is null or ab.product_id = p_product_id)
        and (ab.starts_at at time zone 'Europe/Warsaw')::date <= v_candidate_end_day
        and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= v_candidate_start_day
    ) conflicts;

    if v_conflict_end_day is null then
      return jsonb_build_object(
        'available', v_candidate = p_from,
        'next_available_from', case when v_candidate = p_from then null else v_candidate end,
        'unavailable_from', v_unavailable_from,
        'unavailable_until', v_unavailable_until
      );
    end if;

    -- The block's end is exclusive. Search the next day after its last blocked day.
    -- The configured pickup opening time remains 10:00 for the public next-date suggestion.
    v_candidate_local := (v_conflict_end_day + 1)::timestamp without time zone + interval '10 hours';
    v_candidate := v_candidate_local at time zone 'Europe/Warsaw';
  end loop;

  return jsonb_build_object(
    'available', false,
    'next_available_from', null,
    'unavailable_from', v_unavailable_from,
    'unavailable_until', v_unavailable_until
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.get_public_rental_blocked_days(p_product_id uuid, p_from date, p_until date, p_exclude_inquiry_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(blocked_day date)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with unavailable_ranges as (
    select
      (ri.start_at at time zone 'Europe/Warsaw')::date as first_day,
      (ri.end_at at time zone 'Europe/Warsaw')::date as last_day
    from public.rental_inquiries ri
    where ri.product_id = p_product_id
      and ri.status in ('pending', 'confirmed')
      and (p_exclude_inquiry_id is null or ri.id <> p_exclude_inquiry_id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= p_until
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= p_from

    union all

    select
      (ab.starts_at at time zone 'Europe/Warsaw')::date as first_day,
      ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date as last_day
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = p_product_id)
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= p_until
      and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= p_from
  )
  select distinct days.day_value::date as blocked_day
  from unavailable_ranges r
  cross join lateral generate_series(
    greatest(r.first_day, p_from)::timestamp,
    least(r.last_day, p_until)::timestamp,
    interval '1 day'
  ) as days(day_value)
  where r.first_day <= r.last_day
  order by blocked_day;
$function$


CREATE OR REPLACE FUNCTION public.guard_availability_block_calendar_days()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_start_day date;
  v_end_day date;
  v_product_id uuid;
begin
  v_start_day := (new.starts_at at time zone 'Europe/Warsaw')::date;
  v_end_day := ((new.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date;

  if new.product_id is null then
    for v_product_id in
      select p.id from public.products p order by p.id
    loop
      perform pg_advisory_xact_lock(hashtextextended(v_product_id::text, 0));
    end loop;
  else
    perform pg_advisory_xact_lock(hashtextextended(new.product_id::text, 0));
  end if;

  if exists (
    select 1
    from public.rental_inquiries ri
    where ri.status in ('pending', 'confirmed')
      and (new.product_id is null or ri.product_id = new.product_id)
      and (tg_op <> 'UPDATE' or ri.id is distinct from old.id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_end_day
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_start_day
  ) then
    raise exception using
      errcode = '23P01',
      message = 'RENTAL_CALENDAR_BLOCK_CONFLICT',
      detail = 'The requested calendar block overlaps an active rental.';
  end if;

  return new;
end;
$function$


CREATE OR REPLACE FUNCTION public.guard_rental_calendar_days()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_start_day date;
  v_end_day date;
  v_exclude_id uuid;
begin
  if new.status not in ('pending', 'confirmed') or new.product_id is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_exclude_id := old.id;
  else
    v_exclude_id := null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.product_id::text, 0));

  v_start_day := (new.start_at at time zone 'Europe/Warsaw')::date;
  v_end_day := (new.end_at at time zone 'Europe/Warsaw')::date;

  if exists (
    select 1
    from public.rental_inquiries ri
    where ri.product_id = new.product_id
      and ri.status in ('pending', 'confirmed')
      and (v_exclude_id is null or ri.id <> v_exclude_id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_end_day
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_start_day
  ) then
    raise exception using
      errcode = '23P01',
      message = 'RENTAL_CALENDAR_DAY_CONFLICT',
      detail = 'One or more calendar days in this rental are already reserved.';
  end if;

  if exists (
    select 1
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = new.product_id)
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= v_end_day
      and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= v_start_day
  ) then
    raise exception using
      errcode = '23P01',
      message = 'RENTAL_CALENDAR_BLOCK_CONFLICT',
      detail = 'One or more calendar days are blocked for this product.';
  end if;

  return new;
end;
$function$


CREATE OR REPLACE FUNCTION public.has_manual_product_availability_block(p_product_id uuid, p_day date DEFAULT ((now() AT TIME ZONE 'Europe/Warsaw'::text))::date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    when p_product_id is null or p_day is null then false
    else exists (
      select 1
      from public.availability_blocks ab
      where ab.product_id = p_product_id
        and p_day between
          (ab.starts_at at time zone 'Europe/Warsaw')::date
          and
          ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date
    )
  end;
$function$

