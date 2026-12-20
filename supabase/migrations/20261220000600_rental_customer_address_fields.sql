-- Customer address fields captured with rental inquiries and printed on rental documents.
alter table public.rental_inquiries
  add column if not exists street text,
  add column if not exists house_number text,
  add column if not exists city text;

comment on column public.rental_inquiries.street is 'Customer street/address captured in the rental inquiry form.';
comment on column public.rental_inquiries.house_number is 'Customer building/house number captured in the rental inquiry form.';
comment on column public.rental_inquiries.city is 'Customer town/city captured in the rental inquiry form.';
