-- Speed up public availability checks and final rental-inquiry overlap validation.
-- Partial indexes keep the indexes small and aligned with the active booking statuses.
create index if not exists idx_rental_inquiries_active_product_start_end
  on public.rental_inquiries (product_id, start_at, end_at)
  where status in ('pending', 'confirmed');

create index if not exists idx_availability_blocks_product_start_end
  on public.availability_blocks (product_id, starts_at, ends_at)
  where product_id is not null;

create index if not exists idx_availability_blocks_global_start_end
  on public.availability_blocks (starts_at, ends_at)
  where product_id is null;
