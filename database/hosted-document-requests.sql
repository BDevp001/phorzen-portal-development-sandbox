-- Apply only as part of a reviewed hosted release after hosted-profile-foundation.sql.
BEGIN;

CREATE OR REPLACE FUNCTION public.portal_staff_request_document(p_document_id uuid, p_practice_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_document public.documents%ROWTYPE;
  v_link text := '#/client/documents?document=' || p_document_id;
  v_inserted integer;
BEGIN
  IF v_actor_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id=v_actor_id AND p.user_id=v_actor_id
      AND p.role::text IN ('admin','employee','supervisor')
  ) THEN
    RAISE EXCEPTION 'STAFF_SCOPE_REQUIRED' USING ERRCODE='42501';
  END IF;

  SELECT d.* INTO v_document
  FROM public.documents d JOIN public.profiles c ON c.id=d.client_id
  WHERE d.id=p_document_id AND d.client_id=p_practice_id AND c.role::text='client'
    AND public.can_access_client(v_actor_id,d.client_id)
    AND EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id=v_actor_id AND (
        p.role::text='admin' OR EXISTS (
          SELECT 1 FROM public.client_staff_assignments a
          WHERE a.client_id=d.client_id AND a.staff_id=v_actor_id
        )
      )
    )
  FOR UPDATE OF d;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_DOCUMENT_NOT_FOUND' USING ERRCODE='P0002';
  END IF;
  IF v_document.status::text IS DISTINCT FROM 'Action Required'
    OR v_document.is_required IS DISTINCT FROM true OR v_document.file_path IS NOT NULL THEN
    RAISE EXCEPTION 'STAFF_DOCUMENT_NOT_REQUESTABLE' USING ERRCODE='23505';
  END IF;

  INSERT INTO public.notifications(user_id,type,title,message,link,read)
  SELECT p_practice_id,'document_request','Document requested',
    'Please upload ' || v_document.document_name || ' in Documents.',v_link,false
  WHERE NOT EXISTS (SELECT 1 FROM public.notifications
    WHERE user_id=p_practice_id AND type='document_request' AND link=v_link);
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN jsonb_build_object('documentId',p_document_id,'practiceId',p_practice_id,'replayed',v_inserted=0);
END
$function$;

REVOKE ALL ON FUNCTION public.portal_staff_request_document(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_staff_request_document(uuid,uuid) TO authenticated;

COMMIT;
