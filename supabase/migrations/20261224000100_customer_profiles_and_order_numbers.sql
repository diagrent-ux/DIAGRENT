-- DIAGRENT: trwały numer zamówienia nadawany każdemu wynajmowi.
-- Numer nie zastępuje numeru umowy ani protokołu; jest identyfikatorem całego zamówienia.

alter table public.rental_inquiries
  add column if not exists order_number text;

with numbered as (
  select
    id,
    extract(year from (created_at at time zone 'Europe/Warsaw'))::integer as order_year,
    row_number() over (
      partition by extract(year from (created_at at time zone 'Europe/Warsaw'))
      order by created_at asc, id asc
    ) as order_seq
  from public.rental_inquiries
  where order_number is null
)
update public.rental_inquiries as rental
set order_number =
  'DIAGRENT/ZAM/' || numbered.order_year::text || '/' ||
  lpad(numbered.order_seq::text, 4, '0')
from numbered
where rental.id = numbered.id;

create table if not exists public.rental_order_number_counters (
  order_year integer primary key,
  last_value integer not null check (last_value >= 0),
  updated_at timestamptz not null default now()
);

alter table public.rental_order_number_counters enable row level security;
revoke all on public.rental_order_number_counters from public, anon, authenticated;

insert into public.rental_order_number_counters (order_year, last_value)
select
  extract(year from (created_at at time zone 'Europe/Warsaw'))::integer,
  max(split_part(order_number, '/', 4)::integer)
from public.rental_inquiries
where order_number is not null
group by extract(year from (created_at at time zone 'Europe/Warsaw'))
on conflict (order_year) do update
set last_value = greatest(
  public.rental_order_number_counters.last_value,
  excluded.last_value
),
updated_at = now();

create unique index if not exists rental_inquiries_order_number_uidx
  on public.rental_inquiries(order_number);

alter table public.rental_inquiries
  alter column order_number set not null;

create or replace function public.assign_rental_order_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_year integer;
  v_number integer;
begin
  if new.order_number is not null and btrim(new.order_number) <> '' then
    return new;
  end if;

  v_year := extract(year from (coalesce(new.created_at, now()) at time zone 'Europe/Warsaw'))::integer;

  insert into public.rental_order_number_counters as counter (
    order_year,
    last_value,
    updated_at
  )
  values (v_year, 1, now())
  on conflict (order_year) do update
    set last_value = counter.last_value + 1,
        updated_at = now()
  returning last_value into v_number;

  new.order_number :=
    'DIAGRENT/ZAM/' || v_year::text || '/' || lpad(v_number::text, 4, '0');

  return new;
end;
$$;

revoke all on function public.assign_rental_order_number() from public, anon, authenticated;
-- The trigger runs for public rental submissions as well as authenticated manual orders.
grant execute on function public.assign_rental_order_number() to anon, authenticated;

drop trigger if exists trg_assign_rental_order_number on public.rental_inquiries;
create trigger trg_assign_rental_order_number
before insert on public.rental_inquiries
for each row
execute function public.assign_rental_order_number();
