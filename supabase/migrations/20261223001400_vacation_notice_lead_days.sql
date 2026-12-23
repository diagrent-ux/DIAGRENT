alter table public.lessor_settings
  add column if not exists vacation_notice_days integer not null default 7;

alter table public.lessor_settings
  drop constraint if exists lessor_settings_vacation_notice_days_check;

alter table public.lessor_settings
  add constraint lessor_settings_vacation_notice_days_check
  check (vacation_notice_days between 0 and 90);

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
  with preferences as (
    select greatest(0, least(90, coalesce(
      (select ls.vacation_notice_days from public.lessor_settings ls where ls.id=1),
      7
    ))) as notice_days
  ),
  today as (
    select (now() at time zone 'Europe/Warsaw')::date as local_day
  )
  select
    (ab.starts_at at time zone 'Europe/Warsaw')::date as starts_on,
    (ab.ends_at at time zone 'Europe/Warsaw')::date as ends_on
  from public.availability_blocks ab
  cross join preferences p
  cross join today t
  where ab.product_id is null
    and coalesce(ab.reason, '') ilike '%urlop%'
    and (ab.ends_at at time zone 'Europe/Warsaw')::date >= t.local_day
    and (ab.starts_at at time zone 'Europe/Warsaw')::date <= t.local_day + p.notice_days
  order by starts_on, ends_on;
$$;

revoke all on function public.get_public_diagrent_vacations()
  from public, anon, authenticated;
grant execute on function public.get_public_diagrent_vacations()
  to anon, authenticated;

comment on column public.lessor_settings.vacation_notice_days is
  'Number of days before a DIAGRENT vacation when the public website notice becomes visible; notice remains visible through the vacation end date.';
