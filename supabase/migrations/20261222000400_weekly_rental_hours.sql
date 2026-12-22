-- DIAGRENT: tygodniowy harmonogram godzin odbioru i zwrotu.
create table if not exists public.rental_weekly_hours (
  day_of_week smallint primary key check (day_of_week between 1 and 7),
  is_open boolean not null default true,
  opens_at time without time zone not null default '10:00',
  closes_at time without time zone not null default '21:00',
  updated_at timestamptz not null default now(),
  constraint rental_weekly_hours_valid_range check (not is_open or opens_at < closes_at)
);

insert into public.rental_weekly_hours (day_of_week,is_open,opens_at,closes_at)
values
 (1,true,'10:00','21:00'),
 (2,true,'10:00','21:00'),
 (3,true,'10:00','21:00'),
 (4,true,'10:00','21:00'),
 (5,true,'10:00','21:00'),
 (6,true,'10:00','21:00'),
 (7,true,'10:00','21:00')
on conflict (day_of_week) do nothing;

alter table public.rental_weekly_hours enable row level security;
drop policy if exists "Public can read rental weekly hours" on public.rental_weekly_hours;
create policy "Public can read rental weekly hours"
 on public.rental_weekly_hours for select to anon, authenticated using (true);
drop policy if exists "Admins manage rental weekly hours" on public.rental_weekly_hours;
create policy "Admins manage rental weekly hours"
 on public.rental_weekly_hours for all to authenticated
 using (public.is_admin()) with check (public.is_admin());
grant select on public.rental_weekly_hours to anon, authenticated;
grant insert,update,delete on public.rental_weekly_hours to authenticated;
