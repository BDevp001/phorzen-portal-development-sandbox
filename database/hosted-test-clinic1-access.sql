-- Manual, sandbox-only access policies. This is outside the local migration path.
BEGIN;

DO $target$
BEGIN
  IF current_user <> 'postgres' OR NOT EXISTS (
    SELECT 1 FROM portal_private.environment_sentinel
    WHERE environment_id = 'portal-v2-sandbox'
      AND project_ref = 'xfcbixkbsvemrykzzmcl'
      AND vercel_project_id = 'prj_FOm0TMi4hMP1EH7nVpSFeX3gHYzZ'
  ) THEN
    RAISE EXCEPTION 'Wrong database or operator for Clinic 1 TEST access policies';
  END IF;
END
$target$;

-- Resolve the caller's staff access without recursively applying profiles RLS.
CREATE OR REPLACE FUNCTION portal_private.test_staff_can_read_profile(
  target_id uuid, target_role text, assigned_staff uuid
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $profile_access$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles AS caller
    WHERE (caller.id = auth.uid() OR caller.user_id = auth.uid())
      AND (
        caller.role::text IN ('admin', 'super_admin')
        OR (target_role = 'client' AND (
          caller.role::text = 'supervisor'
          OR (caller.role::text = 'employee' AND (
            caller.id = assigned_staff
            OR EXISTS (
              SELECT 1 FROM public.client_staff_assignments AS assignment
              WHERE assignment.staff_id = caller.id AND assignment.client_id = target_id
            )
          ))
        ))
      )
  )
$profile_access$;
REVOKE ALL ON FUNCTION portal_private.test_staff_can_read_profile(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION portal_private.test_staff_can_read_profile(uuid, text, uuid) TO authenticated;

DO $browser_grants$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT table_name FROM unnest(ARRAY[
      'audit_logs', 'client_uploads', 'document_templates', 'insurance_states',
      'insurances', 'profiles', 'provider_state_licenses', 'rate_limits',
      'staff_login_2fa_challenges', 'staff_login_2fa_sessions', 'states'
    ]) AS tables(table_name)
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item.table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', item.table_name);
  END LOOP;

  FOR item IN
    SELECT table_name, string_agg(quote_ident(column_name), ', ') AS columns
    FROM information_schema.column_privileges
    WHERE table_schema = 'public'
      AND table_name IN (
        'audit_logs', 'client_uploads', 'document_templates', 'insurance_states',
        'insurances', 'profiles', 'provider_state_licenses', 'rate_limits',
        'staff_login_2fa_challenges', 'staff_login_2fa_sessions', 'states'
      )
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
    GROUP BY table_name
  LOOP
    EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated',
      item.columns, item.table_name);
  END LOOP;
END
$browser_grants$;

DROP POLICY IF EXISTS test_profile_read ON public.profiles;
CREATE POLICY test_profile_read ON public.profiles FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid()) OR user_id = (SELECT auth.uid())
    OR portal_private.test_staff_can_read_profile(id, role::text, assigned_staff_id)
  );

DROP POLICY IF EXISTS test_client_profile_update ON public.profiles;
CREATE POLICY test_client_profile_update ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) AND role::text = 'client')
  WITH CHECK (id = (SELECT auth.uid()) AND role::text = 'client');

GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, company_name, npi, tax_id, notification_preferences)
  ON public.profiles TO authenticated;

DROP POLICY IF EXISTS test_client_upload_read ON public.client_uploads;
CREATE POLICY test_client_upload_read ON public.client_uploads FOR SELECT TO authenticated
  USING (client_id = (SELECT auth.uid()) OR public.can_access_client((SELECT auth.uid()), client_id));
GRANT SELECT ON public.client_uploads TO authenticated;

DROP POLICY IF EXISTS test_provider_license_read ON public.provider_state_licenses;
CREATE POLICY test_provider_license_read ON public.provider_state_licenses FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.providers AS provider WHERE provider.id = provider_state_licenses.provider_id
  ));

DROP POLICY IF EXISTS test_own_provider_license_insert ON public.provider_state_licenses;
CREATE POLICY test_own_provider_license_insert ON public.provider_state_licenses FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.providers AS provider
    WHERE provider.id = provider_state_licenses.provider_id AND provider.client_id = (SELECT auth.uid())
  ));
GRANT SELECT, INSERT ON public.provider_state_licenses TO authenticated;

DO $catalogs$
DECLARE
  catalog text;
BEGIN
  FOREACH catalog IN ARRAY ARRAY['states', 'insurances', 'insurance_states']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS test_catalog_read ON public.%I', catalog);
    EXECUTE format('CREATE POLICY test_catalog_read ON public.%I FOR SELECT TO authenticated USING (true)', catalog);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', catalog);
  END LOOP;
END
$catalogs$;

-- This catalog view uses lookup tables only. Apply the caller's table policies.
ALTER VIEW public.v_relevant_payer_plans SET (security_invoker = true);
REVOKE ALL ON public.v_relevant_payer_plans FROM PUBLIC, anon;

-- Existing staff-rank checks continue to govern these two staff operations.
REVOKE EXECUTE ON FUNCTION public.apply_client_allocation(jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reassign_client_current_owner(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_client_allocation(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reassign_client_current_owner(uuid, uuid) TO authenticated;

COMMIT;
