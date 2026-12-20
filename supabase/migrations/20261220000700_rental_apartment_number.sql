-- Optional apartment/unit number supplied with the customer's rental address.
alter table public.rental_inquiries
  add column if not exists apartment_number text;

comment on column public.rental_inquiries.apartment_number is 'Optional apartment/unit number captured in the public rental inquiry form.';
