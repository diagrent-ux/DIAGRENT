-- DIAGRENT: wybór produktów prezentowanych w sekcji „Polecane” na stronie głównej.
alter table public.products
  add column if not exists featured_on_home boolean not null default false,
  add column if not exists featured_order integer not null default 0;

-- Zachowaj dotychczasowe zachowanie: dotychczasowe aktywne produkty pozostają polecane.
update public.products
set featured_on_home = true
where active = true and featured_on_home = false;

comment on column public.products.featured_on_home is 'Czy aktywny produkt ma być pokazywany w sekcji Polecane na stronie głównej.';
comment on column public.products.featured_order is 'Kolejność produktu w sekcji Polecane; niższa liczba wyświetla się wcześniej.';
