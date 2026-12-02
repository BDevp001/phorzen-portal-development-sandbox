-- Hosted-only admin updates and provider deletion.
-- Do not run on local PostgreSQL or any live project without an approved review.
-- New/delete practice are deliberately omitted: they must also provision/delete
-- the linked auth.users identity through Supabase Auth's protected admin API.
BEGIN;

CREATE OR REPLACE FUNCTION public.portal_admin_update_practice(p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_admin_id uuid;
  v_practice_id uuid;
  v_staff_id uuid;
  v_name text;
  v_contact text;
  v_email text;
  v_tax_id text;
  v_npi text;
BEGIN
  SELECT p.id INTO v_admin_id FROM public.profiles p
  WHERE p.user_id=(SELECT auth.uid()) AND p.role::text='admin';
  IF v_admin_id IS NULL THEN RAISE EXCEPTION 'ADMIN_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;

  v_practice_id := nullif(p_input->>'practiceId','')::uuid;
  v_staff_id := nullif(p_input->>'assignedStaffId','')::uuid;
  v_name := nullif(btrim(p_input->>'companyName'),'');
  v_contact := nullif(btrim(p_input->>'contactName'),'');
  v_email := lower(nullif(btrim(p_input->>'email'),''));
  v_tax_id := nullif(btrim(p_input->>'taxId'),'');
  v_npi := nullif(btrim(p_input->>'npiType2'),'');
  IF v_practice_id IS NULL OR v_staff_id IS NULL
     OR v_name IS NULL OR length(v_name)>160
     OR v_contact IS NULL OR length(v_contact)>120
     OR v_email IS NULL OR length(v_email)>254
     OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     OR coalesce(length(v_tax_id),0)>32
     OR (v_npi IS NOT NULL AND v_npi !~ '^[0-9]{10}$') THEN
    RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.profiles p WHERE p.id=v_practice_id AND p.role::text='client' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TENANT_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.profiles p WHERE p.id=v_staff_id AND p.role::text='employee';
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF_DIRECTORY_ENTRY_INVALID' USING ERRCODE='22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE lower(p.email)=v_email AND p.id<>v_practice_id) THEN
    RAISE EXCEPTION 'PRACTICE_EMAIL_ALREADY_EXISTS' USING ERRCODE='23505';
  END IF;

  UPDATE public.profiles SET full_name=v_contact,company_name=v_name,email=v_email,
    assigned_staff_id=v_staff_id,tax_id=v_tax_id,npi=v_npi
  WHERE id=v_practice_id AND role::text='client';
  DELETE FROM public.client_staff_assignments a
  USING public.profiles s
  WHERE a.staff_id=s.id AND s.role::text='employee' AND a.client_id=v_practice_id;
  INSERT INTO public.client_staff_assignments(client_id,staff_id,created_by)
  VALUES(v_practice_id,v_staff_id,v_admin_id)
  ON CONFLICT(client_id,staff_id) DO NOTHING;
  INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id)
  VALUES(v_admin_id,'practice.updated',v_practice_id,'practice',v_practice_id);
  RETURN jsonb_build_object('ok',true,'practiceId',v_practice_id,'name',v_name,'assignedStaffId',v_staff_id);
END
$function$;

CREATE OR REPLACE FUNCTION public.portal_admin_delete_provider(p_provider_id uuid,p_practice_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_admin_id uuid;
  v_name text;
  v_enrollment_ids uuid[];
  v_document_ids uuid[];
BEGIN
  SELECT p.id INTO v_admin_id FROM public.profiles p
  WHERE p.user_id=(SELECT auth.uid()) AND p.role::text='admin';
  IF v_admin_id IS NULL THEN RAISE EXCEPTION 'ADMIN_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_provider_id IS NULL OR p_practice_id IS NULL THEN
    RAISE EXCEPTION 'PROVIDER_INPUT_INVALID' USING ERRCODE='22023';
  END IF;
  SELECT p.full_name INTO v_name FROM public.providers p
  JOIN public.profiles c ON c.id=p.client_id AND c.role::text='client'
  WHERE p.id=p_provider_id AND p.client_id=p_practice_id FOR UPDATE OF p,c;
  IF v_name IS NULL THEN RAISE EXCEPTION 'PROVIDER_NOT_FOUND' USING ERRCODE='P0002'; END IF;

  SELECT coalesce(array_agg(e.id),ARRAY[]::uuid[]) INTO v_enrollment_ids
  FROM public.client_insurances e WHERE e.client_id=p_practice_id AND e.provider_id=p_provider_id;
  SELECT coalesce(array_agg(d.id),ARRAY[]::uuid[]) INTO v_document_ids
  FROM public.documents d WHERE d.client_id=p_practice_id AND d.provider_id=p_provider_id;
  DELETE FROM public.audit_logs a WHERE a.target_id=p_provider_id OR a.entity_id=p_provider_id
    OR a.target_id=ANY(v_enrollment_ids) OR a.entity_id=ANY(v_enrollment_ids)
    OR a.target_id=ANY(v_document_ids) OR a.entity_id=ANY(v_document_ids);
  DELETE FROM public.work_items WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.insurance_status_events WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.payer_followups WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.information_requests WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.code_requests WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.milestones WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.staff_activity_events WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.client_insurances WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.documents WHERE client_id=p_practice_id AND provider_id=p_provider_id;
  DELETE FROM public.providers WHERE id=p_provider_id AND client_id=p_practice_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROVIDER_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id)
  VALUES(v_admin_id,'provider.deleted',p_provider_id,'provider',p_provider_id);
  RETURN jsonb_build_object('ok',true,'practiceId',p_practice_id,'providerId',p_provider_id,'name',v_name);
END
$function$;

CREATE OR REPLACE FUNCTION public.portal_staff_review_document(p_document_id uuid,p_review_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid;
  v_role text;
  v_client_id uuid;
  v_provider_id uuid;
  v_name text;
  v_status text;
  v_path text;
  v_previous uuid;
BEGIN
  SELECT p.id,p.role::text INTO v_actor_id,v_role FROM public.profiles p
  WHERE p.user_id=(SELECT auth.uid()) AND p.role::text IN ('employee','supervisor','admin');
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'STAFF_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_document_id IS NULL OR p_review_id IS NULL THEN RAISE EXCEPTION 'LOCAL_INPUT_INVALID' USING ERRCODE='22023'; END IF;
  SELECT d.client_id,d.provider_id,d.document_name,d.status::text,d.file_path
    INTO v_client_id,v_provider_id,v_name,v_status,v_path
  FROM public.documents d
  WHERE d.id=p_document_id AND public.can_access_client(v_actor_id,d.client_id)
    AND (v_role<>'employee' OR EXISTS (
      SELECT 1 FROM public.client_staff_assignments a
      WHERE a.client_id=d.client_id AND a.staff_id=v_actor_id
    ))
  FOR UPDATE;
  IF v_client_id IS NULL THEN RAISE EXCEPTION 'STAFF_DOCUMENT_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  SELECT e.id INTO v_previous FROM public.staff_activity_events e
  WHERE e.id=p_review_id AND e.staff_id=v_actor_id AND e.client_id=v_client_id
    AND e.source_type='document' AND e.source_id=p_document_id AND e.activity_type='document.reviewed';
  IF v_previous IS NOT NULL THEN
    RETURN jsonb_build_object('ok',true,'documentId',p_document_id,'status',v_status,'replayed',true);
  END IF;
  IF v_status<>'Verification Pending' OR v_path IS NULL THEN
    RAISE EXCEPTION 'STAFF_DOCUMENT_NOT_REVIEWABLE' USING ERRCODE='23505';
  END IF;
  UPDATE public.documents SET status='Approved',updated_at=now()
  WHERE id=p_document_id AND client_id=v_client_id AND status::text='Verification Pending' AND file_path IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF_DOCUMENT_NOT_REVIEWABLE' USING ERRCODE='23505'; END IF;
  UPDATE public.work_items SET status='completed',completed_at=coalesce(completed_at,now()),updated_at=now()
  WHERE source_type='document' AND source_id=p_document_id AND client_id=v_client_id
    AND lower(coalesce(status,'')) NOT IN ('completed','complete','done','closed','approved');
  INSERT INTO public.staff_activity_events
    (id,staff_id,client_id,provider_id,activity_type,occurred_at,source_type,source_id,verified,metadata)
  VALUES(p_review_id,v_actor_id,v_client_id,v_provider_id,'document.reviewed',now(),'document',p_document_id,true,
    jsonb_build_object('decision','approved','summary',v_name||' approved.'));
  INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id)
  VALUES(v_actor_id,'document.approved',p_document_id,'document',p_document_id);
  RETURN jsonb_build_object('ok',true,'documentId',p_document_id,'status','Approved','replayed',false);
END
$function$;

REVOKE ALL ON FUNCTION public.portal_admin_update_practice(jsonb) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.portal_admin_delete_provider(uuid,uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.portal_staff_review_document(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.portal_admin_update_practice(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.portal_admin_delete_provider(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.portal_staff_review_document(uuid,uuid) TO authenticated;

-- These policies only expand admin access; existing staff/client scope remains intact.
DROP POLICY IF EXISTS portal_admin_update_practice ON public.profiles;
CREATE POLICY portal_admin_update_practice ON public.profiles FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'));
DROP POLICY IF EXISTS portal_admin_provider_update ON public.providers;
CREATE POLICY portal_admin_provider_update ON public.providers FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'));
GRANT UPDATE (full_name,company_name,email,assigned_staff_id,tax_id,npi)
  ON public.profiles TO authenticated;
GRANT UPDATE (full_name,npi,email) ON public.providers TO authenticated;

COMMIT;
