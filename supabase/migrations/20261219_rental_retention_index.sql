-- Supports the five-year lookup used by the retention-cleanup Edge Function.
create index if not exists rental_inquiries_completed_end_at_retention_idx
  on public.rental_inquiries (end_at)
  where status = 'completed' and end_at is not null;
