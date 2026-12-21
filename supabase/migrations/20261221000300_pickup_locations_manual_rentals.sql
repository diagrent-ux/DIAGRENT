-- DIAGRENT: prywatne lokalizacje odbioru oraz źródło zamówienia.
-- Dane lokalizacji są widoczne wyłącznie dla administratorów.
begin;

alter table public.lessor_settings
  add column if not exists default_pickup_place text;

create table if not exists public.pickup_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null,
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pickup_locations_name_not_empty check (length(trim(name)) > 0),
  constraint pickup_locations_address_not_empty check (length(trim(address)) > 0)
);

create unique index if not exists pickup_locations_one_active_default_idx
  on public.pickup_locations (is_default)
  where is_default = true and active = true;

alter table public.pickup_locations enable row level security;
drop policy if exists "Admins manage pickup locations" on public.pickup_locations;
create policy "Admins manage pickup locations"
  on public.pickup_locations
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());
grant select, insert, update, delete on public.pickup_locations to authenticated;
grant select on public.pickup_locations to service_role;

-- Preserve the existing single-location setting as a legacy fallback.
insert into public.pickup_locations (name, address, is_default)
select 'Domyślna lokalizacja', trim(ls.default_pickup_place), true
from public.lessor_settings ls
where ls.id = 1
  and nullif(trim(ls.default_pickup_place), '') is not null
  and not exists (select 1 from public.pickup_locations);

alter table public.rental_inquiries
  add column if not exists pickup_location_id uuid references public.pickup_locations(id) on delete set null,
  add column if not exists pickup_place text,
  add column if not exists source text not null default 'website';

alter table public.rental_inquiries
  drop constraint if exists rental_inquiries_source_check;
alter table public.rental_inquiries
  add constraint rental_inquiries_source_check
  check (source in ('website', 'manual'));

-- Manual orders intentionally do not generate the automatic "new inquiry" email.
alter table public.rental_inquiries
  drop constraint if exists rental_inquiries_notification_status_check;
alter table public.rental_inquiries
  add constraint rental_inquiries_notification_status_check
  check (notification_status in ('pending', 'sent', 'failed', 'skipped'));

create index if not exists rental_inquiries_pickup_location_id_idx
  on public.rental_inquiries (pickup_location_id);

create or replace function public.set_default_pickup_location(p_location_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  if not exists (
    select 1 from public.pickup_locations
    where id = p_location_id and active = true
  ) then
    raise exception 'Pickup location was not found or is inactive';
  end if;

  update public.pickup_locations
    set is_default = false, updated_at = now()
    where is_default = true;

  update public.pickup_locations
    set is_default = true, updated_at = now()
    where id = p_location_id and active = true;
end;
$$;

revoke all on function public.set_default_pickup_location(uuid) from public, anon;
grant execute on function public.set_default_pickup_location(uuid) to authenticated;

comment on table public.pickup_locations is
  'Private pickup locations managed by DIAGRENT administrators. Addresses are not exposed through public catalogue APIs.';
comment on column public.rental_inquiries.pickup_place is
  'Snapshot of the pickup address selected for this rental; kept even if the location is later edited or archived.';
comment on column public.rental_inquiries.source is
  'Origin of the rental record: website or manual administrator entry.';

commit;
