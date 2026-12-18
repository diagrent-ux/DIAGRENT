-- DIAGRENT: centralne ustawienia operacyjne wynajmu.
-- Uruchom jednorazowo w Supabase SQL Editor przed wdrożeniem panelu.
alter table public.lessor_settings
  add column if not exists default_pickup_place text not null default 'Grodzisk Wielkopolski';

comment on column public.lessor_settings.default_pickup_place
  is 'Domyślna informacja o miejscu wydania i zwrotu używana w dokumentach; nie musi ujawniać dokładnego adresu przechowywania sprzętu.';
