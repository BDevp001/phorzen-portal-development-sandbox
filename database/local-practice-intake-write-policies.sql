-- Permit the local, server-validated admin intake to create linked synthetic rows.
-- Run in pgAdmin as postgres on phorzen_portal_local after the existing local policies.
DO $intake_policies$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'Practice intake policies are restricted to phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='root') THEN
    RAISE EXCEPTION 'Expected local app role root was not found.';
  END IF;

  DROP POLICY IF EXISTS local_intake_synthetic_provider_insert ON public.providers;
  CREATE POLICY local_intake_synthetic_provider_insert ON public.providers
    FOR INSERT TO root WITH CHECK (
      EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id
        AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_provider_update ON public.providers;
  CREATE POLICY local_intake_synthetic_provider_update ON public.providers
    FOR UPDATE TO root USING (
      EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id
        AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (
      EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id
        AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_provider_delete ON public.providers;
  CREATE POLICY local_intake_synthetic_provider_delete ON public.providers
    FOR DELETE TO root USING (
      EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id
        AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_provider_state_read ON public.states;
  CREATE POLICY local_intake_synthetic_provider_state_read ON public.states
    FOR SELECT TO root USING (
      EXISTS (SELECT 1 FROM public.provider_state_licenses l
        JOIN public.providers p ON p.id=l.provider_id
        JOIN public.profiles c ON c.id=p.client_id
        WHERE l.state_id=states.id AND c.role::text='client'
          AND lower(c.email) LIKE '%@synthetic.invalid'));

  DROP POLICY IF EXISTS local_intake_synthetic_enrollment_insert ON public.client_insurances;
  CREATE POLICY local_intake_synthetic_enrollment_insert ON public.client_insurances
    FOR INSERT TO root WITH CHECK (
      EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id
        AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND (provider_id IS NULL OR EXISTS (SELECT 1 FROM public.providers p
        WHERE p.id=provider_id AND p.client_id=client_id)));
  DROP POLICY IF EXISTS local_intake_synthetic_enrollment_delete ON public.client_insurances;
  CREATE POLICY local_intake_synthetic_enrollment_delete ON public.client_insurances
    FOR DELETE TO root USING (
      EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id
        AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));

  DROP POLICY IF EXISTS local_intake_synthetic_document_insert ON public.documents;
  CREATE POLICY local_intake_synthetic_document_insert ON public.documents
    FOR INSERT TO root WITH CHECK (
      is_required=true AND file_path IS NULL AND status::text='Action Required'
      AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id
        AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND (provider_id IS NULL OR EXISTS (SELECT 1 FROM public.providers p
        WHERE p.id=provider_id AND p.client_id=client_id)));
  DROP POLICY IF EXISTS local_intake_synthetic_document_delete ON public.documents;
  CREATE POLICY local_intake_synthetic_document_delete ON public.documents
    FOR DELETE TO root USING (
      EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id
        AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));

  -- Provider removal also removes provider-owned work and request history.
  DROP POLICY IF EXISTS local_intake_synthetic_related_delete ON public.code_requests;
  CREATE POLICY local_intake_synthetic_related_delete ON public.code_requests FOR DELETE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_related_delete ON public.information_requests;
  CREATE POLICY local_intake_synthetic_related_delete ON public.information_requests FOR DELETE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_related_delete ON public.insurance_status_events;
  CREATE POLICY local_intake_synthetic_related_delete ON public.insurance_status_events FOR DELETE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_related_delete ON public.milestones;
  CREATE POLICY local_intake_synthetic_related_delete ON public.milestones FOR DELETE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_related_delete ON public.payer_followups;
  CREATE POLICY local_intake_synthetic_related_delete ON public.payer_followups FOR DELETE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_related_delete ON public.staff_activity_events;
  CREATE POLICY local_intake_synthetic_related_delete ON public.staff_activity_events FOR DELETE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_intake_synthetic_related_delete ON public.work_items;
  CREATE POLICY local_intake_synthetic_related_delete ON public.work_items FOR DELETE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));

  DROP POLICY IF EXISTS local_intake_custom_payer_write ON public.insurance_payers;
  CREATE POLICY local_intake_custom_payer_write ON public.insurance_payers
    FOR ALL TO root USING (type='commercial') WITH CHECK (type='commercial');

  DROP POLICY IF EXISTS local_intake_custom_plan_write ON public.insurance_plans;
  CREATE POLICY local_intake_custom_plan_write ON public.insurance_plans
    FOR ALL TO root USING (type='commercial') WITH CHECK (type='commercial');

  DROP POLICY IF EXISTS local_intake_synthetic_email_delete ON public.email_log;
  CREATE POLICY local_intake_synthetic_email_delete ON public.email_log
    FOR DELETE TO root USING (
      EXISTS (SELECT 1 FROM public.profiles c
        WHERE c.id=target_user_id AND c.role::text='client'
          AND lower(c.email) LIKE '%@synthetic.invalid'));

  GRANT SELECT, INSERT ON public.providers TO root;
  GRANT UPDATE (full_name,npi,email) ON public.providers TO root;
  GRANT DELETE ON public.providers, public.client_insurances, public.documents,
    public.provider_state_licenses,
    public.code_requests, public.information_requests, public.insurance_status_events,
    public.milestones, public.payer_followups, public.staff_activity_events,
    public.work_items TO root;
  GRANT DELETE ON public.profiles TO root;
  GRANT DELETE ON public.email_log TO root;
  GRANT SELECT, INSERT ON public.provider_state_licenses TO root;
  GRANT SELECT, INSERT ON public.client_insurances TO root;
  GRANT SELECT, INSERT ON public.documents TO root;
  GRANT SELECT, INSERT, UPDATE ON public.insurance_payers TO root;
  GRANT SELECT, INSERT, UPDATE ON public.insurance_plans TO root;
  GRANT SELECT ON public.payer_requirements, public.specialties,
    public.specialty_license_mappings, public.licenses, public.states TO root;
END
$intake_policies$;

SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname='public' AND policyname LIKE 'local_intake_synthetic_%'
ORDER BY tablename;
