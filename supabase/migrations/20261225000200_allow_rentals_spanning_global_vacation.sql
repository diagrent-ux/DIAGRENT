-- Global DIAGRENT vacation blocks pickup/return dates only.
-- A rental may span a global closure. Product-specific blocks still block any overlap.

create or replace function public.check_rental_day_availability(
  p_product_id uuid, p_from timestamptz, p_until timestamptz,
  p_exclude_inquiry_id uuid default null
) returns boolean
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_from_day date; v_until_day date;
begin
  if p_product_id is null or p_from is null or p_until is null or p_until <= p_from then return false; end if;
  v_from_day := (p_from at time zone 'Europe/Warsaw')::date;
  v_until_day := (p_until at time zone 'Europe/Warsaw')::date;
  if exists (
    select 1 from public.rental_inquiries ri
    where ri.product_id=p_product_id and ri.status in ('pending','confirmed')
      and (p_exclude_inquiry_id is null or ri.id<>p_exclude_inquiry_id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date<=v_until_day
      and (ri.end_at at time zone 'Europe/Warsaw')::date>=v_from_day
  ) then return false; end if;
  if exists (
    select 1 from public.availability_blocks ab
    where ab.product_id=p_product_id
      and (ab.starts_at at time zone 'Europe/Warsaw')::date<=v_until_day
      and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date>=v_from_day
  ) then return false; end if;
  if exists (
    select 1 from public.availability_blocks ab
    where ab.product_id is null and (
      v_from_day between (ab.starts_at at time zone 'Europe/Warsaw')::date and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date
      or v_until_day between (ab.starts_at at time zone 'Europe/Warsaw')::date and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date
    )
  ) then return false; end if;
  return true;
end;
$$;

create or replace function public.guard_rental_calendar_days()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_start_day date; v_end_day date; v_exclude_id uuid;
begin
  if new.status not in ('pending','confirmed') or new.product_id is null then return new; end if;
  if tg_op='UPDATE' then v_exclude_id:=old.id; else v_exclude_id:=null; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.product_id::text,0));
  v_start_day := (new.start_at at time zone 'Europe/Warsaw')::date;
  v_end_day := (new.end_at at time zone 'Europe/Warsaw')::date;
  if exists (
    select 1 from public.rental_inquiries ri where ri.product_id=new.product_id
      and ri.status in ('pending','confirmed') and (v_exclude_id is null or ri.id<>v_exclude_id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date<=v_end_day
      and (ri.end_at at time zone 'Europe/Warsaw')::date>=v_start_day
  ) then raise exception using errcode='23P01',message='RENTAL_CALENDAR_DAY_CONFLICT',detail='One or more calendar days in this rental are already reserved.'; end if;
  if exists (
    select 1 from public.availability_blocks ab where ab.product_id=new.product_id
      and (ab.starts_at at time zone 'Europe/Warsaw')::date<=v_end_day
      and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date>=v_start_day
  ) then raise exception using errcode='23P01',message='RENTAL_CALENDAR_BLOCK_CONFLICT',detail='One or more calendar days are blocked for this product.'; end if;
  if exists (
    select 1 from public.availability_blocks ab where ab.product_id is null and (
      v_start_day between (ab.starts_at at time zone 'Europe/Warsaw')::date and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date
      or v_end_day between (ab.starts_at at time zone 'Europe/Warsaw')::date and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date
    )
  ) then raise exception using errcode='23P01',message='RENTAL_CALENDAR_BLOCK_CONFLICT',detail='Pickup and return cannot take place during a global DIAGRENT closure.'; end if;
  return new;
end;
$$;

create or replace function public.guard_availability_block_calendar_days()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_start_day date; v_end_day date; v_product_id uuid;
begin
  v_start_day := (new.starts_at at time zone 'Europe/Warsaw')::date;
  v_end_day := ((new.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date;
  if new.product_id is null then
    for v_product_id in select p.id from public.products p order by p.id loop
      perform pg_advisory_xact_lock(hashtextextended(v_product_id::text,0));
    end loop;
    if exists (
      select 1 from public.rental_inquiries ri where ri.status in ('pending','confirmed')
        and (tg_op<>'UPDATE' or ri.id is distinct from old.id)
        and ((ri.start_at at time zone 'Europe/Warsaw')::date between v_start_day and v_end_day
          or (ri.end_at at time zone 'Europe/Warsaw')::date between v_start_day and v_end_day)
    ) then raise exception using errcode='23P01',message='RENTAL_CALENDAR_BLOCK_CONFLICT',detail='The global closure overlaps a rental pickup or return day.'; end if;
  else
    perform pg_advisory_xact_lock(hashtextextended(new.product_id::text,0));
    if exists (
      select 1 from public.rental_inquiries ri where ri.product_id=new.product_id and ri.status in ('pending','confirmed')
        and (tg_op<>'UPDATE' or ri.id is distinct from old.id)
        and (ri.start_at at time zone 'Europe/Warsaw')::date<=v_end_day
        and (ri.end_at at time zone 'Europe/Warsaw')::date>=v_start_day
    ) then raise exception using errcode='23P01',message='RENTAL_CALENDAR_BLOCK_CONFLICT',detail='The product-specific block overlaps an active rental.'; end if;
  end if;
  return new;
end;
$$;
