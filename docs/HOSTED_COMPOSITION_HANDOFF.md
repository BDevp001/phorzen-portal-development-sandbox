# Hosted database composition checkpoint

This records the historical35be006 driver checkpoint. The current isolated
Auth/private-file/broker/runtime integration is documented in
[HOSTED_SERVICES_HANDOFF.md](HOSTED_SERVICES_HANDOFF.md); counts and code gaps
below remain the earlier checkpoint record.

Separate `phorzen-v2-hosted-composition`, branch `hosted-composition-20261029`, descends from frozen026575d2687b580d4f15fe52edcd8a915882c272. All accepted UI/SUI5 response ownership, domain services and existing staging identity/storage/transaction contracts remain unchanged. This is a new producer candidate requiring review, not hosted readiness.

## Implemented and verified locally

- Official **pg8.23.1**, exact direct version and integrity-pinned lockfile, installed with lifecycle scripts disabled, empty npm configuration and registry.npmjs.org only. Fourteen dependency packages. No package source from an unfamiliar registry, credential/config file, libpq dependency or global installation. `evidence/hosted-composition/dependency.json`.
- `staging-hosted/pg-provider.mjs` creates the real driver pool. It only accepts the exact browser-verified shared-pooler host aws-0-us-west-1.pooler.supabase.com:6543, database postgres and custom-role username portal_staging_runtime.ndwwafbngriretzxavkm. Protected LIVE ref, admin user, other host/project/port/database and unreviewed URI options fail before constructing a pool. Reserved credential characters decode once. The raw URI is never passed onward to pg; TLS always requires certificate/hostname verification, so URI sslmode options cannot replace it. Driver connection TLS must also report encrypted+authorized.
- Bounded connections/queries, late-client disposal and parameterized unnamed queries support the existing transaction-pool interface. Safe bigint revision strings become exact JavaScript integers; unsafe precision remains rejected by the accepted store/readiness validation. This closes a real-driver compatibility gap that the synthetic protocol fixture could not reveal.
- The read-only probe checks exact environment/project/Vercel sentinel, current restricted role/no memberships, schema/column grants, no destructive grants, table RLS and synthetic snapshot metadata. An authenticated connection with an empty snapshot reports foundationVerified=true but ready=false. It never creates a row, seeds, alters privileges or retries a failed business action. Fixed diagnostic codes distinguish authentication, TLS, permissions, target, timeout and unconfigured state without raw driver messages/URLs/passwords.
- `staging-hosted/preflight.mjs` accepts an explicit server-setting reader and verified Vercel project identity. Wrong project is rejected before reading the named variable. It reads only PORTAL_DATABASE_URL in a future deployed caller and closes its pool. This task did not call it with a real setting/credential.
- `api/index.mjs` exports the inert preflight factory. **Default API remains unavailable503** until the full reviewed provider composition and verified application origin are installed. A saved environment variable does not automatically activate a connection or turn on authentication/storage.
- Packaging recognizes only the reviewed pg import at its exact provider file and exact pinned/official-integrity lock. Artifact package includes the dependency lock and uses `npm ci --ignore-scripts --no-audit --no-fund`; no installed modules, credentials or local fixtures are included. Default readyForPortalUse/providersInstalled stay false. The databaseDriver manifest field describes the included locked driver separately.

## Verification

**602/602 supplied tests**, including **165 staging subset** (overlapping), typecheck/build/source safety/syntax, and six retained8-case migration rehearsals. Fifteen new cases cover target/role/TLS/URI restrictions, read-only probe, missing state, least privilege, safe bigint precision, driver failure redaction, timeout disposal, project-before-secret gating, cleanup and real-source dependency packaging. `evidence/staging-adapters/verification.json`, nested `evidence/navigation/verification.json`.

The two unchanged SUI5 reviewer reproductions pass separately in `evidence/hosted-composition/unchanged-sui5-reviewer.txt`. They are not silently added to the supplied total. Full socket tests used normal explicit approval under OS denial of nonlocal network. No browser or browser role sign-in occurred.

**107/107 preservation/supply-source checks**: original and accepted baseline, frozen0e7f430/2c4363a/026575d HEADs and clean trees, all39 frozen R15 hashes,18 copied assets, unchanged accepted UI/domain/identity/store/storage, no remote, pinned driver integrity and no lifecycle install scripts. `evidence/hosted-composition/preservation.json`.

The provider query tests inject fake protocol responses. They establish local driver/composition behavior only: **no actual PostgreSQL connection, TLS handshake, query execution or server privilege test occurred**. Actual database readiness is still unverified. No hosted Auth/Storage or real data was accessed.

## Current target/access facts

Only Testing Supabase ndwwafbngriretzxavkm and new Vercel prj_IMoiTumiITMhNnhcA0xYaNL1JtkY are targets. LIVE eytylcxdpdurkiulwfsw and all existing Vercel projects remain protected. Latest parent metadata reports runtime-role password-present=true and LOGIN=true. Hidden Vercel variable save is owner-reported; setup worker cannot finish metadata verification while Mac is locked. No value was read here. Manual unlock/browser ownership release is pending; do not bypass lock or take the browser.

Parent has now relayed owner permission for synthetic staff/admin browser QA sign-ins. That supersedes the earlier authorization gap for those fixture actions; current practical browser gate is Mac unlock/privacy/worker release. Historical browser evidence remains historical, not a run of this provider candidate.

## Concrete next steps and remaining owner-only scope

1. Setup worker verifies new-project variable name/environment metadata after manual unlock. No repeated database password or mock-role approval question. Verify exact canonical/preview origin and project/deployment protection metadata before wiring runtime composition.
2. Use this read-only preflight through the approved private runtime only after target/context verification to prove restricted-role TLS/login/sentinel/grants. Never infer connection readiness from variable save. The default API has deliberately not been changed into a diagnostic/placeholder deployment presented as a working portal.
3. The named Auth/private-file setup is a separate privileged scope: synthetic client/staff/admin Auth users without invitations; one private least-privilege session-liveness function; explicit private synthetic bindings/bootstrap; private text-only20KB bucket; existing target's server-only provider configuration. Exact proposed scope/prompt is [NEXT_AUTH_STORAGE_APPROVAL.md](../../portal-staging-plan-20261028/NEXT_AUTH_STORAGE_APPROVAL.md). No new grant, credential, user, bucket, bootstrap or signing-key change has been approved/applied by this task.
4. Implement/wire real Auth/JWKS sign-in/out plus authoritative session liveness and private Storage byte/hash/immutable upload provider. These remain **implementation gaps**, not completed by a credential save or by this driver. Session revalidation must reuse the current transaction client or otherwise avoid pool starvation. Verify signing-algorithm/JWKS and Auth-session column metadata before choosing the exact private function/SQL. Do not weaken the current JWT/role binding checks.
5. Supabase native signed upload URLs are documented as valid for **two hours**, while the current accepted capability contract is **120seconds**. Do not fake a120second expiry field. A server-mediated120second capability keeping native URLs server-side needs code/tests, or an explicit reviewed security-contract change. No bucket permission alone resolves this mismatch. Real binary/PDF uploads remain disabled.
6. Apply only explicitly approved configurations and synthetic bootstrap, then complete protected browser→API→database/object workflows, receipt recovery and independent review. Only then install the functional portal in the private new sandbox. Existing data/cron/Auth/Storage and original portal remain untouched.

No secret retrieval/reveal, cloud write, production connection, migration/reset, new privilege, purchase, public-access change, notification, email/SMS/push, webhook/payer activity or deployment occurred. The only nonlocal requests in this task were official documentation and public npm package retrieval through supported approval.
