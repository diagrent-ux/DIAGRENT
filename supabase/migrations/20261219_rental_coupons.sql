-- DIAGRENT: kody rabatowe do wynajmu.
create table if not exists public.rental_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_percent integer not null check (discount_percent between 1 and 90),
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.rental_inquiries
  add column if not exists coupon_code text,
  add column if not exists coupon_discount_percent integer,
  add column if not exists coupon_discount_amount numeric(10,2);

alter table public.rental_coupons enable row level security;

-- Uprawnienia SQL dla zalogowanego panelu administratora; RLS nadal ogranicza dostęp do adminów.
grant select, insert, update, delete on table public.rental_coupons to authenticated;

drop policy if exists "Admins manage rental coupons" on public.rental_coupons;
create policy "Admins manage rental coupons"
on public.rental_coupons
for all to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

create or replace function public.validate_rental_coupon(p_code text)
returns table (valid boolean, discount_percent integer, message text)
language sql
stable
security definer
set search_path = public
as $$
  select
    (c.id is not null and c.active and (c.expires_at is null or c.expires_at > now())) as valid,
    case when c.id is not null and c.active and (c.expires_at is null or c.expires_at > now()) then c.discount_percent else null end,
    case
      when c.id is null then 'Nie znaleziono takiego kodu rabatowego.'
      when not c.active then 'Ten kod rabatowy jest nieaktywny.'
      when c.expires_at is not null and c.expires_at <= now() then 'Ważność tego kodu rabatowego upłynęła.'
      else 'Kod rabatowy jest aktywny.'
    end
  from (select upper(trim(coalesce(p_code,''))) as normalized_code) input
  left join public.rental_coupons c on c.code = input.normalized_code
  limit 1;
$$;

revoke all on function public.validate_rental_coupon(text) from public;
grant execute on function public.validate_rental_coupon(text) to anon, authenticated;
