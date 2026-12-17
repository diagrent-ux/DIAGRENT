-- DIAGRENT: trwała, automatyczna numeracja protokołów wydania i zwrotu.
-- Numer jest przypisany do konkretnego wynajmu i pozostaje taki sam przy ponownym wydruku.

create sequence if not exists public.rental_protocol_number_seq;

create table if not exists public.rental_protocols (
  inquiry_id uuid primary key references public.rental_inquiries(id) on delete restrict,
  protocol_number text not null unique,
  created_at timestamptz not null default now()
);

alter table public.rental_protocols enable row level security;

drop policy if exists "Admins manage rental protocols" on public.rental_protocols;
create policy "Admins manage rental protocols"
  on public.rental_protocols
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select on public.rental_protocols to authenticated;

create or replace function public.get_or_create_rental_protocol_number(p_inquiry_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_number text;
  v_year text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY');
begin
  if not public.is_admin() then
    raise exception 'Brak uprawnień administratora.';
  end if;

  if not exists (
    select 1 from public.rental_inquiries
    where id = p_inquiry_id and status in ('confirmed','completed')
  ) then
    raise exception 'Protokół można wygenerować tylko dla potwierdzonego lub zakończonego wynajmu.';
  end if;

  insert into public.rental_protocols (inquiry_id, protocol_number)
  values (
    p_inquiry_id,
    'DIAGRENT/P/' || v_year || '/' ||
      lpad(nextval('public.rental_protocol_number_seq')::text, 4, '0')
  )
  on conflict (inquiry_id) do nothing;

  select protocol_number into v_number
  from public.rental_protocols
  where inquiry_id = p_inquiry_id;

  return v_number;
end;
$$;

revoke all on function public.get_or_create_rental_protocol_number(uuid) from public;
grant execute on function public.get_or_create_rental_protocol_number(uuid) to authenticated;
