-- DIAGRENT: ograniczenie publicznego RPC do danych potrzebnych na stronie.
-- Usuwa z publicznego wyniku adres pocztowy. Nie zmienia danych zapisanych w lessor_settings.
-- Po wdrożeniu tej migracji frontend nie może już pobierać postal_address przez to RPC.

DROP FUNCTION IF EXISTS public.public_lessor_details();

CREATE FUNCTION public.public_lessor_details()
RETURNS TABLE (
    full_name text,
    email text,
    phone text,
    pickup_place text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT
        ls.full_name,
        ls.email,
        ls.phone,
        ls.default_pickup_place
    FROM public.lessor_settings AS ls
    WHERE ls.id = 1
    LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.public_lessor_details() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_lessor_details() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_lessor_details() TO anon, authenticated;
