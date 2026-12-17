-- DIAGRENT: trwała, automatyczna numeracja umów przypisana do wynajmu.
create sequence if not exists public.rental_contract_number_seq;

create table if not exists public.rental_contracts (
  inquiry_id uuid primary key references public.rental_inquiries(id) on delete restrict,
  contract_number text not null unique,
  created_at timestamptz not null default now()
);

alter table public.rental_contracts enable row level security;

drop policy if exists "Admins manage rental contracts" on public.rental_contracts;
create policy "Admins manage rental contracts"
  on public.rental_contracts
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select on public.rental_contracts to authenticated;

create or replace function public.get_or_create_rental_contract_number(p_inquiry_id uuid)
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
    where id = p_inquiry_id and status in ('confirmed', 'completed')
  ) then
    raise exception 'Umowę można wygenerować tylko dla potwierdzonego lub zakończonego wynajmu.';
  end if;

  insert into public.rental_contracts (inquiry_id, contract_number)
  values (
    p_inquiry_id,
    'DIAGRENT/' || v_year || '/' ||
      lpad(nextval('public.rental_contract_number_seq')::text, 4, '0')
  )
  on conflict (inquiry_id) do nothing;

  select contract_number into v_number
  from public.rental_contracts
  where inquiry_id = p_inquiry_id;

  return v_number;
end;
$$;

revoke all on function public.get_or_create_rental_contract_number(uuid) from public;
grant execute on function public.get_or_create_rental_contract_number(uuid) to authenticated;
