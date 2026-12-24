alter table public.lessor_settings
  add column if not exists minimum_booking_lead_hours numeric(5,2) not null default 2.00;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.lessor_settings'::regclass
      and conname = 'lessor_settings_minimum_booking_lead_hours_range'
  ) then
    alter table public.lessor_settings
      add constraint lessor_settings_minimum_booking_lead_hours_range
      check (minimum_booking_lead_hours >= 0 and minimum_booking_lead_hours <= 168);
  end if;
end
$$;

create or replace function public.get_public_rental_minimum_lead_hours()
returns numeric
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select coalesce(
    (
      select greatest(0, least(168, ls.minimum_booking_lead_hours))
      from public.lessor_settings ls
      where ls.id = 1
    ),
    2.00
  )::numeric;
$function$;

revoke all on function public.get_public_rental_minimum_lead_hours()
  from public, anon, authenticated;
grant execute on function public.get_public_rental_minimum_lead_hours()
  to anon, authenticated, service_role;

comment on column public.lessor_settings.minimum_booking_lead_hours is
  'Minimum number of hours between online booking submission and scheduled pickup. A value of 0 disables the lead-time restriction.';

comment on function public.get_public_rental_minimum_lead_hours() is
  'Returns only the public minimum lead time required for an online rental pickup, in hours.';
