-- Allow the local app to save only synthetic client provider, support, and alert changes.
-- Run as postgres in pgAdmin on phorzen_portal_local after local read/write policies.
DO $client_workflow_policies$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'Client workflow policies are restricted to phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'root') THEN
    RAISE EXCEPTION 'Expected local app role root was not found.';
  END IF;

  DROP POLICY IF EXISTS local_synthetic_client_state_catalog_read ON public.states;
  CREATE POLICY local_synthetic_client_state_catalog_read ON public.states
    FOR SELECT TO root USING (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.role::text = 'client' AND lower(c.email) LIKE '%@synthetic.invalid'
    ));

  DROP POLICY IF EXISTS local_synthetic_client_specialty_catalog_read ON public.specialties;
  CREATE POLICY local_synthetic_client_specialty_catalog_read ON public.specialties
    FOR SELECT TO root USING (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.role::text = 'client' AND lower(c.email) LIKE '%@synthetic.invalid'
    ));
  DROP POLICY IF EXISTS local_synthetic_client_license_catalog_read ON public.licenses;
  CREATE POLICY local_synthetic_client_license_catalog_read ON public.licenses
    FOR SELECT TO root USING (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.role::text = 'client' AND lower(c.email) LIKE '%@synthetic.invalid'
    ));

  DROP POLICY IF EXISTS local_synthetic_client_payer_catalog_read ON public.insurance_payers;
  CREATE POLICY local_synthetic_client_payer_catalog_read ON public.insurance_payers
    FOR SELECT TO root USING (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.role::text = 'client' AND lower(c.email) LIKE '%@synthetic.invalid'
    ));

  DROP POLICY IF EXISTS local_synthetic_client_plan_catalog_read ON public.insurance_plans;
  CREATE POLICY local_synthetic_client_plan_catalog_read ON public.insurance_plans
    FOR SELECT TO root USING (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.role::text = 'client' AND lower(c.email) LIKE '%@synthetic.invalid'
    ));

  DROP POLICY IF EXISTS local_synthetic_provider_license_insert ON public.provider_state_licenses;
  CREATE POLICY local_synthetic_provider_license_insert ON public.provider_state_licenses
    FOR INSERT TO root WITH CHECK (EXISTS (
      SELECT 1 FROM public.providers p JOIN public.profiles c ON c.id = p.client_id
      WHERE p.id = provider_id AND c.role::text = 'client'
        AND lower(c.email) LIKE '%@synthetic.invalid'
    ));

  DROP POLICY IF EXISTS local_synthetic_client_provider_insert ON public.providers;
  CREATE POLICY local_synthetic_client_provider_insert ON public.providers
    FOR INSERT TO root WITH CHECK (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.id = client_id AND c.role::text = 'client'
        AND lower(c.email) LIKE '%@synthetic.invalid'
    ));

  DROP POLICY IF EXISTS local_synthetic_client_enrollment_insert ON public.client_insurances;
  CREATE POLICY local_synthetic_client_enrollment_insert ON public.client_insurances
    FOR INSERT TO root WITH CHECK (
      EXISTS (SELECT 1 FROM public.profiles c WHERE c.id = client_id
        AND c.role::text = 'client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.providers p WHERE p.id = provider_id AND p.client_id = client_id)
    );

  DROP POLICY IF EXISTS local_synthetic_support_ticket_insert ON public.support_tickets;
  CREATE POLICY local_synthetic_support_ticket_insert ON public.support_tickets
    FOR INSERT TO root WITH CHECK (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.id = client_id AND c.role::text = 'client'
        AND lower(c.email) LIKE '%@synthetic.invalid'
    ));
  DROP POLICY IF EXISTS local_synthetic_support_ticket_read ON public.support_tickets;
  CREATE POLICY local_synthetic_support_ticket_read ON public.support_tickets
    FOR SELECT TO root USING (EXISTS (
      SELECT 1 FROM public.profiles c WHERE c.id = client_id
        AND c.role::text = 'client' AND lower(c.email) LIKE '%@synthetic.invalid'
    ));

  DROP POLICY IF EXISTS local_synthetic_notification_read_update ON public.notifications;
  CREATE POLICY local_synthetic_notification_read_update ON public.notifications
    FOR UPDATE TO root USING (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.id = notifications.user_id AND c.role::text = 'client'
        AND lower(c.email) LIKE '%@synthetic.invalid'
    )) WITH CHECK (EXISTS (
      SELECT 1 FROM public.profiles c
      WHERE c.id = notifications.user_id AND c.role::text = 'client'
        AND lower(c.email) LIKE '%@synthetic.invalid'
    ));
END
$client_workflow_policies$;

GRANT SELECT ON public.states TO root;
GRANT SELECT ON public.specialties, public.licenses TO root;
GRANT SELECT ON public.insurance_payers, public.insurance_plans TO root;
GRANT SELECT, INSERT ON public.providers, public.client_insurances TO root;
GRANT SELECT, INSERT ON public.provider_state_licenses TO root;
GRANT SELECT, INSERT ON public.support_tickets TO root;
GRANT UPDATE (read) ON public.notifications TO root;
