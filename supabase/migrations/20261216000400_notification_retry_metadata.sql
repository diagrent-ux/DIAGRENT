-- Retry metadata for failed admin notification emails.
alter table public.rental_inquiries
  add column if not exists notification_attempts integer not null default 0,
  add column if not exists notification_next_attempt_at timestamptz,
  add column if not exists notification_last_attempt_at timestamptz;

alter table public.service_inquiries
  add column if not exists notification_attempts integer not null default 0,
  add column if not exists notification_next_attempt_at timestamptz,
  add column if not exists notification_last_attempt_at timestamptz;

create index if not exists rental_inquiries_notification_retry_idx
  on public.rental_inquiries (notification_status, notification_next_attempt_at)
  where notification_status in ('pending','failed');

create index if not exists service_inquiries_notification_retry_idx
  on public.service_inquiries (notification_status, notification_next_attempt_at)
  where notification_status in ('pending','failed');
