create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_categories_name_unique unique (name),
  constraint product_categories_name_not_blank check (char_length(btrim(name)) between 1 and 80)
);

create unique index if not exists product_categories_name_ci_unique
  on public.product_categories (lower(btrim(name)));

insert into public.product_categories (name, sort_order)
values
  ('Sprzęt pomiarowy i diagnostyczny', 10),
  ('Elektronarzędzia', 20),
  ('Sprzęt budowlany', 30),
  ('Sprzęt czyszczący', 40),
  ('Sprzęt ogrodowy', 50),
  ('Agregaty i urządzenia techniczne', 60)
on conflict (name) do nothing;

insert into public.product_categories (name, sort_order)
select distinct p.category, 1000
from public.products p
where p.category is not null and char_length(btrim(p.category)) between 1 and 80
on conflict (name) do nothing;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_category_product_categories_name_fkey'
  ) then
    alter table public.products
      add constraint products_category_product_categories_name_fkey
      foreign key (category)
      references public.product_categories (name)
      on update cascade
      on delete restrict;
  end if;
end $$;

alter table public.product_categories enable row level security;
grant select on public.product_categories to anon, authenticated;
grant insert, update, delete on public.product_categories to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='product_categories' and policyname='Public can read product categories') then
    create policy "Public can read product categories" on public.product_categories for select to anon, authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='product_categories' and policyname='Admins can insert product categories') then
    create policy "Admins can insert product categories" on public.product_categories for insert to authenticated with check (public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='product_categories' and policyname='Admins can update product categories') then
    create policy "Admins can update product categories" on public.product_categories for update to authenticated using (public.is_admin()) with check (public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='product_categories' and policyname='Admins can delete product categories') then
    create policy "Admins can delete product categories" on public.product_categories for delete to authenticated using (public.is_admin());
  end if;
end $$;

create or replace function public.set_product_categories_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_product_categories_updated_at on public.product_categories;
create trigger trg_product_categories_updated_at
before update on public.product_categories
for each row execute function public.set_product_categories_updated_at();
