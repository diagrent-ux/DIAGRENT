-- Publiczny, ograniczony odczyt danych usługodawcy używanych w dokumentach informacyjnych.
-- Ujawnia wyłącznie pola z lessor_settings: imię i nazwisko, adres, e-mail, telefon.
create or replace function public.public_lessor_details()
returns table (
  full_name text,
  postal_address text,
  email text,
  phone text
)
language sql
stable
security definer
set search_path = public
as $$
  select ls.full_name, ls.postal_address, ls.email, ls.phone
  from public.lessor_settings as ls
  where ls.id = 1
  limit 1;
$$;

revoke all on function public.public_lessor_details() from public;
grant execute on function public.public_lessor_details() to anon, authenticated;
