# Protected synthetic release packaging and hosted setup

This isolated successor `phorzen-v2-hosted-release`, branch
`hosted-release-20261029`, preserves independently accepted workflow base
`27e6536a862720e812c699c6a937910198d7f9f8`. The accepted runtime/domain/identity/UI
files are unchanged. Only local release tooling, tests, instructions and evidence
are added. No hosted deployment has been created by this checkpoint.

## Actual hosted work completed

Only Testing Supabase ndwwafbngriretzxavkm through Testing connector
link_6ae25dfb22f48191a967911fd7d7c5df, and new Vercel project
prj_IMoiTumiITMhNnhcA0xYaNL1JtkY under phorzen-s-projects/fahad were used.
Owner approval reference is Sentinel_d94519b98adc81918e2717363162ffd1.

- Applied the exact proposed private session function as migration 20261029134934.
  PostgreSQL verifies postgres ownership, STABLE Boolean SECURITY DEFINER,
  locked empty search_path, runtime EXECUTE, no PUBLIC/anon/authenticated EXECUTE
  and no runtime direct Auth-table access. Unknown sessions and mismatched subjects
  return false. The runtime metadata query succeeds. A SET LOCAL ROLE probe was
  denied with SQLSTATE 42501; no membership/grant was added and that action was not retried.
  Actual direct restricted LOGIN/TLS remains a hosted-server check.
- Created portal-staging-private through supported dashboard Storage controls.
  Connector readback confirms public=false, file_size_limit=20000, MIME exactly
  text/plain and zero objects. Existing buckets/files were untouched.
- Saved the existing Testing server and publishable keys as new Production Secret
  variables PORTAL_SUPABASE_SERVER_SECRET and PORTAL_SUPABASE_PUBLISHABLE_KEY in
  the exact new Vercel project. Metadata and success notices verify both saves.
  Existing PORTAL_DATABASE_URL remains a Production Secret. No new key, reveal,
  rotation, clipboard read, secret screenshot, credential log or source value.
  This is configuration verification, not actual DB/Auth/Storage authentication.
- Auth Hooks shows an empty Hooks list. Database Auth triggers/custom hook
  candidates are absent. Current JWT signing metadata is existing ECC P-256;
  no signing-key change is needed or made. Actual JWKS/provider fetch is pending.
- Parent independently verified the assigned origin host project-2aje7.vercel.app,
  exact new project and Standard Vercel Authentication protection. This hostname
  is used explicitly; it is never inferred from the renamed project slug or Host.
  Actual endpoint protection/routing must be verified after deployment.

Persistent records outside the source repo:
portal-staging-plan-20261028/HOSTED_SETUP_EXECUTION_20261029.json and
HOSTED_BROWSER_SETUP_MILESTONE_20261029.json. Legacy security advisories remain
unchanged; unrelated resources/cron/live portal were not modified.

## Owner credential handoff currently required

The supported Create new user form is open in Testing Auth Users. Only
portal-v2-client@synthetic.invalid is prefilled; password untouched; Auto confirm
user checked. The form explicitly states that no confirmation email is sent.
The owner must enter and submit the new passwords for all four accounts:

- portal-v2-client@synthetic.invalid
- portal-v2-maya@synthetic.invalid
- portal-v2-noah@synthetic.invalid
- portal-v2-admin@synthetic.invalid

Use Create new user, never Send invitation. Keep passwords private, outside chat,
source and logs. No browser/clipboard/screenshot inspection while the owner enters
credentials. The browser tool explicitly requires owner entry, confirmation and
submission for new authentication credentials. This is a required handoff, not a
new authorization request. No synthetic Auth account was created by the agent.
After owner completion, verify only the four new Auth UUIDs/confirmation metadata
through Testing, then build the existing synthetic bootstrap plan. Stop if the
snapshot row already exists; no overwrite or new runtime INSERT grant.

## Release tool

The ordinary buildArtifact/package-staging path remains guarded and inactive.
New staging/release-artifact.mjs supplies an explicit buildReleaseArtifact path:

- Requires exact source commit, recorded code-review reference, exact owner cloud
  approval, account/team/project/environment metadata, protected HTTPS Vercel
  origin and verification reference before creating an artifact.
- Validates through the accepted runtime configuration boundary without reading
  settings, constructing providers or making a request.
- Packages the existing closed runtime graph, then activates only the packaged
  server-owned target module. Source verified-target.mjs stays inactive.
- Rehashes modified files and adds explicit protected-synthetic-validation stage,
  defaultCompositionConfigured=true and hostedValidationPending=true. It keeps
  readyForPortalUse=false, credentialsIncluded=false and externalDelivery=false.
- Build checker binds source/activation metadata and verifies file hashes. Release
  verifier additionally matches the packaged target to its exact attestation.
  No secrets, fixture subjects/state, installed modules, Git metadata, schedules,
  aliases, environment values or cloud actions are included in the package.

Command after source is committed and a nonsecret reviewed attestation is ready:

```sh
node scripts/package-hosted-release.mjs /absolute/nonsecret-attestation.json /absolute/NEW-artifact-directory
```

This does not deploy. An active package is a protected provider-validation
candidate, not evidence of working hosted workflows or independent acceptance of
new release tooling. The first real deployment waits for the four owner-created
accounts, private synthetic object/bootstrap and exact provider configuration.
No 503-only placeholder is uploaded as a completed portal.

## Verification

699/699 supplied tests pass, including the overlapping 262-case staging subset
and 24 new release-packaging tests. Typecheck/build/source safety/syntax pass;
six retained eight-case migration rehearsals pass. Two unchanged SUI5 reviewer
cases pass separately. Reports: evidence/staging-adapters/verification.json,
evidence/navigation/verification.json, evidence/hosted-release/summary.json and
unchanged-sui5-reviewer.txt.

Tests cover activation only in packaged bytes, source preservation, origin,
identity/protection/approval/review/source mismatches, secret-shaped references,
no overwrite, inactive ordinary packaging, changed activation/source manifest,
changed runtime bytes, deterministic target construction and honest readiness.
All 71 retained runtime/contract/dependency files compared to accepted 27e6536 are
unchanged; frozen source remains clean and dependency lock identical. No remote.

After owner credentials: verify UUIDs, bootstrap only an absent snapshot, upload
and hash-check the exact synthetic historical object, build reviewed active
package for the protected assigned origin, upload only to the new Vercel project,
then verify actual DB/TLS/sentinel/grants/session/JWKS/bucket and browser workflows.
No cloud reset, live write, real data, purchase or new notification delivery.
