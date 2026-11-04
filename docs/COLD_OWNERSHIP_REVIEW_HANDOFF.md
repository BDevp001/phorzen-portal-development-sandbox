# SP1-R1: private response and presentation ownership

This isolated successor to HOLD 3f8756e820dda2a8d8c473c639f231f4b26bb9e0 preserves the independently accepted SP2 phone layout byte-for-byte. No deployment, cloud data/auth/settings operation, credentials, user browser or live portal was touched. It remains a candidate for independent re-review.

## Cause and corrected invariant

The prior api guard depended on a non-null local actor, and verified:true separately bypassed the initial render guard. A cold response could therefore supply its old actor after the shared cookie changed. Subsequent feedback could erase that view, but could not undo its first paint.

The replacement model has three separate kinds of state:

1. **Captured read ownership** is a session epoch plus the opaque shared marker, captured before any private request. It applies before an actor is known as well as after login. Every non-sign-in api response checks ownership before parsing, after parsing, and on fetch/parse errors. A stale result is rejected even if it is successful, malformed, denied or unavailable. An old response cannot invalidate a newer local epoch/session.
2. **An owned pending read** permits another authoritative navigation while initialization or practice switching is in flight; it does not permit cache reuse or any private render. Newer reads supersede older generations. Focus does not cancel a correctly owned initialization. This retains rapid internal Back/Forward and authorized practice switching without treating absence of a presented view as a sign-out.
3. **Presented ownership** binds the captured read to the admitted actor, role and practice. Actor assignment, snapshot installation, route display and final render all require this owner. There is no verified initial-render bypass. A current marker adopted by the scope module cannot legitimize data captured under an older marker.

Sign-in remains a deliberate special case because its response can change the shared HttpOnly cookie. A current sign-in completion announces replacement, then passes an explicit completion marker with its bootstrap. A late success or malformed response announces its potential cookie effect but cannot admit its private bootstrap or leave another actor's view active. Pending sign-in UI state is owned by its epoch, so an old completion cannot reset a newer attempt's controls.

A cold scope mismatch now becomes a sign-in screen rather than leaving cancelled connection checking. Public readiness updates the current form's status/submit control without reading or resetting credential fields. Delayed readiness and late error paths are rechecked against the same owner. Existing actor-keyed pending operation keys and accepted command/upload/recovery acknowledgement code remain unchanged. Read/paint guards do not cache or relax any server authority check.

## Reproductions and regressions

`testing-local/independent-cold/` contains byte-identical copies of the independent cold API assertion and both browser reproductions, with recorded original hashes. `node testing-local/run-independent-cold.mjs` runs them unchanged in a disposable local source-link harness and saves results under `evidence/cold-ownership/independent/`. The original scripts retain their historical sourceCommit label; the runner's sourceRoot and source reconstruction bind them to this successor. No assertion or notification suppression was removed. Both normal and delayed-feedback versions must record zero old private paints; the current server actor and 403 denial assertions remain.

`tests/private-response-ownership.test.mjs` covers cold/client/internal owners, successful and 401/403/503 responses, parsing/network changes, newer local contexts, every private bootstrap/session/workspace route, normal cold reads, usable cold invalidation and preserved private-entry fields. Additional actual load/install/final-render tests in client-navigation.test.mjs independently guard each admission boundary, including a marker change while waiting for readiness and navigation during an owned pending read.

`testing-local/cold-ownership-browser.mjs` adds nine actual-browser scenarios: cold success/503/malformed/network replies with suppressed notifications; an old internal actor replaced by a client; held health/readiness; a newer local admin login before the old cold response; and late successful/malformed sign-in responses whose held Set-Cookie really changes the shared server account. All require zero old private paints and usable final controls or preservation of the newer correct actor.

The retained eleven SP1/SP2 browser cases, eleven internal flows, five independent cache/server assertions, full standard verification and controlled performance comparison are rerun. Every browser/provider request is intercepted into disposable synthetic services or blocked. Nothing is seeded into the hosted TEST snapshot.

## Evidence and remaining gate

Use evidence/cold-ownership for this candidate's independent reproductions, nine browser cases, source preservation and controlled timings. Older evidence/sites-performance and evidence/sp1-sp2 results remain historical records for earlier frozen candidates. Existing source and artifacts were not modified.

Only portal.mjs changes in the prior runtime set. The backend, auth/session/CA/RLS checks, cache data contract, opaque scope module, frozen R15 assets, integration.css and SP2 geometry remain identical. No protected content, actor or credential is newly persisted.

Independent acceptance is still required before publication. Hosted build/hash/health, actual private role login, isolation, private files, upload/review/recovery and real latency remain unverified through the approved normal in-app session. The prior native saved-password picker denial was not retried or bypassed. Controlled local timing gains do not establish hosted acceptance or resolve the owner handoff.

## Final verification

**929 standard cases, all 34 verifier steps and six rehearsals pass, with zero skips.** The unchanged independent API assertion, both unchanged cold browser reproductions, five retained independent cache/server cases, eleven retained SP1/SP2 browser cases, eleven internal flows and nine additional cold/error/sign-in browser cases pass. Both independent cold browser traces record zero old private paints while the current Noah server context denies p1 with 403. All browser evidence hashes match the final runtime source.

The prior runtime set has 77 files: **76 remain byte-identical; only web/portal.mjs changes**. There are no new runtime files. Accepted SP2 integration.css and its actual five-width hit-target results are preserved.

| Serial controlled local measurement | Baseline18c92fc | Candidate |
| --- | ---: | ---: |
| Cold authenticated document | 1373.2ms | 865.4ms |
| Sign-in to populated hero | 1823.6ms | 824.5ms |
| Warm provider p50 | 541.4ms | 23.6ms |
| Warm provider p95 | 559.2ms | 24.5ms |
| Warm payer p50 | 546.3ms | 23.6ms |
| Warm payer p95 | 562.5ms | 26.4ms |

Eight samples per warm screen; zero navigation data requests and zero loading frames for the candidate. API50ms, SQL20ms and provider35ms remain injected local delays, not hosted measurements. The final reported comparison ran alone after other browser suites closed. An earlier concurrently run comparison is retained in performance-contended.json because CPU contention affected its cold baseline.
