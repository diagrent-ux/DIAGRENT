-- DIAGRENT: preparation for 12-month data retention.
-- This migration only adds closure timestamps and indexes. It does NOT delete data.
-- Existing terminal records are intentionally left with closed_at = NULL until reviewed.

alter table public.rental_inquiries
  add column if not exists closed_at timestamptz;

alter table public.service_inquiries
  add column if not exists closed_at timestamptz;

create index if not exists rental_inquiries_retention_idx
  on public.rental_inquiries (closed_at)
  where closed_at is not null;

create index if not exists service_inquiries_retention_idx
  on public.service_inquiries (closed_at)
  where closed_at is not null;

create or replace function public.set_rental_inquiry_closed_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status in ('rejected', 'completed') then
    if tg_op = 'INSERT' or old.status is distinct from new.status or new.closed_at is null then
      new.closed_at := coalesce(new.closed_at, now());
    end if;
  else
    new.closed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists rental_inquiries_set_closed_at on public.rental_inquiries;
create trigger rental_inquiries_set_closed_at
before insert or update of status, closed_at on public.rental_inquiries
for each row execute function public.set_rental_inquiry_closed_at();

create or replace function public.set_service_inquiry_closed_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status in ('completed', 'rejected') then
    if tg_op = 'INSERT' or old.status is distinct from new.status or new.closed_at is null then
      new.closed_at := coalesce(new.closed_at, now());
    end if;
  else
    new.closed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists service_inquiries_set_closed_at on public.service_inquiries;
create trigger service_inquiries_set_closed_at
before insert or update of status, closed_at on public.service_inquiries
for each row execute function public.set_service_inquiry_closed_at();

comment on column public.rental_inquiries.closed_at is
  'Timestamp when the inquiry entered a terminal status (rejected/completed); used for retention review.';
comment on column public.service_inquiries.closed_at is
  'Timestamp when the service inquiry entered a terminal status (completed/rejected); used for retention review.';
