-- Local-only row policies for synthetic clinics and their assigned staff.
-- Run in pgAdmin connected as postgres/database owner to phorzen_portal_local.
-- Scopes local reads, synthetic document upload, and support replies;
-- it does not change auth.users/login or permit client provider/payer editing.
DO $policies$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'Local Clinic 1 policies are restricted to phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='root') THEN
    RAISE EXCEPTION 'Expected local app role root was not found.';
  END IF;

  DROP POLICY IF EXISTS local_clinic1_profile_read ON public.profiles;
  DROP POLICY IF EXISTS local_clinic1_providers_read ON public.providers;
  DROP POLICY IF EXISTS local_clinic1_enrollments_read ON public.client_insurances;
  DROP POLICY IF EXISTS local_clinic1_documents_read ON public.documents;
  DROP POLICY IF EXISTS local_clinic1_status_read ON public.insurance_status_events;
  DROP POLICY IF EXISTS local_clinic1_notifications_read ON public.notifications;
  DROP POLICY IF EXISTS local_clinic1_email_logs_read ON public.email_log;
  DROP POLICY IF EXISTS local_clinic1_followups_read ON public.payer_followups;
  DROP POLICY IF EXISTS local_clinic1_payers_read ON public.insurance_payers;
  DROP POLICY IF EXISTS local_clinic1_plans_read ON public.insurance_plans;
  DROP POLICY IF EXISTS local_clinic1_states_read ON public.states;
  CREATE POLICY local_clinic1_profile_read ON public.profiles FOR SELECT TO root
    USING (role::text IN ('client','employee','supervisor','admin') AND lower(email) LIKE '%@synthetic.invalid');
  CREATE POLICY local_clinic1_providers_read ON public.providers FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  CREATE POLICY local_clinic1_enrollments_read ON public.client_insurances FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  CREATE POLICY local_clinic1_documents_read ON public.documents FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  CREATE POLICY local_clinic1_status_read ON public.insurance_status_events FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  CREATE POLICY local_clinic1_notifications_read ON public.notifications FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=notifications.user_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  CREATE POLICY local_clinic1_email_logs_read ON public.email_log FOR SELECT TO root
    USING (status='demo_only' AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=target_user_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  CREATE POLICY local_clinic1_followups_read ON public.payer_followups FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  CREATE POLICY local_clinic1_payers_read ON public.insurance_payers FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.client_insurances ci WHERE ci.insurance_id=insurance_payers.id));
  CREATE POLICY local_clinic1_plans_read ON public.insurance_plans FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.client_insurances ci WHERE ci.plan_id=insurance_plans.id));
  CREATE POLICY local_clinic1_states_read ON public.states FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.client_insurances ci WHERE ci.state_id=states.id));

  -- A synthetic client may upload only for one of its own existing providers.
  -- Remove the earlier broad write policies for provider/payer management.
  DROP POLICY IF EXISTS local_clinic1_providers_insert ON public.providers;
  DROP POLICY IF EXISTS local_clinic1_providers_update ON public.providers;
  DROP POLICY IF EXISTS local_clinic1_providers_delete ON public.providers;
  DROP POLICY IF EXISTS local_clinic1_enrollments_insert ON public.client_insurances;
  DROP POLICY IF EXISTS local_clinic1_enrollments_update ON public.client_insurances;
  DROP POLICY IF EXISTS local_clinic1_enrollments_delete ON public.client_insurances;
  DROP POLICY IF EXISTS local_clinic1_status_insert ON public.insurance_status_events;
  DROP POLICY IF EXISTS local_clinic1_status_delete ON public.insurance_status_events;
  DROP POLICY IF EXISTS local_clinic1_notifications_update ON public.notifications;
  DROP POLICY IF EXISTS local_clinic1_followups_delete ON public.payer_followups;
  DROP POLICY IF EXISTS local_clinic1_documents_update ON public.documents;
  DROP POLICY IF EXISTS local_clinic1_documents_replace ON public.documents;
  DROP POLICY IF EXISTS local_clinic1_documents_review_approve ON public.documents;
  DROP POLICY IF EXISTS local_clinic1_documents_delete ON public.documents;
  DROP POLICY IF EXISTS local_clinic1_documents_insert ON public.documents;
  DROP POLICY IF EXISTS local_clinic1_support_tickets_read ON public.support_tickets;
  DROP POLICY IF EXISTS local_clinic1_support_tickets_update ON public.support_tickets;
  DROP POLICY IF EXISTS local_maya_work_item_scope ON public.work_items;
  DROP POLICY IF EXISTS local_synthetic_work_item_scope ON public.work_items;

  CREATE POLICY local_clinic1_documents_insert ON public.documents FOR INSERT TO root
    WITH CHECK (provider_id IS NOT NULL AND file_path LIKE 'local-documents/%'
      AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=documents.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.providers provider WHERE provider.id=documents.provider_id AND provider.client_id=documents.client_id));
  -- A client may attach a synthetic file to an open required placeholder.
  -- Existing approved/received records and non-synthetic clinics stay read-only.
  CREATE POLICY local_clinic1_documents_update ON public.documents FOR UPDATE TO root
    USING (is_required=true AND status::text='Action Required' AND file_path IS NULL
      AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=documents.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (is_required=true AND status::text='Verification Pending'
      AND file_path='local-documents/'||id::text||'.txt'
      AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=documents.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.providers provider
        WHERE provider.id=documents.provider_id
          AND provider.client_id=documents.client_id));
  -- A client may replace an attached required file; its new copy returns to review.
  CREATE POLICY local_clinic1_documents_replace ON public.documents FOR UPDATE TO root
    USING (is_required=true
      AND status::text IN ('Approved','Verification Pending')
      AND file_path='local-documents/'||id::text||'.txt'
      AND EXISTS (SELECT 1 FROM public.profiles c
        WHERE c.id=documents.client_id AND c.role::text='client'
          AND lower(c.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (is_required=true
      AND status::text='Verification Pending'
      AND file_path='local-documents/'||id::text||'.txt'
      AND EXISTS (SELECT 1 FROM public.profiles c
        WHERE c.id=documents.client_id AND c.role::text='client'
          AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.providers provider
        WHERE provider.id=documents.provider_id
          AND provider.client_id=documents.client_id));
  -- Staff approval may only advance a received synthetic file to Approved.
  -- The API validates the signed-in actor and practice scope before this write.
  CREATE POLICY local_clinic1_documents_review_approve ON public.documents FOR UPDATE TO root
    USING (status::text='Verification Pending'
      AND file_path='local-documents/'||id::text||'.txt'
      AND EXISTS (SELECT 1 FROM public.profiles c
        WHERE c.id=documents.client_id AND c.role::text='client'
          AND lower(c.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (status::text='Approved'
      AND file_path='local-documents/'||id::text||'.txt'
      AND EXISTS (SELECT 1 FROM public.profiles c
        WHERE c.id=documents.client_id AND c.role::text='client'
          AND lower(c.email) LIKE '%@synthetic.invalid')
      AND (provider_id IS NULL OR EXISTS (SELECT 1 FROM public.providers provider
        WHERE provider.id=documents.provider_id
          AND provider.client_id=documents.client_id)));
  -- Keep work rows scoped to synthetic clinics and assigned staff. Qualify the
  -- outer-table column to avoid resolving it to a similarly named profile column.
  CREATE POLICY local_synthetic_work_item_scope ON public.work_items FOR ALL TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c
      WHERE c.id=work_items.client_id AND c.role::text='client'
        AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s
      WHERE s.id=work_items.assigned_staff_id
        AND s.role::text IN ('employee','supervisor')
        AND lower(s.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (EXISTS (SELECT 1 FROM public.profiles c
      WHERE c.id=work_items.client_id AND c.role::text='client'
        AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s
      WHERE s.id=work_items.assigned_staff_id
        AND s.role::text IN ('employee','supervisor')
        AND lower(s.email) LIKE '%@synthetic.invalid'));

  -- Root can read/update only synthetic client conversations; the API
  -- validates the session and appends comments with an idempotency key.
  CREATE POLICY local_clinic1_support_tickets_read ON public.support_tickets FOR SELECT TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=support_tickets.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
  CREATE POLICY local_clinic1_support_tickets_update ON public.support_tickets FOR UPDATE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=support_tickets.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=support_tickets.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));
END
$policies$;

-- Remove the one synthetic diagnostic row created while tracing the approval
-- failure. The fixed ID and name guard make this safe on repeat runs.
DO $diagnostic_cleanup$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'Local diagnostic cleanup is restricted to phorzen_portal_local.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.documents
    WHERE id='9f9fd943-2624-4dfc-a5cb-306c8046f062'::uuid
      AND client_id='a1000000-0000-4000-8000-000000000001'::uuid
      AND document_name='Rollback approval check'
  ) THEN
    DELETE FROM public.staff_activity_events
    WHERE source_type='document'
      AND source_id='9f9fd943-2624-4dfc-a5cb-306c8046f062'::uuid
      AND activity_type='document.reviewed';
    DELETE FROM public.audit_logs
    WHERE target_id='9f9fd943-2624-4dfc-a5cb-306c8046f062'::uuid
      AND action='document.approved';
    DELETE FROM public.documents
    WHERE id='9f9fd943-2624-4dfc-a5cb-306c8046f062'::uuid;
  END IF;
END
$diagnostic_cleanup$;

-- One repeat-safe synthetic thread and Maya's starter reply for local chat.
INSERT INTO public.support_tickets
  (id,client_id,assigned_staff_id,subject,category,description,status,priority,staff_response,last_response_at)
VALUES
  ('ba000000-0000-4000-8000-000000000001'::uuid,
   'a1000000-0000-4000-8000-000000000001'::uuid,
   NULL,
   'Synthetic Clinic 1 support chat',
   'general',
   'Synthetic conversation for local testing. No real patient, document, or payer details.',
   'open',
   'normal',
   'Hi Avery, this is Maya. I can help with Clinic 1 onboarding. Reply here with a synthetic question; your message will be saved in this local database.',
   now())
ON CONFLICT (id) DO NOTHING;

-- Return the policy rows just installed for a quick check.
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname='public' AND (policyname LIKE 'local_clinic1_%' OR policyname='local_synthetic_work_item_scope')
ORDER BY tablename;
