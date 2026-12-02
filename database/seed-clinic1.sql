-- Synthetic local demo data: Clinic 1, 11 providers, 6 payers, 61 assignments,
-- status history, placeholder documents, local-only email logs and notifications.
-- Run only against phorzen_portal_local in pgAdmin as postgres (or another DB owner).
-- Creates a synthetic local profile; it does not create or change any auth/login user.
DO $seed$
DECLARE
  clinic_id constant uuid := 'a1000000-0000-4000-8000-000000000001';
  demo_state_id uuid := 'b1000000-0000-4000-8000-000000000001';
  payer_ids uuid[] := ARRAY[
    'b2000000-0000-4000-8000-000000000001'::uuid,
    'b2000000-0000-4000-8000-000000000002'::uuid,
    'b2000000-0000-4000-8000-000000000003'::uuid,
    'b2000000-0000-4000-8000-000000000004'::uuid,
    'b2000000-0000-4000-8000-000000000005'::uuid,
    'b2000000-0000-4000-8000-000000000006'::uuid
  ];
  provider_ids uuid[] := ARRAY[
    'b3000000-0000-4000-8000-000000000001'::uuid,
    'b3000000-0000-4000-8000-000000000002'::uuid,
    'b3000000-0000-4000-8000-000000000003'::uuid,
    'b3000000-0000-4000-8000-000000000004'::uuid,
    'b3000000-0000-4000-8000-000000000005'::uuid,
    'b3000000-0000-4000-8000-000000000006'::uuid,
    'b3000000-0000-4000-8000-000000000007'::uuid,
    'b3000000-0000-4000-8000-000000000008'::uuid,
    'b3000000-0000-4000-8000-000000000009'::uuid,
    'b3000000-0000-4000-8000-000000000010'::uuid,
    'b3000000-0000-4000-8000-000000000011'::uuid
  ];
  i integer;
  j integer;
  plan_id uuid;
  progress_status text;
  progress_network text;
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'Synthetic seeder is restricted to phorzen_portal_local.';
  END IF;

  -- Local synthetic profiles are standalone; hosted/auth login is untouched.
  -- Drop only the local profile-id -> auth.users FK so this demo row can exist
  -- without inventing credentials or modifying auth.users.
  ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
  INSERT INTO public.profiles
    (id, full_name, company_name, role, setup_completed, email,
     enforce_submission_proof, password_set, working_hours)
  VALUES
    (clinic_id, 'Clinic 1 Demo', 'Clinic 1', 'client', true,
     'clinic1@synthetic.invalid', true, false, '{}'::jsonb)
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    company_name = EXCLUDED.company_name,
    role = EXCLUDED.role,
    setup_completed = EXCLUDED.setup_completed,
    email = EXCLUDED.email,
    enforce_submission_proof = EXCLUDED.enforce_submission_proof,
    password_set = EXCLUDED.password_set,
    working_hours = EXCLUDED.working_hours;

  -- Keep root scoped to synthetic local clients, independent of their UUIDs.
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
    USING (role::text IN ('client','employee','supervisor') AND lower(email) LIKE '%@synthetic.invalid');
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

  INSERT INTO public.states (id, name, abbreviation)
  VALUES (demo_state_id, 'Synthetic Demo State', 'ZZ')
  ON CONFLICT (id) DO NOTHING;

  FOR i IN 1..6 LOOP
    INSERT INTO public.insurance_payers (id, official_name, type)
    VALUES (payer_ids[i], format('Synthetic Payor %s', lpad(i::text, 2, '0')), 'commercial')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.insurance_plans (id, payer_id, state_id, name, type)
    VALUES (
      ('b4000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      payer_ids[i], demo_state_id, format('Synthetic Plan %s', lpad(i::text, 2, '0')), 'commercial'
    )
    ON CONFLICT (id) DO NOTHING;
  END LOOP;

  FOR i IN 1..11 LOOP
    INSERT INTO public.providers (id, client_id, full_name, specialty, email, phone)
    VALUES (
      provider_ids[i], clinic_id, format('Synthetic Provider %s', lpad(i::text, 2, '0')),
      'Primary Care', format('provider%s@synthetic.invalid', lpad(i::text, 2, '0')),
      format('555-010-%s', lpad(i::text, 2, '0'))
    )
    ON CONFLICT (id) DO NOTHING;

    -- Providers 1-6 link to all 6 payors; providers 7-11 link to payors 1-5.
    FOR j IN 1..(CASE WHEN i <= 6 THEN 6 ELSE 5 END) LOOP
      plan_id := ('b4000000-0000-4000-8000-' || lpad(j::text, 12, '0'))::uuid;
      progress_status := CASE
        WHEN (i + j) % 3 = 0 THEN 'Sent'
        WHEN (i + j) % 3 = 1 THEN 'Confirmed'
        ELSE 'In Network'
      END;
      progress_network := CASE
        WHEN (i + j) % 3 = 0 THEN 'par'
        WHEN (i + j) % 3 = 1 THEN 'non_par'
        ELSE 'in_network'
      END;
      INSERT INTO public.client_insurances
        (id, client_id, insurance_id, provider_id, plan_id, state_id, status, network_participation)
      VALUES (
        ('b5000000-' || lpad(i::text, 4, '0') || '-4000-8000-' || lpad(j::text, 12, '0'))::uuid,
        clinic_id, payer_ids[j], provider_ids[i], plan_id, demo_state_id, progress_status, progress_network
      )
      ON CONFLICT (id) DO UPDATE SET
        client_id = EXCLUDED.client_id,
        insurance_id = EXCLUDED.insurance_id,
        provider_id = EXCLUDED.provider_id,
        plan_id = EXCLUDED.plan_id,
        state_id = EXCLUDED.state_id,
        status = EXCLUDED.status,
        network_participation = EXCLUDED.network_participation,
        updated_at = now();
    END LOOP;
  END LOOP;

  -- Record current synthetic progress only once per seeded assignment.
  INSERT INTO public.insurance_status_events
    (client_insurance_id, client_id, provider_id, from_status, to_status, network_participation, source, note)
  SELECT ci.id, ci.client_id, ci.provider_id, NULL, ci.status, ci.network_participation,
         'status_update', 'Synthetic demo seed; no real payer response.'
  FROM public.client_insurances ci
  WHERE ci.client_id = clinic_id
    AND ci.id::text LIKE 'b5000000-%'
    AND NOT EXISTS (
      SELECT 1 FROM public.insurance_status_events e
      WHERE e.client_insurance_id = ci.id
        AND e.source = 'status_update'
        AND e.note = 'Synthetic demo seed; no real payer response.'
    );

  -- Placeholders only: no files are created or uploaded.
  INSERT INTO public.documents (id, client_id, provider_id, document_name, file_path, status, staff_note, is_required)
  VALUES
    ('b6000000-0000-4000-8000-000000000001', clinic_id, provider_ids[1], 'Synthetic Clinic 1 License (placeholder)', NULL, 'Action Required', 'Synthetic demo record; no real document attached.', true),
    ('b6000000-0000-4000-8000-000000000002', clinic_id, provider_ids[2], 'Synthetic Clinic 1 W-9 (placeholder)', NULL, 'Action Required', 'Synthetic demo record; no real document attached.', true),
    ('b6000000-0000-4000-8000-000000000003', clinic_id, NULL, 'Synthetic Clinic 1 Insurance Certificate (placeholder)', NULL, 'Approved', 'Synthetic demo record; no real document attached.', false)
  ON CONFLICT (id) DO UPDATE SET
    client_id = EXCLUDED.client_id, provider_id = EXCLUDED.provider_id, document_name = EXCLUDED.document_name,
    file_path = NULL, status = EXCLUDED.status, staff_note = EXCLUDED.staff_note,
    is_required = EXCLUDED.is_required, updated_at = now();

  -- Log-only examples: demo_only prevents these rows from looking like real deliveries.
  INSERT INTO public.email_log (id, recipient_email, subject, status, target_user_id)
  VALUES
    ('b7000000-0000-4000-8000-000000000001', 'clinic1@synthetic.invalid', '[DEMO] Provider enrollment update', 'demo_only', clinic_id),
    ('b7000000-0000-4000-8000-000000000002', 'clinic1@synthetic.invalid', '[DEMO] Document checklist reminder', 'demo_only', clinic_id),
    ('b7000000-0000-4000-8000-000000000003', 'clinic1@synthetic.invalid', '[DEMO] Network status changed', 'demo_only', clinic_id)
  ON CONFLICT (id) DO UPDATE SET
    recipient_email = EXCLUDED.recipient_email, subject = EXCLUDED.subject,
    status = 'demo_only', target_user_id = EXCLUDED.target_user_id, updated_at = now();

  INSERT INTO public.notifications (id, user_id, type, title, message, link, read)
  VALUES
    ('b8000000-0000-4000-8000-000000000001', clinic_id, 'demo_progress', 'Provider request sent', 'Synthetic demo: enrollment request was sent.', '#/client/providers', false),
    ('b8000000-0000-4000-8000-000000000002', clinic_id, 'demo_progress', 'Payer confirmation received', 'Synthetic demo: payer confirmation is recorded.', '#/client/providers', false),
    ('b8000000-0000-4000-8000-000000000003', clinic_id, 'demo_progress', 'In-network status', 'Synthetic demo: provider is marked in-network.', '#/client/providers', true)
  ON CONFLICT (id) DO UPDATE SET
    user_id = EXCLUDED.user_id, type = EXCLUDED.type, title = EXCLUDED.title,
    message = EXCLUDED.message, link = EXCLUDED.link, read = EXCLUDED.read;

  -- The existing schema has no payments or payer_contacts table. Use its existing
  -- follow-up log to show synthetic payer representatives without inventing contacts.
  INSERT INTO public.payer_followups
    (id, client_insurance_id, client_id, provider_id, payer_id, scheduled_date,
     method, outcome, notes, representative_name, payer_reference_id)
  SELECT
    ('b9000000-' || lpad(row_number() OVER (ORDER BY ci.id)::text, 4, '0') || '-4000-8000-000000000001')::uuid,
    ci.id, ci.client_id, ci.provider_id, ci.insurance_id, current_date,
    'phone', 'Synthetic demo follow-up', 'Demo fixture only; no real payer contact occurred.',
    format('Synthetic Representative %s', lpad(row_number() OVER (ORDER BY ci.id)::text, 2, '0')),
    format('DEMO-REF-%s', lpad(row_number() OVER (ORDER BY ci.id)::text, 4, '0'))
  FROM public.client_insurances ci
  WHERE ci.client_id = clinic_id
    AND ci.id::text LIKE 'b5000000-%'
    AND NOT EXISTS (
      SELECT 1 FROM public.payer_followups f
      WHERE f.client_insurance_id = ci.id
        AND f.notes = 'Demo fixture only; no real payer contact occurred.'
    );

  RAISE NOTICE 'Seed complete for synthetic Clinic 1: 11 providers, 6 payors, 61 links, progress, placeholders, demo-only logs, notifications and follow-ups.';
END
$seed$;
