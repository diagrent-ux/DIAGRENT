-- Prevent the same browser submission from creating multiple rental inquiries.
-- Existing inquiries remain unchanged because the new column is nullable.
ALTER TABLE public.rental_inquiries
ADD COLUMN IF NOT EXISTS submission_key uuid;

CREATE UNIQUE INDEX IF NOT EXISTS rental_inquiries_submission_key_uidx
ON public.rental_inquiries (submission_key)
WHERE submission_key IS NOT NULL;

COMMENT ON COLUMN public.rental_inquiries.submission_key IS
'Client-generated idempotency key for one rental inquiry form submission.';
