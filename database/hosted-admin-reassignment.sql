-- Owner-reviewed hosted change. Do not run against production as part of local work.
-- The function runs as the caller and remains subject to each table's RLS policies.
CREATE OR REPLACE FUNCTION public.admin_reassign_practice(
  p_practice_id uuid,
  p_new_staff_id uuid,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  admin_id uuid;
  previous_ids uuid[];
  assignments_changed integer := 0;
  work_changed integer := 0;
  tickets_changed integer := 0;
BEGIN
  SELECT p.id INTO admin_id
  FROM public.profiles p
  WHERE p.user_id = (SELECT auth.uid()) AND p.role::text = 'admin';
  IF admin_id IS NULL THEN RAISE EXCEPTION 'ADMIN_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_practice_id IS NULL OR p_new_staff_id IS NULL OR length(btrim(COALESCE(p_reason,''))) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'LOCAL_INPUT_INVALID' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.profiles p WHERE p.id=p_practice_id AND p.role::text='client' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TENANT_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.profiles p WHERE p.id=p_new_staff_id AND p.role::text='employee';
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF_DIRECTORY_ENTRY_INVALID' USING ERRCODE='22023'; END IF;

  SELECT COALESCE(array_agg(a.staff_id),ARRAY[]::uuid[]) INTO previous_ids
  FROM public.client_staff_assignments a
  JOIN public.profiles p ON p.id=a.staff_id AND p.role::text='employee'
  WHERE a.client_id=p_practice_id;

  DELETE FROM public.client_staff_assignments a USING public.profiles p
  WHERE a.staff_id=p.id AND p.role::text='employee' AND a.client_id=p_practice_id;
  GET DIAGNOSTICS assignments_changed = ROW_COUNT;
  INSERT INTO public.client_staff_assignments(client_id,staff_id)
  VALUES(p_practice_id,p_new_staff_id) ON CONFLICT(client_id,staff_id) DO NOTHING;

  UPDATE public.work_items
  SET assigned_staff_id=p_new_staff_id,updated_at=now()
  WHERE client_id=p_practice_id AND assigned_staff_id=ANY(previous_ids)
    AND status::text NOT IN ('completed','approved','rejected','cancelled','resolved');
  GET DIAGNOSTICS work_changed = ROW_COUNT;
  UPDATE public.support_tickets
  SET assigned_staff_id=p_new_staff_id,updated_at=now()
  WHERE client_id=p_practice_id AND assigned_staff_id=ANY(previous_ids)
    AND status::text NOT IN ('closed','resolved');
  GET DIAGNOSTICS tickets_changed = ROW_COUNT;

  INSERT INTO public.staff_activity_events
    (id,staff_id,client_id,activity_type,occurred_at,source_type,source_id,verified,metadata)
  VALUES(gen_random_uuid(),admin_id,p_practice_id,'practice.reassigned',now(),'practice',p_practice_id,false,
    jsonb_build_object('summary','Practice responsibility reassigned by an administrator.',
      'reason',btrim(p_reason),'previousStaffIds',to_jsonb(previous_ids),'newStaffId',p_new_staff_id));

  RETURN jsonb_build_object('ok',true,'practiceId',p_practice_id,'staffId',p_new_staff_id,
    'assignmentChanges',assignments_changed,'workItemsChanged',work_changed,'ticketsChanged',tickets_changed,
    'reasonRecorded',true);
END
$function$;

REVOKE ALL ON FUNCTION public.admin_reassign_practice(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reassign_practice(uuid,uuid,text) TO authenticated;

-- The invoker function needs admin-only write policies; it does not bypass RLS.
DROP POLICY IF EXISTS admin_reassign_assignments ON public.client_staff_assignments;
CREATE POLICY admin_reassign_assignments ON public.client_staff_assignments FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'));
DROP POLICY IF EXISTS admin_reassign_work_items ON public.work_items;
CREATE POLICY admin_reassign_work_items ON public.work_items FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'));
DROP POLICY IF EXISTS admin_reassign_support_tickets ON public.support_tickets;
CREATE POLICY admin_reassign_support_tickets ON public.support_tickets FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles a WHERE a.user_id=(SELECT auth.uid()) AND a.role::text='admin'));
DROP POLICY IF EXISTS admin_reassignment_activity ON public.staff_activity_events;
CREATE POLICY admin_reassignment_activity ON public.staff_activity_events FOR INSERT TO authenticated
  WITH CHECK (staff_id=(SELECT p.id FROM public.profiles p WHERE p.user_id=(SELECT auth.uid()) AND p.role::text='admin')
    AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=client_id AND c.role::text='client'));

GRANT SELECT, INSERT, DELETE ON public.client_staff_assignments TO authenticated;
GRANT UPDATE (assigned_staff_id,updated_at) ON public.work_items TO authenticated;
GRANT UPDATE (assigned_staff_id,updated_at) ON public.support_tickets TO authenticated;
GRANT INSERT (id,staff_id,client_id,activity_type,occurred_at,source_type,source_id,verified,metadata)
  ON public.staff_activity_events TO authenticated;
