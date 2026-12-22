-- Allow cancelled to be a terminal rental inquiry status.
-- Keep all existing valid status values and add only the new terminal state.
begin;

alter table public.rental_inquiries
  drop constraint if exists rental_inquiries_status_check;

alter table public.rental_inquiries
  add constraint rental_inquiries_status_check
  check (status in ('pending', 'confirmed', 'rejected', 'completed', 'cancelled'));

commit;
