-- Keep every regenerated rental contract/protocol as a separate archive version.
ALTER TABLE public.rental_documents
  ADD COLUMN IF NOT EXISTS version integer;

WITH ranked AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY inquiry_id, document_type
      ORDER BY created_at ASC, id ASC
    )::integer AS assigned_version
  FROM public.rental_documents
)
UPDATE public.rental_documents AS documents
SET version = ranked.assigned_version
FROM ranked
WHERE documents.id = ranked.id
  AND documents.version IS NULL;

ALTER TABLE public.rental_documents
  ALTER COLUMN version SET DEFAULT 1;

ALTER TABLE public.rental_documents
  ALTER COLUMN version SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rental_documents_version_positive'
      AND conrelid = 'public.rental_documents'::regclass
  ) THEN
    ALTER TABLE public.rental_documents
      ADD CONSTRAINT rental_documents_version_positive CHECK (version > 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS rental_documents_version_unique_idx
  ON public.rental_documents (inquiry_id, document_type, version);
