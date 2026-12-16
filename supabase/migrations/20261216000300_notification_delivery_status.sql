-- Track notification delivery independently from customer inquiry creation.
alter table public.rental_inquiries
  add column if not exists notification_status text not null default 'pending'
    check (notification_status in ('pending','sent','failed')),
  add column if not exists notification_error text;

alter table public.service_inquiries
  add column if not exists notification_status text not null default 'pending'
    check (notification_status in ('pending','sent','failed')),
  add column if not exists notification_error text;
