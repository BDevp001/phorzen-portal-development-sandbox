# SUI5 asynchronous operation ownership remediation

This new independent directory `phorzen-v2-staging-ui-ownership`, branch `staging-ui-response-ownership-20261028`, descends from frozen candidate 2c4363a1c4d6473426ebf9e660bef945f55a0977. It is ready for independent code re-review; combined UI acceptance remains on hold. No hosted/production readiness is asserted.

## Fixed behavior

Each pending save, recovery, upload preparation and retry captures the initiating signed-session object, actor, practice, view generation, authentication epoch, exact pending object/key and serialized operation snapshot. Every asynchronous continuation verifies that captured ownership before attaching an intent, persisting or clearing pending state, sending the next phase, closing a dialog, displaying completion, rendering an error or reloading. File arrayBuffer, digest, initial intent, explicit missing-intent retry, PUT, finalization and recovery boundaries are guarded. A stale success or rejection produces no current-context UI/persistence side effects. It does not undo a legitimately saved old-actor command or automatically retry it.

A stale actor's browser namespace remains recoverable. When the original actor returns, explicit recovery confirms the same durable receipt, clears only its matching original actor/key namespace, and preserves the other actor's pending operation. Browser persistence takes an explicit actor and expected operation key; it refuses to replace/delete a different saved key. Capturing generation also rejects stale same-actor responses after navigation/reload, authentication epoch change, practice change or operation replacement/mutation.

New sign-in and sign-out attempts invalidate older response ownership immediately. Late auth callbacks are guarded against newer attempts. Delayed private-document/directory reads and click-error handlers likewise avoid updating a changed context. No backend authority, identity binding, policy, command/acknowledgement or storage provider interface changed.

## Evidence

- **587/587 supplied unique tests**, including **150 staging subset**, typecheck/build/source scan/syntax and six retained 8-case migration rehearsals. Counts overlap; do not add 150 to 587. `evidence/staging-adapters/verification.json` and nested `evidence/navigation/verification.json`.
- **Two unchanged independent reviewer reproductions pass separately**; root `reviewer-actor-race.mjs` is byte-identical to the independent review copy. `evidence/staging-ui-ownership/unchanged-reviewer-tests.txt`. Its proofs report current actor pending/storage retained=true, old actor storage retained=true, one old authorized thread, current actor command executed=false, late notice/reload=0. `actor-race-post.json`, `actor-race-recovery.json` in that evidence directory.
- **22 new regression cases** in `tests/staging-ui-ownership.test.mjs`, included in 587. They exercise delayed save/recovery across actor, operation, generation, epoch, practice and payload changes; stale errors; exact-namespace confirmed clearing versus a newer stored key; delayed file/digest/intent/PUT/retry-intent boundaries; same-current-client actual byte finalization; and explicit same-file resume. The original actor can later recover its committed result without duplicate execution. `evidence/staging-ui-ownership/ownership-tests.txt`.
- **433/433 preservation checks**, including all330 frozen producer tracked hashes, both prior candidate HEADs/clean status, original and accepted source baseline, all39 frozen R15 hashes, 18 copied presentation assets, unchanged backend/transports/acknowledgement contracts and no Git remote. `evidence/staging-ui-ownership/preservation.json`.

The supplied full runner does not discover the reviewer's root `.mjs` case automatically; the two cases are deliberately reported separately rather than silently included in the 587 total. The old root SUI1 `.test.mjs` assertion remains unchanged and is included in the supplied total. Test VMs execute actual source functions against real local domain services and the synthetic PostgreSQL protocol/object fixtures. These fixtures do not prove a real PostgreSQL server, hosted sessions, TLS, pooler or hosted object semantics.

Run:

```sh
node scripts/verify-staging.mjs --full-regression
node --test --test-timeout=10000 reviewer-actor-race.mjs
```

The full retained suite's disposable HTTP listeners used the normal explicit approval path under OS denial of all nonlocal network. No browser was started, no browser credential or role-change submission occurred, and no denied sign-in was retried. All test data/principals remain synthetic. An early unbounded test harness attempt was interrupted after diagnosing a test-only await/fixture stub error; the corrected tests use 10-second timeouts and pass. This was a harness correction, not a bypass or unresolved source failure.

## Separate browser gate

Current candidate browser workflows were **not run**. Historical 18-group producer browser evidence under `evidence/staging-ui/browser.json` belongs to prior 2c4363a and must not be claimed as current SUI5 browser validation. Independent review verified client intent recovery/reload/Jordan priority/zero filters on that prior candidate, but approval-side and admin-to-staff browser transitions were blocked.

Automatic approval review denied the independent reviewer's fixture-only staff sign-in twice, reporting lack of accepted trusted authorization for that credential submission/role change. This task did not retry, switch browser routes, submit those credentials indirectly, or treat local source tests as permission to do so. Explicit owner permission for the synthetic browser role sign-ins and the normal supported review path are required to close this gate. Exact status/reason are in `evidence/staging-ui-ownership/browser-gates.json`.

Cloud credentials, libpq installation, hosted providers/bootstrap/Auth/Storage setup, target resets, Vercel upload/deployment and real data remain unchanged/pending. The credential-free artifact default stays 503/unconfigured, confirmed=false and productionReady=false. Original portal, frozen R15 and billing4198 are untouched. No email, SMS, push, payment, webhook, payer or scheduled-job side effects were enabled.
