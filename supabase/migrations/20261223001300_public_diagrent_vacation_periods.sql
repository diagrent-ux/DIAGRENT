create or replace function public.get_public_diagrent_vacations()
returns table (
  starts_on date,
  ends_on date
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (ab.starts_at at time zone 'Europe/Warsaw')::date as starts_on,
    (ab.ends_at at time zone 'Europe/Warsaw')::date as ends_on
  from public.availability_blocks ab
  where ab.product_id is null
    and coalesce(ab.reason, '') ilike '%urlop%'
    and (ab.ends_at at time zone 'Europe/Warsaw')::date
      >= (now() at time zone 'Europe/Warsaw')::date
  order by starts_on, ends_on;
$$;

revoke all on function public.get_public_diagrent_vacations()
  from public, anon, authenticated;
grant execute on function public.get_public_diagrent_vacations()
  to anon, authenticated;

comment on function public.get_public_diagrent_vacations() is
  'Returns only current and upcoming DIAGRENT global vacation periods as Warsaw-local dates for the public website banner.';
