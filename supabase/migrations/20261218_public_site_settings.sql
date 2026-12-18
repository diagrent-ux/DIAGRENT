-- DIAGRENT: udostępnienie publicznej, bezpiecznej konfiguracji strony.
-- Uruchom jednorazowo w Supabase SQL Editor po migracji rental_preferences.
drop function if exists public.public_lessor_details();

create function public.public_lessor_details()
returns table (
  full_name text,
  postal_address text,
  email text,
  phone text,
  pickup_place text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    ls.full_name,
    ls.postal_address,
    ls.email,
    ls.phone,
    ls.default_pickup_place
  from public.lessor_settings as ls
  where ls.id = 1
  limit 1;
$$;

revoke all on function public.public_lessor_details() from public;
grant execute on function public.public_lessor_details() to anon, authenticated;
