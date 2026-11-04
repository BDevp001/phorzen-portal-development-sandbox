# Combined R15 presentation and authenticated staging service candidate

Current isolated work addresses SUI5 after independent HOLD of 2c4363a.
See [response ownership remediation](STAGING_UI_OWNERSHIP_HANDOFF.md) for
587-test current producer evidence and the separate pending browser gate.
Earlier 18 browser groups are historical, not rerun for this candidate.

The original 0e7f430 candidate received an independent HOLD for SUI1–SUI4.
This isolated remediation version fixes those four defects; see
[the remediation handoff](STAGING_UI_REMEDIATION_HANDOFF.md) for current producer
verification (565 tests / 18 browser groups). Counts below describe the prior
checkpoint. Independent re-review remains required; hosted gates are unchanged.

This independent branch builds on package candidate 8cb16584db17696cf405cea4b926e72ec8604110 and accepted local backend efcbd2f246809990706ffe3fbaa085c3ef7e313b. It supersedes the old adapter handoff's *local* UI/session and synthetic-text-finalization gaps. It does not supersede real-provider or hosted acceptance gates. No cloud calls, credential reads, cloud writes, data reset or hosted deployment occurred during this integration.

## Working combined local application

The R15 exported presentation supplies 18 byte-identical styles/font/material assets. The reported source Site commit is 8199ee610d999b79a4f897bdbd0aa97762e98ae6; the export itself is not a Git checkout. Its demo business JavaScript, data, identity selector and browser-local persistence were not copied. `web/r15-provenance.json` records all 39 source file hashes and the 18 reused asset hashes. The new renderer projects authoritative service responses and keeps accepted domain/services unchanged.

- Client email/password sign-in obtains a provider-signed token, verifies signature, issuer, audience, expiry, authoritative session and server-owned actor/tenant binding. The server uses a Secure, HttpOnly, SameSite=Strict host cookie. No access token appears in JSON or browser storage. Current identity/scope is rechecked on each read/write and after external I/O.
- An actual synthetic text File goes through durable private upload intent, exact immutable object capability, saved bytes/hash inspection, then one atomic accepted domain document version/audit/receipt. Staff inspects those actual bytes and approves the exact version. Receipt and approval remain separate events and client feedback. Staff-on-behalf uses the same gate.
- Payer first submission, client-safe history, scoped prerequisites, support conversations and admin whole-practice responsibility transfer invoke accepted services. Transfer revokes former owner access while preserving historical credit.
- The client gauge counts approved requirements; submitted/confirmed/active payer milestones use distinct accepted lifecycle evidence. Provider groups use authoritative IDs, never matching names. Unknown provider scope remains explicit.
- Back/Forward restores selected screen/context. Pending command keys survive uncertain responses. Lost upload acknowledgement or malformed finalization response retains the same intent/key and requires exact receipt confirmation; retries create no second version/event/credit. Passwords, tokens and file content are never saved in browser recovery state.
- Hosted health truthfully returns unconfigured dependencies and disables sign-in until reviewed providers exist. Local mock health explicitly reports offline-fixture and never production readiness. UI has no fake identity fallback.

## Verification

`evidence/staging-adapters/verification.json`: **555/555 unique supplied tests**, including **119 staging tests**, typecheck/build/source safety, syntax and six retained 8-case migration rehearsals. Counts overlap; do not add 119 to 555.

`evidence/staging-ui/browser.json`: **13/13 actual browser workflow groups** passed through clean headless Chrome against disposable numeric-loopback listeners under OS nonlocal-network denial. Covers signed login, actual file bytes, staff inspection/approval, distinct feedback, reload, payer submission, Back/Forward, support, whole-practice transfer and old-staff revocation, mobile/desktop overflow, logout, lost upload reply and malformed finalization acknowledgement recovery. Screenshots: `client-phone.png`, `admin-desktop.png`; visually inspected. This is producer verification, not independent acceptance.

`evidence/staging-ui/preservation.json`: **98/98** original/accepted source, status/HEAD, frozen R15/copied asset and isolated Git checks. No remote or shared worktree. Original portal and billing port 4198 untouched.

The initial ordinary sandbox full run reached the 12 retained socket cases and received OS `listen EPERM 127.0.0.1`. The standard explicit escalation then ran the identical suite with a loopback-only OS sandbox and passed all cases. No denial was bypassed.

Run with the bundled Node runtime (24.19 here):

```sh
node scripts/verify-staging.mjs --full-regression
node scripts/staging-ui-browser.mjs
```

Both socket commands require the normal local listener approval path. Browser runner creates/closes its own transient ports, objects, state and clean profile. `testing-local/fixture-app.mjs` is test-only and excluded from artifacts. Its cookie translation and HTTPS semantic facade exist solely on numeric loopback; deploy code retains HTTPS/Secure checks.

## Deploy artifact and exact remaining implementation

The credential-free source upload package includes the UI and closed runtime import graph, API rewrite, Node 24 engine, hash checker and target-only manifest. It excludes fixtures, identities, state, environment files, credentials, provenance absolute paths, tests, tools and source Git metadata. `readyForPortalUse` and `providersInstalled` remain false. This package must not be represented or uploaded as an operational hosted portal while these gates remain:

1. Install a reviewed pinned PostgreSQL driver and real provider composition in `api/index.mjs`; current default is deliberately 503. Test the actual server/TLS/pooler and transaction/COMMIT uncertainty. The protocol fixture is not a PostgreSQL server.
2. Complete owner-protected password entry for existing `portal_staging_runtime` in Testing project ndwwafbngriretzxavkm and server-only PORTAL_DATABASE_URL in Vercel project prj_IMoiTumiITMhNnhcA0xYaNL1JtkY. LOGIN is already enabled, privileges unchanged, last passwordConfigured check false. Do not use the displayed postgres/admin URI as runtime credential. No new credential was entered here.
3. Implement target-bound Supabase Auth sign-in/out/JWKS and **authoritative session liveness**, not JWT/getUser-only optimism. Configure a bounded set of synthetic client/staff/admin identities and protected binding records. No invitation/email delivery. Auth account/security changes and any narrowly scoped session lookup require their own reviewed approval.
4. Implement private Storage provider create/read/HEAD, verify immutability/type/hash and narrow signed capability expiry. Proposed bucket portal-staging-private, private, synthetic text only <=20KB. No new public/anonymous access policy or broad runtime Auth/Storage grant is authorized. Bucket/policies and server-only service credential setup require separate explicit approval. The current static CSP is self-only; enabling exact verified Testing Storage origin is a reviewed deployment integration step, not a blanket CSP relaxation.
5. Privileged synthetic snapshot bootstrap is separate from runtime writes (runtime has no INSERT). No automatic seed fallback, schema creation or caller-owned tenant/role claim. Retest hosted browser to API to database/private object and receipt recovery after real providers are connected.

Only canonical text beginning SYNTHETIC, filename synthetic-*.txt, byte-stable UTF-8 with no trimming, is finalized here. Real PDFs/images/PHI are disabled. General binary-domain migration is a later explicit gate. No emails, push, SMS, payments, webhooks, payer contacts or scheduled jobs are enabled.

R15 is integrated as a functional presentation contract, not a claim of final visual approval. Existing five unresolved policy decisions stay unimplemented. Hosted reset, old Control Hub cron/data removal and any external deployment remain separately controlled by the parent.
