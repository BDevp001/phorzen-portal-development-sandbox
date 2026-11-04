# Protected validation deployment with real Auth testing deferred

Owner instruction Sentinel_c5e4fae713388191bccf385f72302a74 defers real account,
password-entry and login testing until the owner is at a computer. It does not
allow disabling or bypassing authentication. The password privacy hold remains
active until the parent confirms that no secret is visible. No browser, clipboard,
screenshot, cloud call, actual credential access, user creation, bootstrap or
hosted deployment occurred in this local preparation.

This isolated successor `phorzen-v2-deferred-auth-validation`, branch
`deferred-auth-validation-20261029`, preserves independently accepted RLS1 base
4dc8a7dadf0b0532729b50df171c2b7517d9e879. The only retained runtime module changed
is staging/health.mjs. New health code still needs bounded independent review;
accepted 4dc8a7d and all frozen artifacts remain unchanged.

## Deployment assessment: yes, for protected provider validation

The accepted runtime can initialize provider objects without a snapshot, account,
user binding or application session. It has no automatic migration/bootstrap or
mock-provider fallback. Missing state leaves health not ready and protected data
operations unavailable. The existing UI keeps its sign-in submit button disabled
while provider readiness is false. Authentication itself stays intact.

Therefore real Auth accounts and sign-in testing are no longer prerequisites for
a protected validation deployment of the real guarded application code. Such a
deployment can validate build/static routing, actual Vercel protection and read-only
provider connectivity. It must not be described as a fully functional portal,
completed login test, ready workflow or production-ready deployment.

No initial snapshot is inserted, no fake Auth UUIDs or private practice bindings
are invented, no unrelated existing Auth users are reused, and no authentication,
RLS, TLS, role privileges, storage privacy or deployment protection is weakened.
The existing runtime role still has no INSERT grant for bootstrap.

## Minimal diagnostic addition

Existing health discarded the database probe's safe distinction between an actual
connection with verified foundation but absent snapshot, and a connection failure.
The additive databaseValidation summary now copies only strict booleans (otherwise
null) and a closed set of fixed existing diagnostic codes (otherwise null). No
raw provider text, exception message, query, host/URI, username/password, key,
subject, session, binding or data payload is returned by this summary. The existing
fixed storageOrigin field is unchanged. No additional probe or query is performed.
Timeout/error retains unknown connection outcome rather than
inventing a failed/successful connection.

Health explicitly reports verificationScope=provider-readiness-only and
loginVerification=not-performed-by-health. It never certifies that a real login
was tested, even if provider readiness becomes true later. Actual real-login test
status is recorded externally as deferred-by-owner/pending, never passed.

Expected result only after actual hosted probes establish these facts:

```json
{
  "ready": false,
  "productionReady": false,
  "databaseValidation": {
    "connected": true,
    "foundationVerified": true,
    "code": "SYNTHETIC_SNAPSHOT_UNCONFIGURED"
  },
  "verificationScope": "provider-readiness-only",
  "loginVerification": "not-performed-by-health"
}
```

HTTP 503 is intentional while the snapshot is absent. This expected response is not
yet an observation from Vercel or the actual database. Database authentication,
permission or TLS failure produces a different fixed enum. No broader grant,
SET ROLE retry, plaintext error, credential reveal or TLS relaxation is used.

## Local evidence

Nine new tests use the actual hosted composition, Postgres provider/probe,
Auth/private-bucket metadata providers, protected handler and existing login form
with injected read-only SQL/Fetch transports. They create no user, JWT, session,
subject, binding, practice, snapshot or object. A public-only ephemeral JWK is
retained for the metadata probe; no real credential is used.

Tests cover empty-snapshot/provider status; absent-cookie and explicit synthetic
identity header denial across read/write/upload routes; wrong origin before
settings/provider construction; repeated read-only health and one release per
probe; unchanged disabled login UI; fixed authentication-failure enum; missing
configuration without fallback; strict field/code redaction; and timeout outcome.
No sign-in/token, user creation, object mutation or notification endpoint exists
in this assessment fixture, so any such call fails the test.

Full supplied regression, source safety/typecheck/build/syntax and all six retained
migration rehearsals are rerun. The three original RLS1 cases, five original HS1
cases and two original SUI5 cases are also rerun byte-identically, separately from
the supplied count. Evidence is in evidence/deferred-auth and the retained
staging-adapters/navigation verification reports.

The current official Vercel Node.js runtime documentation confirms the existing
root api/index.mjs native-ESM default fetch object format. No entrypoint rewrite,
new framework, dependency, runtime, credential or platform setting is introduced.
The documentation reference is recorded in the external assessment JSON. Actual
Vercel build, routing, TLS/provider and protection behavior remains unverified.

## Concrete next steps

1. Parent confirms that no secret/password is visible and releases the browser.
   Do not inspect the screen to discover this condition; wait for confirmation.
2. Complete bounded review of this health-only successor. Upload its immutable
   protected-validation artifact only to the existing new Vercel sandbox
   prj_IMoiTumiITMhNnhcA0xYaNL1JtkY, using the already configured Production
   Secret variables. Assigned host is explicitly project-2aje7.vercel.app;
   Testing project is ndwwafbngriretzxavkm. No Git push or alternate target.
3. Verify actual READY build/static/API routing and actual Vercel authentication
   coverage, then inspect only the read-only health summary. Treat the desired
   empty-snapshot response as a hypothesis until observed. Stop on provider or
   protection failure; keep fail-closed behavior and report the exact fixed code.
4. Leave real Auth account/password/login, session/revocation and authenticated
   client/staff/admin/upload/receipt tests pending. Do not create accounts, seed a
   snapshot, claim workflow success or route around the owner credential handoff.
   Resume those approved steps only when the owner returns/completes entry.

The already accepted 4dc8a7d artifact is likewise safe for this limited protected
validation phase; its older health output is less diagnostic. The new summary
removes that observability gap without changing authentication or readiness rules.
Neither candidate is being uploaded during the privacy hold.
