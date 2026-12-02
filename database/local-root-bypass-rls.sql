-- Optional local development setting only. Run as postgres against the
-- loopback PostgreSQL instance. This does not affect Supabase or hosted RLS.
-- PostgreSQL role attributes are cluster-wide: use this only when `root` is
-- the dedicated role on this local installation. App routes must still enforce
-- the verified session and Clinic 1 scope before every read/write.
DO $local_only$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'This local-only script must run in phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'root') THEN
    RAISE EXCEPTION 'Expected local PostgreSQL role root was not found.';
  END IF;
  ALTER ROLE root BYPASSRLS;
END
$local_only$;

SELECT rolname, rolbypassrls
FROM pg_roles
WHERE rolname = 'root';
