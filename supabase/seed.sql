-- Uruchom ten skrypt jeden raz w Supabase SQL Editor po utworzeniu tabel.
-- Dodaje pierwszy produkt do katalogu. ON CONFLICT zapobiega duplikatom.
insert into public.products (name, category, description, specifications, daily_price, deposit, active)
select 'HIKMICRO B20S', 'Kamera termowizyjna', 'Kamera termowizyjna do diagnostyki budynków i instalacji. Detektor 256 × 192 px oraz technologia SuperIR.', '{"rozdzielczosc_detektora":"256 × 192 px","technologia":"SuperIR","producent":"HIKMICRO"}'::jsonb, 180, 500, true
where not exists (select 1 from public.products where name = 'HIKMICRO B20S');
