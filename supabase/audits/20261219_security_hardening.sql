-- DIAGRENT: utwardzenie uprawnien SQL/RLS po audycie z 2026-12-19.
-- Uruchomic JEDNORAZOWO w Supabase SQL Editor jako postgres.
-- Nie usuwa danych, tabel, polityk RLS ani zwyklych uprawnien CRUD.
-- Nie zmienia DEFAULT PRIVILEGES: Supabase odmowil dostepu do tej operacji.
-- Zmiany sa transakcyjne.

BEGIN;

-- 1. Role aplikacyjne nie moga tworzyc obiektow w public.
REVOKE CREATE ON SCHEMA public FROM anon, authenticated;

-- 2. Usun nadmiarowe uprawnienia omijajace lub rozszerzajace zwykly dostep RLS.
-- SELECT/INSERT/UPDATE/DELETE pozostaja bez zmian; nadal ogranicza je RLS.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;

-- 3. Odbierz bezposredni dostep do sekwencji, a nastepnie przywroc
-- wymagany dostep dla identity site_events.
REVOKE ALL PRIVILEGES
ON ALL SEQUENCES IN SCHEMA public
FROM anon, authenticated;

GRANT USAGE, SELECT
ON SEQUENCE public.site_events_id_seq
TO anon, authenticated;

-- 4. Utwardz search_path pięciu sprawdzonych funkcji SECURITY DEFINER.
-- Funkcje odwolują sie do obiektow aplikacyjnych przez jawne public.*,
-- a auth.uid() jest jawnie kwalifikowane schematem auth.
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

-- 5. Jawne, minimalne uprawnienia EXECUTE dla sprawdzonych RPC.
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

-- KONTROLA A: powinno zwrocic zero wierszy.
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon','authenticated')
  AND privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
ORDER BY table_name, grantee, privilege_type;

-- KONTROLA B: dla site_events_id_seq powinny byc USAGE i SELECT
-- dla anon/authenticated; dla pozostalych sekwencji brak grantow klientow.
SELECT
  c.relname AS sequence_name,
  CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
  a.privilege_type
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(
  COALESCE(c.relacl, acldefault('S', c.relowner))
) a
WHERE n.nspname = 'public'
  AND c.relkind = 'S'
  AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) IN ('anon','authenticated'))
ORDER BY c.relname, grantee, a.privilege_type;

-- KONTROLA C: oba wyniki powinny byc false.
SELECT
  has_schema_privilege('anon','public','CREATE') AS anon_create,
  has_schema_privilege('authenticated','public','CREATE') AS authenticated_create;

-- KONTROLA D: wszystkie piec funkcji powinno miec search_path=pg_catalog, public.
SELECT p.proname, p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'get_or_create_rental_contract_number',
    'get_or_create_rental_protocol_number',
    'is_admin',
    'public_lessor_details',
    'validate_rental_coupon'
  )
ORDER BY p.proname;
