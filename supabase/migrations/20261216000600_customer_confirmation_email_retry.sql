-- Track customer confirmation emails separately from admin inquiry notifications.
alter table public.rental_inquiries
  add column if not exists customer_confirmation_status text not null default 'pending'
    check (customer_confirmation_status in ('pending','sent','failed')),
  add column if not exists customer_confirmation_error text,
  add column if not exists customer_confirmation_attempts integer not null default 0,
  add column if not exists customer_confirmation_next_attempt_at timestamptz,
  add column if not exists customer_confirmation_last_attempt_at timestamptz;

create index if not exists rental_customer_confirmation_retry_idx
  on public.rental_inquiries (customer_confirmation_status, customer_confirmation_next_attempt_at)
  where customer_confirmation_status in ('pending','failed');
