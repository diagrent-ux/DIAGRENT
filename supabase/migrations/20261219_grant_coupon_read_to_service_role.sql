-- DIAGRENT: przyznanie Edge Function minimalnego dostępu do odczytu kuponów.
-- service_role omija RLS, ale nadal potrzebuje uprawnienia SQL SELECT.
-- Nie przyznaje dostępu rolom anon ani authenticated.

BEGIN;

GRANT SELECT ON TABLE public.rental_coupons TO service_role;

COMMIT;

-- Kontrola: service_role_can_read_coupons powinno zwrócić true.
SELECT has_table_privilege(
    'service_role',
    'public.rental_coupons',
    'SELECT'
) AS service_role_can_read_coupons;
