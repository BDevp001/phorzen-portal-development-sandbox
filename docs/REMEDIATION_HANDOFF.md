# V2 first-slice R1–R4 remediation handoff

Status: **R1–R4 independently closed for isolated synthetic first-slice use**.

The subsequent qualified acceptance is preserved in `docs/reviews/first-slice-independent-review.md` (65 tests, 8 migration checks and 18 preservation/trace checks). It does not cover the expanded lifecycle, production or visual readiness. The original producer handoff below remains historical context.
The original independent review remains authoritative and unchanged at
`/tmp/phorzen-onboarding-v2-review-Cv0KIY/REVIEW.md`. This handoff does not accept the
slice or authorize production use. All execution and fixtures remain local/synthetic.

## Fixes for re-review

| Finding | Change | Regression evidence |
| --- | --- | --- |
| R1 scoped response disclosure | Command results, stored receipts, recovery and replay share the same scope projection. A covered actor receives only their own operation’s practice/task/version IDs and saved state, never full application readiness/counts/blockers. | Original reviewer R1; new direct receipt and real HTTP tests. |
| R2 completed-task recovery failure | A receipt records its exact coverage grant and practice owner. The completing actor may confirm that saved operation while the same grant/leave/owner remains valid, without restoring browsing access. Leave ending, grant revocation/replacement, role change and practice reassignment still deny. | Original reviewer R2; minimal-response, revocation, ownership and actor-bound tests; real HTTP recovery/replay. |
| R3 pause reversing review milestone | “Required files reviewed” derives from valid reviewed requirement evidence, independently of current permission/readiness to proceed. Pause still blocks only the affected future work. | Original reviewer R3 and HTTP pause test. |
| R4 invalid dates normalizing provenance | `instant()` validates source Gregorian date, clock and explicit offset components before UTC conversion. Impossible dates reject atomically; valid offset-local day/year crossings, fractional seconds and DST instants remain valid. | Original reviewer R4; ten date/DST/atomicity tests and HTTP invalid-date/valid-offset test. |

The completion-receipt exception is deliberately narrow. It confirms a persisted own
operation; it does not return new application data or restore full practice access.
Receipts do not bypass current revocation/reassignment checks. Legacy receipt rows
without the new grant provenance are not silently granted new completed-task access.

## Verification actually run

- Strict TypeScript check and build passed.
- All **60 tests passed**: original35, seven unchanged independent reviewer tests,
  five additional scope/receipt tests, ten date tests and three HTTP regressions.
- The original offline synthetic migration contract rehearsal remains **8/8 passed**.
- Source-safety and server/client syntax checks passed.

New tests use fresh temporary state files and ephemeral numeric loopback listeners.
No test calls the producer’s saved QA state or the original repository/database.
The copied reviewer test file is byte-identical to its source; original review evidence
has not been edited, rerun in place or erased. Verification is producer evidence,
not a replacement for the requested independent re-review.

## Preserved boundaries

Only the first-slice fixes are applied to the active V2 code. Payer lifecycle expansion
is parked separately pending this review; it has not been enabled on the foundation
listener. Original `public/` is unchanged. R5 visual direction was rejected except the
billing pill; a separate R6 worker owns presentation, and this remediation does not
redesign or approve it.

Existing V2 `data/local-state.json`, Git metadata, first-slice evidence and original
project remain preserved. No remote/push, cloud action, live delivery or real-data copy.
Restarting the local foundation listener reloads fixed code while retaining its saved
synthetic state; no reset or reseed is performed.

Suggested independent re-review: run `npm run verify` in a fresh execution copy, then
exercise covered review→lost response→recovery/retry, revoke the grant/leave/ownership,
pause after both reviews, and send impossible plus valid offset-bearing source dates.
Review `evidence/remediation/` for the exact new source manifest and producer results.
