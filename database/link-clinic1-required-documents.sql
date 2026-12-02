-- Link Clinic 1's two existing required placeholders to synthetic providers.
-- Run in pgAdmin as postgres against phorzen_portal_local. This adds no rows
-- and creates no files; it only fixes the provider relation used by the portal.
DO $link_docs$
DECLARE
  linked_rows integer;
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'Clinic 1 document links are restricted to phorzen_portal_local.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.providers
    WHERE id = 'b3000000-0000-4000-8000-000000000001'::uuid
      AND client_id = 'a1000000-0000-4000-8000-000000000001'::uuid
  ) OR NOT EXISTS (
    SELECT 1 FROM public.providers
    WHERE id = 'b3000000-0000-4000-8000-000000000002'::uuid
      AND client_id = 'a1000000-0000-4000-8000-000000000001'::uuid
  ) THEN
    RAISE EXCEPTION 'Expected synthetic Clinic 1 providers 01 and 02 were not found.';
  END IF;

  UPDATE public.documents
  SET provider_id = CASE id
    WHEN 'b6000000-0000-4000-8000-000000000001'::uuid THEN 'b3000000-0000-4000-8000-000000000001'::uuid
    WHEN 'b6000000-0000-4000-8000-000000000002'::uuid THEN 'b3000000-0000-4000-8000-000000000002'::uuid
  END,
  status = 'Action Required',
  updated_at = now()
  WHERE client_id = 'a1000000-0000-4000-8000-000000000001'::uuid
    AND is_required = true
    AND id IN (
      'b6000000-0000-4000-8000-000000000001'::uuid,
      'b6000000-0000-4000-8000-000000000002'::uuid
    );

  GET DIAGNOSTICS linked_rows = ROW_COUNT;
  IF linked_rows <> 2 THEN
    RAISE EXCEPTION 'Expected to link 2 required documents; linked %.', linked_rows;
  END IF;
END
$link_docs$;

-- Expected result: 2 Clinic 1 providers need required documents; 4 docs total.
SELECT p.full_name AS provider, d.document_name, d.status, d.is_required
FROM public.documents d
JOIN public.providers p ON p.id = d.provider_id AND p.client_id = d.client_id
WHERE d.client_id = 'a1000000-0000-4000-8000-000000000001'::uuid
  AND d.is_required = true
ORDER BY p.full_name, d.document_name;
