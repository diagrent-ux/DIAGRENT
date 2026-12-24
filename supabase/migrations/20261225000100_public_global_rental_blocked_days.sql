create or replace function public.get_public_rental_global_blocked_days(
  p_from date,
  p_until date
)
returns table(blocked_day date)
language sql
stable
security definer
set search_path = ''
as $function$
  with unavailable_ranges as (
    select
      (ab.starts_at at time zone 'Europe/Warsaw')::date as first_day,
      ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date as last_day
    from public.availability_blocks ab
    where ab.product_id is null
      and p_from is not null
      and p_until is not null
      and p_until >= p_from
      and p_until <= p_from + 730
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
$function$;

revoke all on function public.get_public_rental_global_blocked_days(date, date)
  from public, anon, authenticated;
grant execute on function public.get_public_rental_global_blocked_days(date, date)
  to anon, authenticated, service_role;

comment on function public.get_public_rental_global_blocked_days(date, date) is
  'Returns only calendar dates blocked globally by DIAGRENT vacation/closure blocks; no block reason or private details are exposed.';
