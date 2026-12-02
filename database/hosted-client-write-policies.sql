-- Hosted-only policies and transaction function for the client provider form.
-- Review and apply only to the matching Supabase project; never run on local PostgreSQL.
BEGIN;

ALTER TABLE public.providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_state_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_insurances ENABLE ROW LEVEL SECURITY;

DO $policies$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='providers'
      AND policyname='Clients can add own providers'
  ) THEN
    CREATE POLICY "Clients can add own providers"
      ON public.providers FOR INSERT TO authenticated
      WITH CHECK (
        client_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1 FROM public.profiles c
          WHERE c.id = (SELECT auth.uid()) AND c.role::text = 'client'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='client_insurances'
      AND policyname='Clients can add own provider enrollments'
  ) THEN
    CREATE POLICY "Clients can add own provider enrollments"
      ON public.client_insurances FOR INSERT TO authenticated
      WITH CHECK (
        client_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1 FROM public.profiles c
          WHERE c.id = (SELECT auth.uid()) AND c.role::text = 'client'
        )
        AND EXISTS (
          SELECT 1 FROM public.providers p
          WHERE p.id = provider_id AND p.client_id = (SELECT auth.uid())
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='provider_state_licenses'
      AND policyname='Clients can view own provider licenses'
  ) THEN
    CREATE POLICY "Clients can view own provider licenses"
      ON public.provider_state_licenses FOR SELECT TO authenticated
      USING (EXISTS (
        SELECT 1 FROM public.providers p
        WHERE p.id = provider_id AND p.client_id = (SELECT auth.uid())
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='provider_state_licenses'
      AND policyname='Clients can add own provider licenses'
  ) THEN
    CREATE POLICY "Clients can add own provider licenses"
      ON public.provider_state_licenses FOR INSERT TO authenticated
      WITH CHECK (EXISTS (
        SELECT 1 FROM public.providers p
        WHERE p.id = provider_id AND p.client_id = (SELECT auth.uid())
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='provider_state_licenses'
      AND policyname='Staff can manage scoped provider licenses'
  ) THEN
    CREATE POLICY "Staff can manage scoped provider licenses"
      ON public.provider_state_licenses FOR ALL TO authenticated
      USING (EXISTS (
        SELECT 1 FROM public.providers p
        WHERE p.id = provider_id AND public.can_access_client((SELECT auth.uid()), p.client_id)
      ))
      WITH CHECK (EXISTS (
        SELECT 1 FROM public.providers p
        WHERE p.id = provider_id AND public.can_access_client((SELECT auth.uid()), p.client_id)
      ));
  END IF;
END
$policies$;

-- The invoker's JWT and RLS apply to every insert; the database transaction
-- prevents a failed license or payer row leaving a partial provider behind.
CREATE OR REPLACE FUNCTION public.portal_create_client_provider(p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_client_id uuid := auth.uid();
  v_provider_id uuid;
  v_name text;
  v_specialty text;
  v_npi text;
  v_tax_id text;
  v_email text;
  v_phone text;
  v_dob date;
  v_license_number text;
  v_specialty_name text;
  v_license jsonb;
  v_enrollment jsonb;
  v_state_id uuid;
  v_payer_id uuid;
  v_plan_id uuid;
  v_license_type text;
  v_item text;
  v_actual text[];
  v_expected text[];
  v_replayed boolean := false;
  v_existing public.providers%ROWTYPE;
BEGIN
  IF v_client_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_client_id AND p.role::text = 'client'
  ) THEN
    RAISE EXCEPTION 'CLIENT_SCOPE_REQUIRED' USING ERRCODE='42501';
  END IF;

  v_provider_id := (p_input->>'providerId')::uuid;
  v_name := nullif(btrim(p_input->>'fullName'), '');
  v_specialty := nullif(btrim(p_input->>'specialty'), '');
  v_npi := nullif(btrim(p_input->>'npi'), '');
  v_tax_id := nullif(btrim(p_input->>'taxId'), '');
  v_email := nullif(lower(btrim(p_input->>'email')), '');
  v_phone := nullif(btrim(p_input->>'phone'), '');
  v_dob := nullif(p_input->>'dateOfBirth', '')::date;
  v_license_number := nullif(btrim(p_input->>'licenseNumber'), '');

  IF v_provider_id IS NULL OR v_name IS NULL OR length(v_name) > 160
     OR v_specialty IS NULL OR length(v_specialty) > 120
     OR (v_npi IS NOT NULL AND v_npi !~ '^[0-9]{10}$')
     OR (v_email IS NOT NULL AND v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN
    RAISE EXCEPTION 'CLIENT_PROVIDER_INPUT_INVALID' USING ERRCODE='22023';
  END IF;
  IF jsonb_typeof(coalesce(p_input->'licenses', '[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_input->'enrollments', '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'CLIENT_PROVIDER_INPUT_INVALID' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(coalesce(p_input->'licenses', '[]'::jsonb)) > 20
     OR jsonb_array_length(coalesce(p_input->'enrollments', '[]'::jsonb)) > 50 THEN
    RAISE EXCEPTION 'CLIENT_PROVIDER_INPUT_INVALID' USING ERRCODE='22023';
  END IF;

  SELECT s.name INTO v_specialty_name
  FROM public.specialties s WHERE lower(s.name) = lower(v_specialty);
  IF v_specialty_name IS NULL THEN
    RAISE EXCEPTION 'CLIENT_PROVIDER_RELATION_INVALID' USING ERRCODE='23503';
  END IF;

  SELECT p.* INTO v_existing FROM public.providers p
  WHERE p.id = v_provider_id AND p.client_id = v_client_id;
  IF FOUND THEN
    IF v_existing.full_name IS DISTINCT FROM v_name
       OR v_existing.npi IS DISTINCT FROM v_npi
       OR v_existing.tax_id IS DISTINCT FROM v_tax_id
       OR v_existing.specialty IS DISTINCT FROM v_specialty_name
       OR v_existing.email IS DISTINCT FROM v_email
       OR v_existing.phone IS DISTINCT FROM v_phone
       OR v_existing.dob IS DISTINCT FROM v_dob
       OR v_existing.license_number IS DISTINCT FROM v_license_number THEN
      RAISE EXCEPTION 'CLIENT_PROVIDER_WRITE_CONFLICT' USING ERRCODE='23505';
    END IF;
    v_replayed := true;
  ELSE
    INSERT INTO public.providers(id,client_id,full_name,npi,tax_id,specialty,email,phone,dob,license_number)
    VALUES (v_provider_id,v_client_id,v_name,v_npi,v_tax_id,v_specialty_name,v_email,v_phone,v_dob,v_license_number);
  END IF;

  IF v_replayed THEN
    SELECT coalesce(array_agg(
      l.state_id::text || '|' || l.license_type || '|' || l.license_number || '|' || coalesce(l.license_expiry::text,'')
      ORDER BY l.state_id::text, l.license_type, l.license_number
    ), ARRAY[]::text[]) INTO v_actual
    FROM public.provider_state_licenses l WHERE l.provider_id=v_provider_id;
    SELECT coalesce(array_agg(
      (x.value->>'stateId') || '|' || (x.value->>'licenseType') || '|' || (x.value->>'licenseNumber') || '|' || coalesce(x.value->>'expiryDate','')
      ORDER BY x.value->>'stateId', x.value->>'licenseType', x.value->>'licenseNumber'
    ), ARRAY[]::text[]) INTO v_expected
    FROM jsonb_array_elements(coalesce(p_input->'licenses','[]'::jsonb)) x(value);
    IF v_actual IS DISTINCT FROM v_expected THEN
      RAISE EXCEPTION 'CLIENT_PROVIDER_WRITE_CONFLICT' USING ERRCODE='23505';
    END IF;

    SELECT coalesce(array_agg(
      e.insurance_id::text || '|' || e.plan_id::text || '|' || e.state_id::text
      ORDER BY e.insurance_id::text, e.plan_id::text, e.state_id::text
    ), ARRAY[]::text[]) INTO v_actual
    FROM public.client_insurances e
    WHERE e.client_id=v_client_id AND e.provider_id=v_provider_id;
    SELECT coalesce(array_agg(
      (x.value->>'payerId') || '|' || (x.value->>'planId') || '|' || (x.value->>'stateId')
      ORDER BY x.value->>'payerId', x.value->>'planId', x.value->>'stateId'
    ), ARRAY[]::text[]) INTO v_expected
    FROM jsonb_array_elements(coalesce(p_input->'enrollments','[]'::jsonb)) x(value);
    IF v_actual IS DISTINCT FROM v_expected THEN
      RAISE EXCEPTION 'CLIENT_PROVIDER_WRITE_CONFLICT' USING ERRCODE='23505';
    END IF;
  END IF;

  FOR v_license IN SELECT value FROM jsonb_array_elements(coalesce(p_input->'licenses','[]'::jsonb))
  LOOP
    v_state_id := (v_license->>'stateId')::uuid;
    v_license_type := nullif(btrim(v_license->>'licenseType'), '');
    v_item := nullif(btrim(v_license->>'licenseNumber'), '');
    IF v_state_id IS NULL OR v_license_type IS NULL OR v_item IS NULL OR length(v_item) > 80
       OR NOT EXISTS (SELECT 1 FROM public.states s WHERE s.id=v_state_id)
       OR NOT EXISTS (SELECT 1 FROM public.licenses l WHERE lower(l.name)=lower(v_license_type)) THEN
      RAISE EXCEPTION 'CLIENT_PROVIDER_RELATION_INVALID' USING ERRCODE='23503';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.provider_state_licenses l
      WHERE l.provider_id=v_provider_id AND l.state_id=v_state_id
        AND l.license_type=v_license_type AND l.license_number=v_item
    ) THEN
      INSERT INTO public.provider_state_licenses(provider_id,state_id,license_number,license_type,license_expiry,status)
      VALUES (v_provider_id,v_state_id,v_item,v_license_type,nullif(v_license->>'expiryDate','')::date,'Active');
    END IF;
  END LOOP;

  FOR v_enrollment IN SELECT value FROM jsonb_array_elements(coalesce(p_input->'enrollments','[]'::jsonb))
  LOOP
    v_payer_id := (v_enrollment->>'payerId')::uuid;
    v_plan_id := (v_enrollment->>'planId')::uuid;
    v_state_id := (v_enrollment->>'stateId')::uuid;
    IF NOT EXISTS (
      SELECT 1 FROM public.insurance_plans p
      WHERE p.id=v_plan_id AND p.payer_id=v_payer_id AND p.state_id=v_state_id
    ) THEN
      RAISE EXCEPTION 'CLIENT_PROVIDER_RELATION_INVALID' USING ERRCODE='23503';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.client_insurances e
      WHERE e.client_id=v_client_id AND e.provider_id=v_provider_id
        AND e.insurance_id=v_payer_id AND e.plan_id=v_plan_id
    ) THEN
      INSERT INTO public.client_insurances(client_id,insurance_id,plan_id,state_id,provider_id,status)
      VALUES (v_client_id,v_payer_id,v_plan_id,v_state_id,v_provider_id,'Pending');
    END IF;
  END LOOP;

  RETURN jsonb_build_object('providerId',v_provider_id,'replayed',v_replayed);
END
$function$;

REVOKE ALL ON FUNCTION public.portal_create_client_provider(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_create_client_provider(jsonb) TO authenticated;
COMMIT;
