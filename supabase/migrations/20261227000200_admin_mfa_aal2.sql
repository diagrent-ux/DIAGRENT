-- Require a verified second factor for every authenticated database operation.
-- Restrictive policies are combined with existing permissive policies using AND.
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS require_admin_mfa_aal2 ON %I.%I',
      rec.schemaname, rec.tablename
    );
    EXECUTE format(
      'CREATE POLICY require_admin_mfa_aal2 ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT auth.jwt() ->> ''aal'') = ''aal2'') WITH CHECK ((SELECT auth.jwt() ->> ''aal'') = ''aal2'')',
      rec.schemaname, rec.tablename
    );
  END LOOP;
END
$$;

-- Apply the same AAL2 requirement to authenticated Storage access.
DROP POLICY IF EXISTS require_admin_mfa_aal2 ON storage.objects;
CREATE POLICY require_admin_mfa_aal2 ON storage.objects
  AS RESTRICTIVE
  FOR ALL TO authenticated
  USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');
