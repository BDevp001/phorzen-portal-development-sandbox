# Isolated staging adapter checkpoint

This document describes base adapter candidate c305873. This separate branch also
contains the newer [provider deadline hardening](PROVIDER_DEADLINE_HANDOFF.md),
whose final producer totals are 528 combined / 92 adapter tests. Base counts below
remain historical evidence rather than the current total.

Parent explicitly authorized local adapter implementation after the separate staging plan. This branch descends from accepted `efcbd2f246809990706ffe3fbaa085c3ef7e313b`; original source, accepted branch, domain policy, UI assets and local no-outbound entrypoint are preserved. New code has no remote, installed dependencies, credentials, environment reads, cloud calls or schema writes. The parent controls target reset/access/deployment separately. The owner's decision to discard unused old Control Hub data without backup is settled; do not re-ask it.

## Working adapter surfaces

- `api/index.mjs` exports a Vercel Node fetch entrypoint and explicit `createDeployment` factory. The checked-in default always returns 503/unconfirmed until reviewed providers/composition are installed. There is no listener, timer, seed, schema creation or fake-header fallback. This is not a ready deployment.
- `staging/config.mjs` checks synthetic-only staging, simulation, every disabled transport/job flag, exact server-owned verified target tuple, HTTPS staging origin and matching Supabase issuer/host. Protected live project `eytylcxdpdurkiulwfsw` and original Vercel project are always denied. Validation happens before provider factories run. A target sentinel is checked inside each DB transaction as a second guard.
- `staging/identity.mjs` uses Node crypto to verify RS256 or ES256 signatures against server-provided public JWKS, strict issuer/audience/expiry/session checks, and a mandatory authoritative session liveness provider. It rejects synthetic identity headers, token-supplied key URLs, anonymous/service-role tokens and caller actor selection. JWT metadata never grants application authority. Runtime binding and current domain authorization decide actor/tenant scope. A production composition should use the reviewed Supabase SDK/high-quality JWT verification integration, with key rotation/session revocation validation; no hosted Auth adapter is installed here. HS256/other algorithms fail closed.
- `staging/postgres-store.mjs` accepts a node-postgres-compatible pool interface. Commands use BEGIN, bounded transaction-local timeouts, sentinel verification, SELECT FOR UPDATE, parameterized JSONB revision update and COMMIT. State/audit/receipts/mock effects save in one snapshot. Read-only views/feed/recovery use repeatable-read committed snapshots. No process cache or PID lock grants authority. Matching command retries preserve existing domain receipt semantics; changed payload conflicts. Uncertain COMMIT returns unconfirmed and discards the connection; explicit recovery checks the same operation against durable state/current access.
- `staging/private-storage.mjs` persists one idempotent upload intent before requesting a short-lived non-overwriting private upload capability. Target/bucket/exact key/size/type/digest/validation must match. Provider I/O runs outside write locks and authority is rechecked after it. Object verification survives retries and failed metadata commits. It deliberately returns `documentReceived:false` and `domainFinalization:not-enabled`: uploaded bytes are **not yet** a domain document version or approval. This prevents fake milestone/notification/credit while the binary-domain finalizer remains a gate.
- `staging/handler.mjs` serves authenticated session/workspace/view/feedback/recovery/action-link reads and domain commands plus storage intent/verification endpoints. It checks exact origin, bounded JSON and current binding; errors contain fixed codes, never drafts/raw diagnostics. Direct synthetic upload and local clock/effect commands are disabled at this transport. Existing version review, payer, ownership and support commands use the accepted services.
- `staging/schema-contract.json` describes the private sentinel/snapshot interface. It is inert, contains no SQL and applies nothing. Snapshot payload includes accepted synthetic State, protected subject bindings and storage intents. It is a bounded parity bridge; the reviewed relational/legacy model remains necessary before sanitized/real imports.

## Verification

Final producer checkpoint: **515/515 combined assertions**, including **79 new adapter cases**, plus six retained 8-case migration rehearsals. Typecheck, build, source safety and adapter syntax checks passed. Full socket-bound retained tests ran through the supported approval path under an OS loopback-only network profile. This is producer evidence, not independent acceptance or real-provider validation. See `evidence/staging-adapters/verification.json` and `preservation.json`.

Run Node 22+:

```sh
node scripts/verify-staging.mjs
# Also runs the retained socket-bound local regression suite; requires loopback permission:
node scripts/verify-staging.mjs --full-regression
```

`tests/staging-adapters.test.mjs` has 79 cases at this checkpoint. It exercises signed tokens, signature/claim forgery, revocation/binding failures (including revocation while queued behind another writer), actor override, tenant/current ownership, private reads, config guards, 20 concurrent duplicate commands across two store instances, distinct concurrent writes, rollback at each persistence stage, post-COMMIT acknowledgement loss/restart, uncommitted feed/receipt isolation, parameterized input and storage integrity/retry/revocation races.

An authenticated in-process client/staff/admin journey starts from an existing persisted synthetic document, reviews it once, reads distinct client receipt/approval feedback, records actual payer submission once and transfers ownership without rewriting credit. The fixture does not pretend private binary ingestion is complete. Failed request save proves notices/effects/receipts/state all roll back.

`tests/helpers/staging-fixture.mjs` is explicitly test-only: ephemeral RSA key, signed fake subject/session, object provider and hand-written PostgreSQL protocol fixture with row-lock queue, committed snapshots, transaction rollback and post-commit failure injection. It executes no SQL server and proves adapter protocol/state behavior only. PostgreSQL binaries were not available on the command PATH. Do not claim PostgreSQL syntax, real isolation/TLS/pool behavior, RLS, actual SDK sessions/storage or hosted end-to-end acceptance from these tests.

No approved visual redesign is integrated. Existing harness/Back/Forward/J1 acknowledgement code is unchanged and covered by the retained regression tests. Staging bearer-session acquisition, removal of the harness identity selector and real browser integration still need implementation. Real data and all external delivery remain disabled.

## Exact remaining gates

1. Review this candidate independently. Preserve accepted efcbd2f and all regression evidence. No hosted acceptance or production claim.
2. Install a reviewed, pinned PostgreSQL driver/composition through the allowed package workflow; test against a disposable real PostgreSQL instance. Verify TLS certificate validation, transaction-pool compatibility, pool bounds/timeouts, conflict/restart and commit uncertainty using real server failures. No credentials are required for the current offline fixture and none were read.
3. Provision only the exact approved separate target's private schema/role/sentinel/synthetic state after explicit action approval. No automatic creation/seed fallback. Auth bindings are server-controlled, role/tenant ceilings; ownership/grants still come from the current domain. Staff eligible-practice scope must be defined consistently with whole-practice reassignment/urgent coverage, not stale historical memberships.
4. Supply reviewed target-bound Supabase Auth and Storage providers; verify issuer/JWKS rotation, authoritative session liveness, immutable/private upload policy and signed capability expiry. Configure no real invitation, OTP, email or external hooks. Current provider interfaces are dependency injection, not configured cloud clients or network isolation for arbitrary future provider code.
5. Implement binary-domain finalization linking verified immutable objects to exact accepted document versions/audit/receipt and feedback without fake synthetic bodies. Add recovery/approved-history/download tests. Until then the storage interface can stage/verify synthetic objects only; its success is not document receipt.
6. Wire authenticated browser session and approved visual presentation to these API contracts; preserve J1 draft/key retention, deduplication and navigation. Build reproducible static/function packaging and exact API routing. Default entrypoint remains unavailable until these gates are reviewed; no Vercel config, domain or environment is changed by this branch.
7. Resolve Vercel team 403 through normal team-access consent. Inspect exact Control Hub deployment/settings/linkage before replacing them. Follow the already authorized no-backup discard choice and named reset manifest; this branch performs no reset, Auth deletion, cron disabling or security changes.

The separate [staging plan](../../portal-staging-plan-20261028/STAGING_PLAN.md), [migration plan](../../portal-staging-plan-20261028/MIGRATION_PLAN.md) and [named reset manifest](../../portal-staging-plan-20261028/RESET_MANIFEST.json) retain the target/data boundaries. Official current Vercel Node runtime, Supabase JWT, connection pooling and Storage access documentation were checked during this work; provider integration must be revalidated against the exact installed versions when it is actually wired.
