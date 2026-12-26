ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS rental_short_description text NOT NULL DEFAULT '';
