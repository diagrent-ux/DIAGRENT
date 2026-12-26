alter table public.products
  add column if not exists rental_addons jsonb not null default '[]'::jsonb;

alter table public.rental_inquiries
  add column if not exists selected_addons jsonb not null default '[]'::jsonb;

alter table public.products
  add constraint products_rental_addons_array_check
  check (jsonb_typeof(rental_addons) = 'array' and jsonb_array_length(rental_addons) <= 20);

alter table public.rental_inquiries
  add constraint rental_inquiries_selected_addons_array_check
  check (jsonb_typeof(selected_addons) = 'array' and jsonb_array_length(selected_addons) <= 20);

comment on column public.products.rental_addons is
  'Konfigurowalne, jednorazowe dodatki do wynajmu. Każdy element zawiera id, name, description i unit_price.';

comment on column public.rental_inquiries.selected_addons is
  'Niezmienny snapshot dodatków wybranych przez klienta wraz z nazwą, ceną jednostkową, ilością i wartością z chwili złożenia zapytania.';