-- DIAGRENT: utwardzenie uprawnien SQL/RLS po audycie z 2026-12-19.
-- Uruchomic JEDNORAZOWO w Supabase SQL Editor jako postgres.
-- Skrypt nie usuwa danych, tabel, polityk RLS ani zwyklych uprawnien CRUD.
-- Zachowuje publiczny INSERT analityki i jawne uprawnienia RPC potrzebne aplikacji.
-- Zmiany sa transakcyjne: w razie bledu cala migracja zostanie wycofana.

BEGIN;

-- 1. Schemat public: role aplikacyjne nie moga tworzyc obiektow.
REVOKE CREATE ON SCHEMA public FROM anon, authenticated;

-- 2. Istniejace tabele: usun tylko uprawnienia omijajace/rozszerzajace zwykly dostep RLS.
-- Nie odbieramy SELECT/INSERT/UPDATE/DELETE, bo sa ograniczane politykami RLS.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;

-- 3. Istniejace sekwencje: brak ogolnego dostepu dla klientow.
-- Jedyny potwierdzony przypadek wymagajacy dostepu publicznego to identity site_events.
REVOKE ALL PRIVILEGES
ON ALL SEQUENCES IN SCHEMA public
FROM anon, authenticated;

GRANT USAGE, SELECT
ON SEQUENCE public.site_events_id_seq
TO anon, authenticated;

-- 4. Domyslne uprawnienia dla przyszlych tabel, sekwencji i funkcji.
-- Obecne migracje tworza obiekty glownie jako postgres; czesc mogla byc tworzona
-- przez supabase_admin. Ograniczamy oba zestawy default privileges.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;

-- Funkcje tworzone w przyszlosci nie beda automatycznie wywolywalne przez role klientow.
-- Konkretne RPC musza otrzymac jawne GRANT EXECUTE w swoich migracjach.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- 5. Utwardzenie search_path funkcji SECURITY DEFINER.
-- Wszystkie odwolania do obiektow w ich kodzie sa kwalifikowane schematem.
ALTER FUNCTION public.get_or_create_rental_contract_number(uuid)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.get_or_create_rental_protocol_number(uuid)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.is_admin()
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.public_lessor_details()
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.validate_rental_coupon(text)
  SET search_path = pg_catalog, public;

-- 6. Jawny, minimalny EXECUTE dla pięciu sprawdzonych funkcji.
REVOKE ALL ON FUNCTION public.get_or_create_rental_contract_number(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_rental_contract_number(uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.get_or_create_rental_protocol_number(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_rental_protocol_number(uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin()
  TO authenticated;

REVOKE ALL ON FUNCTION public.public_lessor_details()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_lessor_details()
  TO anon, authenticated;

REVOKE ALL ON FUNCTION public.validate_rental_coupon(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_rental_coupon(text)
  TO anon, authenticated;

COMMIT;

-- 7. Kontrola po migracji (wyniki sprawdzic po wykonaniu):
-- A. Powinno zwrocic zero wierszy:
-- SELECT table_name, grantee, privilege_type
-- FROM information_schema.role_table_grants
-- WHERE table_schema = 'public'
--   AND grantee IN ('anon','authenticated')
--   AND privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
-- ORDER BY table_name, grantee, privilege_type;
--
-- B. Dla sekwencji site_events_id_seq powinny pozostac USAGE i SELECT
--    dla anon/authenticated; pozostale sekwencje bez tych grantow.
-- SELECT c.relname, grantee, privilege_type
-- FROM pg_class c
-- JOIN pg_namespace n ON n.oid=c.relnamespace
-- CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('S',c.relowner))) a
-- JOIN pg_roles r ON r.oid=a.grantee
-- CROSS JOIN LATERAL (SELECT r.rolname AS grantee) x
-- WHERE n.nspname='public' AND c.relkind='S'
--   AND x.grantee IN ('anon','authenticated')
-- ORDER BY c.relname, grantee, privilege_type;
--
-- C. Potwierdzic brak CREATE w public i search_path funkcji:
-- SELECT has_schema_privilege('anon','public','CREATE') AS anon_create,
--        has_schema_privilege('authenticated','public','CREATE') AS authenticated_create;
-- SELECT p.proname, p.proconfig
-- FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
-- WHERE n.nspname='public'
--   AND p.proname IN ('get_or_create_rental_contract_number',
--     'get_or_create_rental_protocol_number','is_admin',
--     'public_lessor_details','validate_rental_coupon')
-- ORDER BY p.proname;
