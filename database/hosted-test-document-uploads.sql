-- Approved hosted TEST only. The runtime can save verified document metadata
-- through this function. Browser roles keep their existing table and bucket access.
BEGIN;

DO $target$
BEGIN
  IF current_user <> 'postgres' OR NOT EXISTS (
    SELECT 1 FROM portal_private.environment_sentinel
    WHERE environment_id = 'portal-v2-sandbox'
      AND project_ref = 'xfcbixkbsvemrykzzmcl'
      AND vercel_project_id = 'prj_FOm0TMi4hMP1EH7nVpSFeX3gHYzZ'
  ) THEN
    RAISE EXCEPTION 'Wrong database or operator for TEST document uploads';
  END IF;
END
$target$;

CREATE OR REPLACE FUNCTION portal_private.save_client_document(
  subject_id uuid, session_id uuid, document_id uuid, provider_id uuid,
  object_version uuid, uploaded_name text, upload_note text,
  required_document boolean, replace_existing boolean, expected_updated_at timestamptz
)
RETURNS TABLE (id uuid, document_name text, status text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $document$
DECLARE
  document_path text;
BEGIN
  PERFORM pg_catalog.set_config('request.jwt.claim.sub', subject_id::text, true);
  PERFORM pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', subject_id, 'session_id', session_id, 'role', 'authenticated')::text, true);
  IF NOT portal_private.session_is_active(subject_id, session_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = subject_id AND p.role::text = 'client'
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.providers p
      WHERE p.id = save_client_document.provider_id AND p.client_id = subject_id
    )
  THEN
    RAISE EXCEPTION 'Client document scope required' USING ERRCODE = '42501';
  END IF;

  IF document_id IS NULL OR object_version IS NULL
    OR uploaded_name IS NULL OR uploaded_name !~* '^.+\.(txt|pdf|png|jpe?g)$'
    OR uploaded_name ~ '[[:cntrl:]/]'
    OR pg_catalog.strpos(uploaded_name, pg_catalog.chr(92)) > 0
    OR pg_catalog.length(uploaded_name) > 160
    OR upload_note IS NULL OR pg_catalog.length(upload_note) > 1020
    OR required_document IS NULL OR replace_existing IS NULL
    OR (replace_existing AND NOT required_document)
  THEN
    RAISE EXCEPTION 'Invalid client document' USING ERRCODE = '22023';
  END IF;

  document_path := 'portal-v2-sandbox/' || subject_id || '/' || subject_id ||
    '/' || document_id || '/' || object_version;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = 'portal-staging-private' AND o.name = document_path
  ) THEN
    RAISE EXCEPTION 'Verified private file not found' USING ERRCODE = '22023';
  END IF;

  IF required_document THEN
    RETURN QUERY
    UPDATE public.documents d
    SET file_path = document_path, status = 'Verification Pending',
      staff_note = upload_note, updated_at = pg_catalog.clock_timestamp()
    WHERE d.id = document_id
      AND d.client_id = subject_id
      AND d.provider_id = save_client_document.provider_id
      AND d.is_required IS TRUE
      AND d.updated_at IS NOT DISTINCT FROM expected_updated_at
      AND (
        (replace_existing AND d.file_path IS NOT NULL AND d.status::text IN ('Approved', 'Verification Pending'))
        OR (NOT replace_existing AND d.file_path IS NULL AND d.status::text = 'Action Required')
      )
    RETURNING d.id, d.document_name, d.status::text;
  ELSE
    RETURN QUERY
    INSERT INTO public.documents AS d
      (id, client_id, provider_id, document_name, file_path, status, staff_note, is_required)
    VALUES (document_id, subject_id, provider_id, uploaded_name, document_path,
      'Verification Pending', upload_note, false)
    ON CONFLICT ON CONSTRAINT documents_pkey DO NOTHING
    RETURNING d.id, d.document_name, d.status::text;
  END IF;
END
$document$;

REVOKE ALL ON FUNCTION portal_private.save_client_document(
  uuid, uuid, uuid, uuid, uuid, text, text, boolean, boolean, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION portal_private.save_client_document(
  uuid, uuid, uuid, uuid, uuid, text, text, boolean, boolean, timestamptz
) TO portal_staging_runtime;

COMMIT;
