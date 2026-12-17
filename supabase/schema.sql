-- DIAGRENT / Supabase schema
-- Run this file in Supabase SQL Editor after creating a project.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin'))
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,
  description text not null default '',
  specifications jsonb not null default '{}'::jsonb,
  daily_price numeric(10,2) not null check (daily_price >= 0),
  deposit numeric(10,2) not null default 0 check (deposit >= 0),
  day2_discount_percent numeric(5,2) not null default 10 check (day2_discount_percent between 0 and 100),
  day3_discount_percent numeric(5,2) not null default 20 check (day3_discount_percent between 0 and 100),
  day4plus_discount_percent numeric(5,2) not null default 30 check (day4plus_discount_percent between 0 and 100),
  image_path text,
  active boolean not null default true,
  availability_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rental_inquiries (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  first_name text not null,
  last_name text not null,
  phone text not null,
  email text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  rental_days integer not null check (rental_days > 0),
  daily_price numeric(10,2) not null,
  total_price numeric(10,2) not null,
  deposit numeric(10,2) not null,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected','completed')),
  admin_note text,
  created_at timestamptz not null default now(),
  constraint rental_dates_valid check (end_at > start_at)
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  price_label text not null default 'Wycena indywidualna',
  service_area text not null default 'Grodzisk Wielkopolski i okolice',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.service_inquiries (
  id uuid primary key default gen_random_uuid(),
  service_id uuid references public.services(id),
  first_name text not null,
  last_name text not null,
  phone text not null,
  email text not null,
  property_address text not null,
  building_type text not null,
  preferred_date text,
  description text not null,
  attachment_paths text[] not null default '{}',
  status text not null default 'new' check (status in ('new','in_progress','completed','rejected')),
  admin_note text,
  created_at timestamptz not null default now()
);

create table if not exists public.availability_blocks (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  created_at timestamptz not null default now(),
  constraint block_dates_valid check (ends_at > starts_at)
);

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.rental_inquiries enable row level security;
alter table public.services enable row level security;
alter table public.service_inquiries enable row level security;
alter table public.availability_blocks enable row level security;

-- Public users may only read active catalogue/services.
create policy "Public can read active products" on public.products for select using (active = true);
create policy "Public can read active services" on public.services for select using (active = true);

-- Admin access is determined by the profiles table. Do not let users self-assign admin.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin') $$;

create policy "Admins manage profiles" on public.profiles for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage products" on public.products for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins read rental inquiries" on public.rental_inquiries for select using (public.is_admin());
create policy "Admins update rental inquiries" on public.rental_inquiries for update using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage services" on public.services for all using (public.is_admin()) with check (public.is_admin());
create policy "Admins read service inquiries" on public.service_inquiries for select using (public.is_admin());
create policy "Admins update service inquiries" on public.service_inquiries for update using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage availability blocks" on public.availability_blocks for all using (public.is_admin()) with check (public.is_admin());

-- NOTE: public INSERT policies are intentionally not created here.
-- Form submissions must go through a server-side Edge Function with CAPTCHA validation,
-- rate limiting and strict input validation. Never expose the Supabase service-role key.

-- Initial service requested for the public DIAGRENT offer.
insert into public.services (name, description, price_label, service_area, active)
select
  'Pomiary termowizyjne',
  'Profesjonalna diagnostyka termowizyjna budynków i pomieszczeń. Pomiary pozwalają wykryć mostki termiczne, miejsca utraty ciepła oraz potencjalne problemy z izolacją budynku.',
  'Wycena indywidualna',
  'Grodzisk Wielkopolski i okolice',
  true
where not exists (select 1 from public.services where name = 'Pomiary termowizyjne');
