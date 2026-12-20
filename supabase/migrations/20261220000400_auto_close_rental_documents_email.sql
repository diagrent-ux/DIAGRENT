-- Store automatic customer document-email delivery status for completed rentals.
alter table public.rental_inquiries
  add column if not exists customer_documents_status text,
  add column if not exists customer_documents_error text,
  add column if not exists customer_documents_last_attempt_at timestamptz;

alter table public.rental_inquiries
  drop constraint if exists rental_inquiries_customer_documents_status_check;

alter table public.rental_inquiries
  add constraint rental_inquiries_customer_documents_status_check
  check (customer_documents_status is null or customer_documents_status in ('sent','failed','not_applicable'));
