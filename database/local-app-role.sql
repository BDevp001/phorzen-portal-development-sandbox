-- Run as postgres in phorzen_portal_local only. Creates/grants the dedicated
-- loopback app role used by this local synthetic preview. Set its password in
-- pgAdmin after running this file; no password is stored in the project.
DO $local_role$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'Local app role setup is restricted to phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='root') THEN
    CREATE ROLE root LOGIN;
  END IF;
END
$local_role$;
GRANT CONNECT ON DATABASE phorzen_portal_local TO root;
GRANT USAGE ON SCHEMA public TO root;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO root;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO root;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO root;
