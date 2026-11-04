# PL1–PL3 lifecycle remediation handoff

Status: producer fixes ready for **independent re-review**, not expanded-slice acceptance.
Original review and assertions are unchanged at
`/tmp/phorzen-lifecycle-review-j2vyh3oc/REVIEW.md`.

The held candidate remains recoverable at `2587411` on
`payer-lifecycle-next-20261028`; the independently accepted first slice remains at
`a6b1867` on `accepted-first-slice-20261028`. Fixes are isolated on
`payer-lifecycle-remediation-20261028`. No remote or push is configured/performed.

## Fixes to re-review

- **PL2:** New outcomes retain normalized complete source facts. Cross-key duplicate
  recognition compares proof basis, actual instant/scope, reference/version, effective
  instant, summaries, denial reason and the condition/hold/final-confirmation/written-
  proof flags. Conflicting facts return `SOURCE_EVENT_CONFLICT` without mutation;
  identical normalized facts still deduplicate. Original outcomes remain immutable.
  Older outcome rows without complete source facts are not backfilled: cross-key
  confirmation requires explicit source context rather than guessed flags. Exact-key
  receipts remain confirmations of their own previously persisted operation.
- **PL1:** Written-proof requirement completion derives only from an accepted match
  for the current outcome, exact scope and effective instant. A corrected outcome
  clears its current alias and binds its requirement to the new decision; old files,
  approved versions, completed tasks and evidence links remain in history. The read
  projection also masks stale aliases from pre-fix saved state without rewriting it.
  Normally reviewing a file is distinct from accepting its current final match.
  Explicit same-current-outcome reuse of a suitable approved file remains supported,
  including a fresh match after correction without forcing duplicate upload/review.
- **PL3:** Structured actual status observations retain their own source proof,
  occurred-at, recorded-at and actor. Late history cannot replace newer current
  status. A genuinely newer observation of the same enum still advances history and
  chronological protection. Same-instant contradictory observations fail closed,
  including historical ties; entry order is not treated as payer-event ordering.
  Existing protected final outcomes remain protected.

## Checks and evidence

All171 tests pass: the unchanged134 supplied tests,13 unchanged reviewer cases and24
additional boundary assertions. Strict typecheck/build, syntax/safety and both8-check migration
rehearsals are retained. Exact completed totals are recorded in
`evidence/lifecycle-remediation/verification.json`.
Run `node scripts/verify.mjs --lifecycle-remediation` in a fresh execution copy to save
the new report separately from the prior candidate and first-slice evidence.

The original HTTP reproduction was executed unchanged against newly created synthetic
fixtures, never producer saved state. Changed safety-flag retries return400 rather
than false success; corrected proof is pending; the newer Committee Review remains
current after late In Review entry. See `producer-http-evidence.json` and its source
hash/reference. Original independent evidence has not been edited or rerun in place.

## Runtime and preservation

Use `./start-lifecycle-remediation.sh` for `http://127.0.0.1:4789`. This fixed fixture
variant owns only `data/lifecycle-remediation-state.json` and its lock/failure files.
Neither the saved foundation nor held lifecycle state is copied, reset or used for
tests. Existing listeners and their saved files remain untouched by this runner.

The broader ownership/renewal work is paused as source-only work at
`/tmp/phorzen-v2-operations-build` and preserved in
`/Volumes/DevSSD/dev/Codex/2026-10-28/task-7/deliverables/operations-paused-20261028.tar.gz`.
Its last root integration patch failed during an environment disconnect; its strict
build/integration remains unverified. No operations expansion is installed here.

No UI redesign, real records, cloud calls, outbound delivery, production mutation,
deployment, import or policy default is introduced. R6 presentation remains separate.
Independent re-review of these lifecycle fixes is the next gate.
