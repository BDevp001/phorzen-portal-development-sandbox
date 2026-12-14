-- Reviewed TEST setup only. Apply after the browser grants and RLS are fixed.
-- Create the confirmed Auth user through Supabase Admin first, with the
-- existing Clinic 1 profile UUID. Supply a new password through the Auth API.
BEGIN;

DO $clinic1$
DECLARE
  clinic_id constant uuid := 'a1000000-0000-4000-8000-000000000001';
  clinic_email constant text := 'clinic1@synthetic.invalid';
  sandbox_id constant text := 'portal-v2-sandbox';
  old_payload jsonb;
  old_revision bigint;
  expected_binding jsonb;
  matched_bindings integer;
BEGIN
  IF current_user <> 'postgres' OR NOT EXISTS (
    SELECT 1 FROM portal_private.environment_sentinel
    WHERE environment_id = sandbox_id
      AND project_ref = 'xfcbixkbsvemrykzzmcl'
      AND vercel_project_id = 'prj_FOm0TMi4hMP1EH7nVpSFeX3gHYzZ'
  ) THEN
    RAISE EXCEPTION 'Wrong database or operator for Clinic 1 TEST setup';
  END IF;

  -- Require row policies wherever browser roles hold direct data grants.
  -- Treat missing RLS as a blocker even if the public URL has Vercel protection.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS relation
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relkind IN ('r', 'p')
      AND NOT relation.relrowsecurity
      AND (
        has_table_privilege('anon', relation.oid, 'SELECT, INSERT, UPDATE, DELETE')
        OR has_table_privilege('authenticated', relation.oid, 'SELECT, INSERT, UPDATE, DELETE')
        OR has_any_column_privilege('anon', relation.oid, 'SELECT, INSERT, UPDATE')
        OR has_any_column_privilege('authenticated', relation.oid, 'SELECT, INSERT, UPDATE')
      )
  ) THEN
    RAISE EXCEPTION 'Review and fix the unsafe public browser grants before binding Clinic 1';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM auth.users
    WHERE id = clinic_id AND email = clinic_email AND deleted_at IS NULL
      AND email_confirmed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Clinic 1 must have a confirmed Auth account with its existing profile ID';
  END IF;

  PERFORM 1 FROM public.profiles
  WHERE id = clinic_id AND email = clinic_email AND role::text = 'client'
    AND (user_id IS NULL OR user_id = clinic_id)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clinic 1 profile is missing or already linked to a different account';
  END IF;

  SELECT payload, revision INTO old_payload, old_revision
  FROM portal_private.runtime_snapshots
  WHERE environment_id = sandbox_id
  FOR UPDATE;
  IF NOT FOUND OR old_payload->>'version' IS DISTINCT FROM '1'
    OR jsonb_typeof(old_payload->'bindings') IS DISTINCT FROM 'array'
    OR NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(old_payload #> '{state,identities}') AS actor
      WHERE actor->>'id' = 'client-avery' AND actor->>'role' = 'client'
    )
  THEN
    RAISE EXCEPTION 'The verified sandbox snapshot and client actor are required';
  END IF;

  expected_binding := jsonb_build_object(
    'subject', clinic_id::text,
    'actorId', 'client-avery',
    'practiceIds', jsonb_build_array('p1'),
    'enabled', true
  );
  SELECT count(*) INTO matched_bindings
  FROM jsonb_array_elements(old_payload->'bindings') AS binding
  WHERE binding->>'subject' = clinic_id::text;
  IF matched_bindings > 1 OR (
    matched_bindings = 1 AND NOT (old_payload->'bindings' @> jsonb_build_array(expected_binding))
  ) THEN
    RAISE EXCEPTION 'Clinic 1 already has a different runtime binding';
  END IF;

  UPDATE public.profiles
  SET user_id = clinic_id
  WHERE id = clinic_id AND user_id IS NULL;

  IF matched_bindings = 0 THEN
    UPDATE portal_private.runtime_snapshots
    SET payload = jsonb_set(old_payload, '{bindings}', (old_payload->'bindings') || jsonb_build_array(expected_binding)),
        revision = old_revision + 1
    WHERE environment_id = sandbox_id AND revision = old_revision;
  END IF;
END
$clinic1$;

COMMIT;
