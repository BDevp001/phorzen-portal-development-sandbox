# IW1 returned replacement — local remediation candidate

Frozen parent is 79d24bb39717089bce7708a35883d494b374baee. This isolated successor addresses the independent P2 HOLD in internal-workspace-review-79d24bb/REVIEW.md. Parent source and all earlier frozen checkpoints remain unchanged. This is a local synthetic correction, not a deployment or production acceptance.

## Cause and correction

Aggregate requirement approval may be supported by an older valid version. The queue previously suppressed a requirement when its current version had any earned review and aggregate status was approved. Returning the newer version earned a review, so the open correction request disappeared. Merely removing suppression would still have labelled the returned version as approved.

Only web/internal-model.mjs changes runtime behavior. An authorized open document task now independently identifies the outstanding request. The exact current version determines pending review/returned state, while exact approved-version identity determines current approval. Returned replacements remain Waiting with their actual version, Update requested label and existing server-authorized upload/request actions. Reopened and voided-replacement requests also remain Waiting even when prior valid evidence supports readiness. A later pending upload moves only its current context to Needs Staff Action; a later approval closes the request normally. Historical approval, returned review, earned credit and readiness evidence are unchanged and remain separate Completed history.

Domain, persistence, auth, permissions, exact-version action selectors, acknowledgement/recovery code and provider presentation were not changed. No new action or authority was granted. Paused requests stay Waiting with no write actions. No queue state writes occur in the model.

## Reproduced verification

- Unchanged independent model reproduction: before fix 6 pass / 1 fail (IW1 zero Waiting rows); after fix 7/7 pass.
- Seven additional producer regressions cover returned replacement with valid prior evidence, pending replacement, reopened approved request, voided pending replacement, repeated return/upload cycles and final approval, invalidated prior evidence, and scoped pause.
- Full standard command `npm run verify -- --consolidation --navigation`: 823/823 supplied cases, zero failures/skips, all 33 steps including typecheck/build/source safety/syntax and six migration rehearsals.
- Unchanged supplied offline browser runner: 11/11 pass, current eight-module source hashes match.
- Unchanged independent browser runner: 5/5 pass, including IW-B3's actual return-to-Waiting sequence. Its screenshot filename retains the old “hidden-open-request” name because the reviewer script is byte-identical; the image now shows the returned exact version and usable upload/request controls. Image visually inspected.
- Preservation: original 85 bounded checks plus frozen 79d24bb head/clean tree and 83 unchanged runtime files = 169/169 pass.

The unchanged reviewer scripts and source hashes, logs, fixed actual-state JSON, browser screenshot and all current reports are in evidence/iw1. Historical evidence/internal-workspace and evidence/navigation reports remain the original frozen reports; current results are explicitly evidence/iw1/standard-verification.json and its two browser report directories. “Independent” identifies the author of the retained tests; these reruns were performed by the producer and require independent re-review.

## Reproduction and boundaries

Node24.19.0 and existing pinned local dependencies; no installs. Standard verifier uses an external TMPDIR and the retained loopback-only process guard. The normal supported require_escalated path was approved for numeric-loopback synthetic fixtures and disposable headless browser runs. All browser page requests were intercepted into the synthetic same-origin handler/private-object fixture or aborted for foreign origins. No real account, provider, database, Storage or notification was accessed. No denied action was bypassed. Billing port4198 is excluded by the guard.

Run `node --test tests/internal-iw1.test.mjs`, the standard command above, and `node testing-local/internal-browser.mjs` from this source. For unchanged reviewer cases, create a disposable external directory with tmp/ and a portal symlink to this source, copy evidence/iw1/reviewer-tests files there unchanged, and run `node --test reviewer-internal.test.mjs` and `node reviewer-browser.mjs`. Evidence/iw1/checkpoint.json records their byte identities. No existing review folder needs modification.

No hosted readiness claim, original/live changes, cloud credentials/security settings, deployment, real data or canceled upload retry. No preview listener or browser remains running. Independent re-review of this narrow candidate is the next gate; broader original-module parity and hosted Auth/Postgres/Storage remain outside this task.
