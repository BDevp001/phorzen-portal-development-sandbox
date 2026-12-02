-- Synthetic local-only staff and dynamic supervisor fixture.
-- Run in phorzen_portal_local as postgres (or the database owner).
-- It creates no auth.users entry, external contact, delivery, or hosted data.
DO $seed$
DECLARE
  clinic_id CONSTANT uuid := 'a1000000-0000-4000-8000-000000000001';
  maya_id CONSTANT uuid := 'a2000000-0000-4000-8000-000000000001';
  jules_id uuid;
  jules_count integer;
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'This synthetic seed is restricted to phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=clinic_id AND role::text='client') THEN
    RAISE EXCEPTION 'Seed Clinic 1 before running the Maya staff seed.';
  END IF;

  -- The existing enum calls staff employees; local sign-in is still the fixture session.
  INSERT INTO public.profiles
    (id,user_id,full_name,company_name,role,setup_completed,email,password_set,working_hours)
  VALUES
    (maya_id,NULL,'Maya',NULL,'employee',true,'maya@synthetic.invalid',false,
     '{"timezone":"America/Chicago","days":{}}'::jsonb)
  ON CONFLICT (id) DO UPDATE SET
    full_name=EXCLUDED.full_name,role=EXCLUDED.role,email=EXCLUDED.email,setup_completed=true,password_set=false;

  -- Resolve the synthetic supervisor by its stable fixture identity. Its profile
  -- UUID is generated once and then discovered from the database on every seed.
  SELECT count(*)::int INTO jules_count FROM public.profiles
  WHERE lower(email)='jules@synthetic.invalid';
  IF jules_count>1 THEN RAISE EXCEPTION 'Duplicate synthetic supervisor identity.'; END IF;
  SELECT id INTO jules_id FROM public.profiles
  WHERE lower(email)='jules@synthetic.invalid' ORDER BY id LIMIT 1;
  IF jules_id IS NULL THEN jules_id:=gen_random_uuid(); END IF;
  INSERT INTO public.profiles
    (id,user_id,full_name,company_name,role,setup_completed,email,password_set,working_hours)
  VALUES
    (jules_id,NULL,'Jules',NULL,'supervisor',true,'jules@synthetic.invalid',false,
     '{"timezone":"America/Chicago","days":{}}'::jsonb)
  ON CONFLICT (id) DO UPDATE SET
    full_name=EXCLUDED.full_name,role=EXCLUDED.role,email=EXCLUDED.email,setup_completed=true,password_set=false;

  INSERT INTO public.client_staff_assignments(client_id,staff_id)
  VALUES (clinic_id,maya_id)
  ON CONFLICT (client_id,staff_id) DO NOTHING;
  INSERT INTO public.client_staff_assignments(client_id,staff_id)
  SELECT p.id,jules_id FROM public.profiles p
  WHERE p.role::text='client' AND lower(p.email) LIKE '%@synthetic.invalid'
  ON CONFLICT (client_id,staff_id) DO NOTHING;

  -- Limit local root visibility/write access to synthetic clients and staff.
  DROP POLICY IF EXISTS local_maya_profile_read ON public.profiles;
  DROP POLICY IF EXISTS local_synthetic_profiles_read ON public.profiles;
  CREATE POLICY local_synthetic_profiles_read ON public.profiles FOR SELECT TO root
    USING (role::text IN ('client','employee','supervisor','admin') AND lower(email) LIKE '%@synthetic.invalid');
  DROP POLICY IF EXISTS local_maya_assignment_scope ON public.client_staff_assignments;
  DROP POLICY IF EXISTS local_synthetic_assignment_scope ON public.client_staff_assignments;
  CREATE POLICY local_synthetic_assignment_scope ON public.client_staff_assignments FOR ALL TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s WHERE s.id=staff_id AND s.role::text IN ('employee','supervisor') AND lower(s.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s WHERE s.id=staff_id AND s.role::text IN ('employee','supervisor') AND lower(s.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_maya_work_item_scope ON public.work_items;
  DROP POLICY IF EXISTS local_synthetic_work_item_scope ON public.work_items;
  CREATE POLICY local_synthetic_work_item_scope ON public.work_items FOR ALL TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=work_items.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s WHERE s.id=work_items.assigned_staff_id AND s.role::text IN ('employee','supervisor') AND lower(s.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=work_items.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s WHERE s.id=work_items.assigned_staff_id AND s.role::text IN ('employee','supervisor') AND lower(s.email) LIKE '%@synthetic.invalid'));
  DROP POLICY IF EXISTS local_maya_activity_scope ON public.staff_activity_events;
  DROP POLICY IF EXISTS local_synthetic_activity_scope ON public.staff_activity_events;
  CREATE POLICY local_synthetic_activity_scope ON public.staff_activity_events FOR ALL TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s WHERE s.id=staff_id AND s.role::text IN ('employee','supervisor') AND lower(s.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s WHERE s.id=staff_id AND s.role::text IN ('employee','supervisor') AND lower(s.email) LIKE '%@synthetic.invalid'));

  -- Five relational work examples: two open, two waiting, one completed.
  -- Every row belongs to Clinic 1 and links to its existing provider/enrollment/document.
  INSERT INTO public.work_items
    (id,task_type,source_type,source_id,client_id,provider_id,client_insurance_id,assigned_staff_id,
     scheduled_date,hard_due_date,priority,status,generated_reason,completed_at)
  VALUES
    ('ba100000-0000-4000-8000-000000000001', 'document_followup','document','b6000000-0000-4000-8000-000000000001',clinic_id,'b3000000-0000-4000-8000-000000000001','b5000000-0001-4000-8000-000000000001',maya_id,current_date,current_date+2,3,'waiting','Synthetic local task: waiting for the requested Clinic 1 license file.',NULL),
    ('ba100000-0000-4000-8000-000000000002', 'enrollment_review','enrollment','b5000000-0002-4000-8000-000000000001',clinic_id,'b3000000-0000-4000-8000-000000000002','b5000000-0002-4000-8000-000000000001',maya_id,current_date,current_date+3,2,'open','Synthetic local task: check the linked payer enrollment record.',NULL),
    ('ba100000-0000-4000-8000-000000000003', 'document_followup','document','b6000000-0000-4000-8000-000000000002',clinic_id,'b3000000-0000-4000-8000-000000000002','b5000000-0002-4000-8000-000000000001',maya_id,current_date,current_date+5,2,'waiting','Synthetic local task: waiting for the requested W-9 document.',NULL),
    ('ba100000-0000-4000-8000-000000000004', 'enrollment_followup','enrollment','b5000000-0003-4000-8000-000000000001',clinic_id,'b3000000-0000-4000-8000-000000000003','b5000000-0003-4000-8000-000000000001',maya_id,current_date,current_date+7,1,'waiting','Synthetic local task: payer response is not yet recorded.',NULL),
    ('ba100000-0000-4000-8000-000000000005', 'enrollment_recorded','enrollment','b5000000-0004-4000-8000-000000000001',clinic_id,'b3000000-0000-4000-8000-000000000004','b5000000-0004-4000-8000-000000000001',maya_id,current_date-1,current_date-1,1,'completed','Synthetic local task: prior enrollment check recorded for demonstration.',now()-interval '1 day')
  ON CONFLICT (id) DO UPDATE SET
    client_id=EXCLUDED.client_id,provider_id=EXCLUDED.provider_id,client_insurance_id=EXCLUDED.client_insurance_id,
    assigned_staff_id=EXCLUDED.assigned_staff_id,status=EXCLUDED.status,generated_reason=EXCLUDED.generated_reason,
    completed_at=EXCLUDED.completed_at,updated_at=now();

  -- Turn the two existing synthetic sample uploads into linked review tasks.
  INSERT INTO public.work_items
    (id,task_type,source_type,source_id,client_id,provider_id,client_insurance_id,assigned_staff_id,
     scheduled_date,hard_due_date,priority,status,generated_reason)
  SELECT
    CASE d.document_name
      WHEN 'synthetic-test.txt' THEN 'ba100000-0000-4000-8000-000000000006'::uuid
      ELSE 'ba100000-0000-4000-8000-000000000007'::uuid
    END,
    'document_review','document',d.id,clinic_id,d.provider_id,ci.id,maya_id,
    current_date,current_date+2,3,'open',
    format('Synthetic local task: review %s uploaded for %s.',d.document_name,p.full_name)
  FROM public.documents d
  JOIN public.providers p ON p.id=d.provider_id AND p.client_id=d.client_id
  JOIN LATERAL (
    SELECT id FROM public.client_insurances ci
    WHERE ci.client_id=d.client_id AND ci.provider_id=d.provider_id
    ORDER BY ci.id LIMIT 1
  ) ci ON true
  WHERE d.client_id=clinic_id AND d.document_name IN ('synthetic-test.txt','synthetic-tov2.txt')
    AND d.status::text='Verification Pending' AND d.provider_id IS NOT NULL
  ON CONFLICT (id) DO UPDATE SET
    client_id=EXCLUDED.client_id,provider_id=EXCLUDED.provider_id,client_insurance_id=EXCLUDED.client_insurance_id,
    assigned_staff_id=EXCLUDED.assigned_staff_id,status='open',generated_reason=EXCLUDED.generated_reason,
    completed_at=NULL,updated_at=now();

  UPDATE public.support_tickets SET assigned_staff_id=maya_id,updated_at=now()
  WHERE client_id=clinic_id AND id='ba000000-0000-4000-8000-000000000001';

  INSERT INTO public.staff_activity_events
    (id,staff_id,client_id,provider_id,insurance_id,activity_type,occurred_at,source_type,source_id,verified,metadata)
  VALUES
    ('ba200000-0000-4000-8000-000000000001',maya_id,clinic_id,'b3000000-0000-4000-8000-000000000004',
     'b2000000-0000-4000-8000-000000000001','task.completed',now()-interval '1 day','work_item',
     'ba100000-0000-4000-8000-000000000005',false,
     '{"synthetic":true,"summary":"Synthetic enrollment task marked completed for local UI preview."}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  RAISE NOTICE 'Synthetic staff/supervisor seed complete: Jules profile ID resolved dynamically and assigned to all current synthetic clients; workspace data reads the live related records.';
END
$seed$;
