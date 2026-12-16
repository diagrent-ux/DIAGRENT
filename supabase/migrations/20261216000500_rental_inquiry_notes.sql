-- Persist optional customer notes submitted with rental inquiries.
alter table public.rental_inquiries
  add column if not exists notes text;
