-- DIAGRENT: dane klienta zapamiętywane do kolejnych umów.
-- Klucz to znormalizowany adres e-mail, a gdy go brak — numer telefonu.
create table if not exists public.rental_customer_details (
  customer_key text primary key,
  full_name text not null default '',
  postal_address text not null default '',
  tax_id text not null default '',
  phone text not null default '',
  email text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.rental_customer_details enable row level security;

drop policy if exists "Admins manage rental customer details" on public.rental_customer_details;
create policy "Admins manage rental customer details"
  on public.rental_customer_details
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.rental_customer_details to authenticated;
