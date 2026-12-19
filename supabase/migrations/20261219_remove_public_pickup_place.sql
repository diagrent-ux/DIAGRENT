-- DIAGRENT: ograniczenie publicznego RPC do danych kontaktowych.
-- Miejsce przekazania sprzętu nie jest publikowane przez to RPC.
-- Dane w lessor_settings pozostają bez zmian i nadal są dostępne w panelu administratora.

BEGIN;

DROP FUNCTION IF EXISTS public.public_lessor_details();

CREATE FUNCTION public.public_lessor_details()
RETURNS TABLE (
    full_name text,
    email text,
    phone text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT
        ls.full_name,
        ls.email,
        ls.phone
    FROM public.lessor_settings AS ls
    WHERE ls.id = 1
    LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.public_lessor_details() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_lessor_details() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_lessor_details() TO anon, authenticated;

COMMIT;
