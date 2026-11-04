# Provider deadline hardening — separate local candidate

This independent repository/branch extends frozen adapter candidate `c3058735099939ab36da9216cbc3bf58516e0c5d`; that candidate, accepted portal efcbd2f and the original portal remain untouched. The parent instructed continued local adapter work while Vercel target ambiguity/access is resolved. All reset execution is on hold. The owner already declined backup; no repeat backup question, reset, cron change or cloud configuration is part of this candidate.

## Change

`staging/bounded.mjs` bounds asynchronous provider calls and supplies an AbortSignal. Default local budgets are 2 seconds for DB connection, 6 seconds per DB query, 1 second for rollback, 2 seconds for Auth and 3 seconds for Storage. Server-owned overrides must be integer values from 1–10,000ms; no request/header sets budgets. These are code-level limits for this candidate, not an approved production SLA.

- Auth public-key and authoritative-session checks now time out/cancel without returning a principal. Initial request cancellation never invokes the provider and creates no unhandled rejection. The current-session check after acquiring the row lock is bounded as well.
- A DB connection arriving after timeout is discarded without beginning a transaction. Every query is bounded, including BEGIN and COMMIT; rollback has its own cleanup budget. Timed-out clients are destroyed. A COMMIT timeout remains **uncertain**, because a remote commit may already have happened: same-operation durable recovery is required. There is no automatic business retry.
- A hung upload-capability provider leaves the already saved upload intent pending. Retrying requests a capability for the same object intent. A late HEAD result cannot mark the object verified after timeout; explicit retry runs the normal checks. No Storage result becomes a domain receipt/approval/credit.
- `scripts/verify-staging.mjs` discovers all staging test files, so the new failure cases are included in both scoped and full verification.

Provider cancellation is best effort. A timeout is not evidence that a remote request was undone. Late replies cannot resume the timed-out caller; real providers must honor the signal where supported. Node-postgres connection acquisition has no signal in this interface, so late clients are explicitly discarded. Actual SQL cancellation, connection destruction, pool/TLS behavior and DB isolation still need a real-driver/server rehearsal. No PostgreSQL/SDK dependency was installed and no credentials were read.

Provider factories are still an explicitly trusted composition boundary and must construct lazy clients without unbounded external setup; this candidate bounds request-time I/O rather than claiming that arbitrary future factory code is isolated. The default deploy entrypoint remains 503/unconfigured. Real provider wiring, binary-domain finalization, browser session/visual integration and Vercel packaging remain the base handoff gates.

## Added verification

Final producer result: **528/528 combined tests**, including **92 adapter tests** (79 base + 13 deadline cases), and all six 8-case migration rehearsals. Typecheck, build, safety, syntax and full retained loopback HTTP regressions passed through the supported approval path with non-loopback network denied. Evidence: `evidence/staging-adapters/verification.json` and `preservation.json`. Independent review and real-provider validation remain open.

`tests/staging-provider-deadlines.test.mjs` adds 13 synthetic cases: provider timeout/late reply, pre-cancel/in-flight cancel, bad budgets, hung JWKS/session checks, liveness timeout after a writer lock, late connection cleanup, timed-out UPDATE with no COMMIT, COMMIT acknowledgement timeout with exact receipt recovery, hung rollback cleanup, capability retry and late object verification.

The initial run caught an unhandled rejected cancellation promise. The implementation was fixed and the exact failing case remains unchanged as regression coverage. Final test totals and source-preservation checks are in `evidence/staging-adapters`; these are producer results, not independent acceptance or hosted validation.

The named Control Hub reset manifest remains a separate local planning artifact with an active execution hold: user says Vercel may have two projects and the parent is resolving names. Existing connection identity/default team matches the intended account per parent; 403 is not proof of a wrong account, and its OAuth/RBAC/provider cause remains unknown. Do not retry the denied operation through another route, purchase a plan or request an Owner grant as a workaround.
