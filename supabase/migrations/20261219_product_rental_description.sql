-- DIAGRENT: osobny opis zastosowania produktu, niezależny od opisu technicznego.
alter table public.products
  add column if not exists rental_description text;

comment on column public.products.rental_description
  is 'Opis zastosowania produktu skierowany do klienta, wyświetlany niezależnie od opisu technicznego.';
