-- Review before applying. This file is intentionally outside supabase/migrations.
-- In the approved TEST project's SQL Editor, confirm project ref xfcbixkbsvemrykzzmcl
-- and prepend the following session setting in the same execution:
-- SET portal_setup.confirmed_project = 'xfcbixkbsvemrykzzmcl';
-- This setting records the operator's confirmation; it does not detect the project.
-- The runtime role stays NOLOGIN until an operator sets a new password and enables login.
-- Provision the private Storage bucket and synthetic snapshot separately.

BEGIN;

DO $guard$
BEGIN
  IF current_user <> 'postgres'
    OR current_database() <> 'postgres'
    OR current_setting('portal_setup.confirmed_project', true)
      IS DISTINCT FROM 'xfcbixkbsvemrykzzmcl'
  THEN
    RAISE EXCEPTION 'Run only as postgres on the reviewed Supabase TEST project';
  END IF;
END
$guard$;

CREATE ROLE portal_staging_runtime
  NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE SCHEMA portal_private;
REVOKE ALL ON SCHEMA portal_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA portal_private TO portal_staging_runtime;

CREATE TABLE portal_private.environment_sentinel (
  environment_id text PRIMARY KEY CHECK (environment_id = 'portal-v2-sandbox'),
  project_ref text NOT NULL CHECK (project_ref = 'xfcbixkbsvemrykzzmcl'),
  vercel_project_id text NOT NULL CHECK (vercel_project_id = 'prj_FOm0TMi4hMP1EH7nVpSFeX3gHYzZ')
);

CREATE TABLE portal_private.runtime_snapshots (
  environment_id text PRIMARY KEY REFERENCES portal_private.environment_sentinel (environment_id),
  revision bigint NOT NULL CHECK (revision >= 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object')
);

INSERT INTO portal_private.environment_sentinel (environment_id, project_ref, vercel_project_id)
VALUES ('portal-v2-sandbox', 'xfcbixkbsvemrykzzmcl', 'prj_FOm0TMi4hMP1EH7nVpSFeX3gHYzZ');

ALTER TABLE portal_private.environment_sentinel ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_private.runtime_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON portal_private.environment_sentinel, portal_private.runtime_snapshots
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON portal_private.environment_sentinel, portal_private.runtime_snapshots
  TO portal_staging_runtime;
GRANT UPDATE (revision, payload) ON portal_private.runtime_snapshots TO portal_staging_runtime;

CREATE POLICY runtime_read_sentinel ON portal_private.environment_sentinel
  FOR SELECT TO portal_staging_runtime
  USING (environment_id = 'portal-v2-sandbox');
CREATE POLICY runtime_read_snapshot ON portal_private.runtime_snapshots
  FOR SELECT TO portal_staging_runtime
  USING (environment_id = 'portal-v2-sandbox');
CREATE POLICY runtime_update_snapshot ON portal_private.runtime_snapshots
  FOR UPDATE TO portal_staging_runtime
  USING (environment_id = 'portal-v2-sandbox')
  WITH CHECK (environment_id = 'portal-v2-sandbox');

-- The definer reads managed Auth rows that the runtime role cannot otherwise access.
-- The caller must supply the same user and session already verified by the portal.
CREATE FUNCTION portal_private.session_is_active(subject_id uuid, requested_session_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $session$
  SELECT EXISTS (
    SELECT 1
    FROM auth.sessions AS sessions
    JOIN auth.users AS users ON users.id = sessions.user_id
    WHERE sessions.id = requested_session_id
      AND sessions.user_id = subject_id
      AND (SELECT auth.uid()) = subject_id
      AND (
        NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id'
      ) = requested_session_id::text
      AND (sessions.not_after IS NULL OR sessions.not_after > statement_timestamp())
      AND users.deleted_at IS NULL
      AND (users.banned_until IS NULL OR users.banned_until <= statement_timestamp())
  );
$session$;

REVOKE ALL ON FUNCTION portal_private.session_is_active(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION portal_private.session_is_active(uuid, uuid)
  TO portal_staging_runtime;

DO $guard$
BEGIN
  IF has_table_privilege('portal_staging_runtime', 'auth.sessions', 'SELECT')
    OR has_table_privilege('portal_staging_runtime', 'auth.users', 'SELECT')
  THEN
    RAISE EXCEPTION 'Runtime role must not have direct Auth table access';
  END IF;
END
$guard$;

COMMIT;
