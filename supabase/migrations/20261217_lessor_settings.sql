-- DIAGRENT: prywatne dane wynajmującego dla generatora dokumentów.
-- Uruchom jednorazowo w Supabase SQL Editor.
create table if not exists public.lessor_settings (
  id integer primary key default 1 check (id = 1),
  full_name text not null,
  postal_address text not null,
  email text not null,
  phone text not null,
  updated_at timestamptz not null default now()
);

alter table public.lessor_settings enable row level security;

drop policy if exists "Admins manage lessor settings" on public.lessor_settings;
create policy "Admins manage lessor settings"
  on public.lessor_settings
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.lessor_settings to authenticated;
