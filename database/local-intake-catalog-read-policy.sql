-- Allow the local app role to read intake dropdown catalogs only.
BEGIN;

DO $local_only$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'This local-only policy must run in phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'root') THEN
    RAISE EXCEPTION 'Expected local application role root was not found.';
  END IF;
END
$local_only$;

DROP POLICY IF EXISTS local_root_read_intake_catalog ON public.specialties;
CREATE POLICY local_root_read_intake_catalog ON public.specialties
  FOR SELECT TO root USING (true);

DROP POLICY IF EXISTS local_root_read_intake_catalog ON public.licenses;
CREATE POLICY local_root_read_intake_catalog ON public.licenses
  FOR SELECT TO root USING (true);

DROP POLICY IF EXISTS local_root_read_intake_catalog ON public.specialty_license_mappings;
CREATE POLICY local_root_read_intake_catalog ON public.specialty_license_mappings
  FOR SELECT TO root USING (true);

COMMIT;
