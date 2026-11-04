# Proposed private session lookup — review only, NOT APPLIED

Only Testing project ndwwafbngriretzxavkm. This is a reviewed-scope proposal, not a migration timestamp or an instruction to execute without owner approval. Confirm project/sentinel and actual Auth table column metadata, function absence, hook/trigger/outbound preflight and current grants first. Stop on disagreement. The parent owns the pending cloud approval and supported migration action.

The app runtime gets only EXECUTE on this private Boolean function, never direct Auth-table access. Signature verification occurs before setting transaction-local subject/session claims. A separate bounded auth pool runs fresh READ COMMITTED transactions; it neither uses an older state snapshot nor competes for a state transaction's held pool slot.

```sql
BEGIN;
CREATE FUNCTION portal_private.session_is_active(p_subject uuid, p_session uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(auth.uid() = p_subject, false)
    AND EXISTS (
      SELECT 1 FROM portal_private.environment_sentinel e
      WHERE e.environment_id = 'portal-v2-sandbox'
        AND e.project_ref = 'ndwwafbngriretzxavkm'
        AND e.vercel_project_id = 'prj_IMoiTumiITMhNnhcA0xYaNL1JtkY'
    )
    AND EXISTS (
      SELECT 1 FROM auth.sessions s
      JOIN auth.users u ON u.id = s.user_id
      WHERE s.id = p_session AND s.user_id = p_subject
        AND (s.not_after IS NULL OR s.not_after > statement_timestamp())
        AND u.deleted_at IS NULL
        AND (u.banned_until IS NULL OR u.banned_until <= statement_timestamp())
    );
$function$;
REVOKE ALL ON FUNCTION portal_private.session_is_active(uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION portal_private.session_is_active(uuid,uuid)
  TO portal_staging_runtime;
COMMIT;
```

No CREATE OR REPLACE, overwrite fallback, schema exposure, runtime Auth schema/table grant, login/role/password change, user creation, key read/rotation, bootstrap or trigger alteration is bundled. The function's definer must be the approved operator owner; locked search path and fully qualified references prevent object-name substitution. Public EXECUTE is revoked in the same transaction before anything commits.

This function reads Auth status only. It returns no token, email, profile, role, address or diagnostic text. Application actor/practice/ownership decisions continue to use the private verified binding and current accepted domain state. JWT user/app metadata never grants authority. Missing/deleted/banned/expired session or subject mismatch returns false. New SQL and server semantics still need actual Testing verification and independent review; mock tests do not establish those facts.
