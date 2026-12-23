-- DIAGRENT full-calendar-day availability.
-- The whole local calendar day of pickup AND return is reserved.
-- All date comparisons use the business timezone Europe/Warsaw.

create or replace function public.check_rental_day_availability(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz,
  p_exclude_inquiry_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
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
      and (ab.ends_at at time zone 'Europe/Warsaw')::date >= v_from_day
  );
end;
$$;

revoke all on function public.check_rental_day_availability(uuid, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.check_rental_day_availability(uuid, timestamptz, timestamptz, uuid)
  to service_role;

create or replace function public.check_public_rental_availability(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (
    select 1 from public.products p
    where p.id = p_product_id and p.active = true
  ) then
    return false;
  end if;
  return public.check_rental_day_availability(p_product_id, p_from, p_until, null);
end;
$$;

revoke all on function public.check_public_rental_availability(uuid, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.check_public_rental_availability(uuid, timestamptz, timestamptz)
  to anon, authenticated, service_role;

create or replace function public.get_public_rental_blocked_days(
  p_product_id uuid,
  p_from date,
  p_until date,
  p_exclude_inquiry_id uuid default null
)
returns table(blocked_day date)
language sql
security definer
set search_path = ''
as $$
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
      (ab.starts_at at time zone 'Europe/Warsaw')::date,
      (ab.ends_at at time zone 'Europe/Warsaw')::date
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = p_product_id)
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= p_until
      and (ab.ends_at at time zone 'Europe/Warsaw')::date >= p_from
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
$$;

revoke all on function public.get_public_rental_blocked_days(uuid, date, date, uuid)
  from public, anon, authenticated;
grant execute on function public.get_public_rental_blocked_days(uuid, date, date, uuid)
  to anon, authenticated, service_role;

create or replace function public.get_public_rental_availability_info(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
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
    return jsonb_build_object(
      'available', false,
      'next_available_from', null,
      'unavailable_from', null,
      'unavailable_until', null
    );
  end if;

  v_duration := p_until - p_from;
  v_candidate := p_from;
  v_candidate_local := p_from at time zone 'Europe/Warsaw';
  v_requested_time := v_candidate_local::time;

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
      and (ab.ends_at at time zone 'Europe/Warsaw')::date >= (p_from at time zone 'Europe/Warsaw')::date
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

    -- Both ends of every reservation are blocked. The next candidate must start
    -- on the calendar day AFTER the latest conflicting return/block day.
    v_candidate_local := (v_conflict_end_day + 1) + v_requested_time;
    v_candidate := v_candidate_local at time zone 'Europe/Warsaw';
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

create or replace function public.guard_rental_calendar_days()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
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
      and (ab.ends_at at time zone 'Europe/Warsaw')::date >= v_start_day
  ) then
    raise exception using
      errcode = '23P01',
      message = 'RENTAL_CALENDAR_BLOCK_CONFLICT',
      detail = 'One or more calendar days are blocked for this product.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_rental_calendar_days on public.rental_inquiries;
create trigger trg_guard_rental_calendar_days
before insert or update of product_id, start_at, end_at, status
on public.rental_inquiries
for each row
execute function public.guard_rental_calendar_days();

revoke all on function public.guard_rental_calendar_days() from public, anon, authenticated;

-- Every write path now uses the same full-day availability rule, including extension approval.
-- When a rental already uses a promotional coupon, apply that coupon to
-- additional extension days instead of stacking it with tiered long-rental discounts.
create or replace function public.review_rental_extension(
  p_request_id uuid,
  p_decision text,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.rental_extension_requests%rowtype;
  v_rental public.rental_inquiries%rowtype;
  v_product public.products%rowtype;
  v_conflict uuid;
  v_days integer;
  v_day integer;
  v_discount numeric(6,3);
  v_total numeric(12,2) := 0;
  v_previous_total numeric(12,2);
  v_note text := nullif(left(trim(coalesce(p_admin_note, '')), 1000), '');
begin
  if p_decision is null or p_decision not in ('approve', 'reject') then
    return jsonb_build_object('result', 'invalid_decision');
  end if;

  select * into v_request
  from public.rental_extension_requests
  where id = p_request_id
  for update;

  if not found then
    return jsonb_build_object('result', 'request_not_found');
  end if;
  if v_request.status <> 'pending' then
    return jsonb_build_object('result', 'request_already_reviewed', 'status', v_request.status);
  end if;

  select * into v_rental
  from public.rental_inquiries
  where id = v_request.rental_id
  for update;

  if not found then
    return jsonb_build_object('result', 'rental_not_found');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_rental.product_id::text, 0));

  if p_decision = 'reject' then
    update public.rental_extension_requests
    set status = 'rejected', admin_note = v_note, reviewed_at = now()
    where id = p_request_id and status = 'pending';
    return jsonb_build_object('result', 'rejected', 'rental_id', v_rental.id);
  end if;

  if v_rental.status <> 'confirmed' then
    return jsonb_build_object('result', 'rental_not_confirmed');
  end if;

  if v_rental.end_at is distinct from v_request.base_end_at
     or v_rental.rental_days is distinct from v_request.base_rental_days
     or v_rental.total_price is distinct from v_request.base_total_price then
    return jsonb_build_object('result', 'rental_changed');
  end if;

  if now() >= v_rental.end_at or v_request.requested_end_at <= v_rental.end_at then
    return jsonb_build_object('result', 'rental_expired');
  end if;

  if not public.check_rental_day_availability(
    v_rental.product_id,
    v_rental.end_at,
    v_request.requested_end_at,
    v_rental.id
  ) then
    return jsonb_build_object('result', 'availability_conflict');
  end if;

  select * into v_product
  from public.products
  where id = v_rental.product_id;

  if not found then
    return jsonb_build_object('result', 'product_not_found');
  end if;

  v_days := greatest(1, ceil(extract(epoch from (v_request.requested_end_at - v_rental.start_at)) / 86400.0)::integer);
  v_previous_total := v_rental.total_price;
  v_total := v_previous_total;

  if coalesce(v_rental.coupon_discount_percent, 0) > 0 then
    -- A used promo code replaces the long-rental tier discount for added days.
    v_total := v_total
      + (v_rental.daily_price
      * greatest(0, v_days - v_rental.rental_days)
      * (1 - v_rental.coupon_discount_percent / 100.0));
  else
    -- Without a promo code, apply the product's standard tiered daily discounts.
    for v_day in (v_rental.rental_days + 1)..v_days loop
      v_discount := case
        when v_day = 1 then 0
        when v_day = 2 then coalesce(v_product.day2_discount_percent, 10)
        when v_day = 3 then coalesce(v_product.day3_discount_percent, 20)
        else coalesce(v_product.day4plus_discount_percent, 30)
      end;
      v_total := v_total + (v_rental.daily_price * (1 - v_discount / 100.0));
    end loop;
  end if;
  v_total := round(v_total, 2);

  update public.rental_inquiries
  set end_at = v_request.requested_end_at,
      rental_days = v_days,
      total_price = v_total
  where id = v_rental.id and status = 'confirmed';

  if not found then
    return jsonb_build_object('result', 'rental_changed');
  end if;

  update public.rental_extension_requests
  set status = 'approved',
      admin_note = v_note,
      reviewed_at = now(),
      applied_at = now(),
      additional_days = greatest(0, v_days - v_rental.rental_days),
      proposed_total_price = v_total,
      additional_price = greatest(0, v_total - v_previous_total)
  where id = p_request_id and status = 'pending';

  update public.rental_extension_links
  set expires_at = v_request.requested_end_at + interval '48 hours'
  where rental_id = v_rental.id;

  return jsonb_build_object(
    'result', 'approved',
    'rental_id', v_rental.id,
    'previous_total_price', v_previous_total,
    'new_total_price', v_total,
    'additional_price', greatest(0, v_total - v_previous_total),
    'end_at', v_request.requested_end_at,
    'rental_days', v_days
  );
end;
$$;

