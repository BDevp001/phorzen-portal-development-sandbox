-- Synthetic local-only administrator profile for the operations workspace.
-- Run after seed-clinic1.sql and seed-clinic1-staff.sql in phorzen_portal_local.
-- Does not create auth.users rows or credentials; the local fixture login remains local.
DO $seed$
DECLARE
  admin_id uuid;
  admin_count integer;
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'This synthetic seed is restricted to phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE role::text='client' AND lower(email)='clinic1@synthetic.invalid') THEN
    RAISE EXCEPTION 'Run seed-clinic1.sql before the admin seed.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE role::text='employee' AND lower(email)='maya@synthetic.invalid') THEN
    RAISE EXCEPTION 'Run seed-clinic1-staff.sql before the admin seed.';
  END IF;

  SELECT count(*)::int INTO admin_count FROM public.profiles WHERE lower(email)='admin@synthetic.invalid';
  IF admin_count > 1 THEN RAISE EXCEPTION 'Duplicate synthetic admin identity.'; END IF;
  SELECT id INTO admin_id FROM public.profiles WHERE lower(email)='admin@synthetic.invalid' LIMIT 1;
  IF admin_id IS NULL THEN admin_id:=gen_random_uuid(); END IF;
  INSERT INTO public.profiles
    (id,user_id,full_name,company_name,role,setup_completed,email,password_set,working_hours)
  VALUES
    (admin_id,NULL,'Robin',NULL,'admin',true,'admin@synthetic.invalid',false,
     '{"timezone":"America/Chicago","days":{}}'::jsonb)
  ON CONFLICT (id) DO UPDATE SET
    full_name=EXCLUDED.full_name,role=EXCLUDED.role,email=EXCLUDED.email,
    setup_completed=true,password_set=false;

  -- Keep the local root policy limited to synthetic profiles, while making the
  -- admin row visible to the relational admin adapter.
  DROP POLICY IF EXISTS local_synthetic_profiles_read ON public.profiles;
  CREATE POLICY local_synthetic_profiles_read ON public.profiles FOR SELECT TO root
    USING (role::text IN ('client','employee','supervisor','admin') AND lower(email) LIKE '%@synthetic.invalid');
  -- The local API still checks admin scope, unique synthetic email and linked
  -- record safety before applying these narrow practice-profile writes.
  DROP POLICY IF EXISTS local_synthetic_practice_insert ON public.profiles;
  CREATE POLICY local_synthetic_practice_insert ON public.profiles FOR INSERT TO root
    WITH CHECK (role::text='client' AND lower(email) LIKE '%@synthetic.invalid'
      AND user_id IS NULL AND password_set IS FALSE);
  DROP POLICY IF EXISTS local_synthetic_practice_update ON public.profiles;
  CREATE POLICY local_synthetic_practice_update ON public.profiles FOR UPDATE TO root
    USING (role::text='client' AND lower(email) LIKE '%@synthetic.invalid')
    WITH CHECK (role::text='client' AND lower(email) LIKE '%@synthetic.invalid');
  DROP POLICY IF EXISTS local_synthetic_practice_delete ON public.profiles;
  CREATE POLICY local_synthetic_practice_delete ON public.profiles FOR DELETE TO root
    USING (role::text='client' AND lower(email) LIKE '%@synthetic.invalid');

  DROP POLICY IF EXISTS local_synthetic_support_reassignment ON public.support_tickets;
  CREATE POLICY local_synthetic_support_reassignment ON public.support_tickets FOR UPDATE TO root
    USING (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'))
    WITH CHECK (EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles s WHERE s.id=assigned_staff_id AND s.role::text='employee' AND lower(s.email) LIKE '%@synthetic.invalid'));

  DROP POLICY IF EXISTS local_synthetic_admin_activity_insert ON public.staff_activity_events;
  CREATE POLICY local_synthetic_admin_activity_insert ON public.staff_activity_events FOR INSERT TO root
    WITH CHECK (EXISTS (SELECT 1 FROM public.profiles a WHERE a.id=staff_id AND a.role::text='admin' AND lower(a.email)='admin@synthetic.invalid')
      AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid'));

  RAISE NOTICE 'Synthetic admin profile ready; its generated ID is resolved dynamically by email.';
END
$seed$;
