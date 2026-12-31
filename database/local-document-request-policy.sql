-- Run as postgres in phorzen_portal_local for synthetic testing.
BEGIN;

DO $local$
BEGIN
  IF current_database() <> 'phorzen_portal_local' OR current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Document request policy is restricted to the synthetic local database owner';
  END IF;
END
$local$;

DROP POLICY IF EXISTS local_synthetic_document_request_notification ON public.notifications;
CREATE POLICY local_synthetic_document_request_notification ON public.notifications
  FOR INSERT TO root WITH CHECK (
    type='document_request' AND title='Document requested' AND read IS FALSE
    AND EXISTS (
      SELECT 1 FROM public.documents d JOIN public.profiles c ON c.id=d.client_id
      WHERE c.id=notifications.user_id AND c.role::text='client'
        AND lower(c.email) LIKE '%@synthetic.invalid'
        AND d.status::text='Action Required' AND d.is_required AND d.file_path IS NULL
        AND notifications.link='#/client/documents?document=' || d.id
        AND notifications.message='Please upload ' || d.document_name || ' in Documents.'
    )
  );

GRANT INSERT (user_id,type,title,message,link,read) ON public.notifications TO root;

COMMIT;
