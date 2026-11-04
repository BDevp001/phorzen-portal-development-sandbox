# Replacement proof task remediation

Status: ready for independent re-review; lifecycle acceptance remains pending.

The remaining PL1 reproduction from
`/tmp/phorzen-lifecycle-remediation-review-r9y0h2gm/REVIEW.md` is fixed.
Accepting replacement written confirmation now resolves the requirement's current
proof responsibility, aligns the current outcome task pointer, and retains the old
completed task and original evidence snapshot unchanged. The completion records
its actual actor and occurrence; it does not add another document review or credit.

The completion checks requirement, practice, application, outcome and task context
before saving evidence. A mismatched responsibility fails atomically rather than
closing unrelated work. The current requirement may point to a newer task created
by invalidation; the historic outcome task pointer is not used as completion authority.
The confirmation audit records the task completed by this acceptance.

## Evidence

- All **184 tests pass**: all 171 previous assertions unchanged, the five unchanged
  independent re-review assertions, and eight new boundary tests.
- Strict typecheck/build, source safety and syntax checks pass. Both offline
  migration rehearsals pass 8/8.
- New tests cover replacement completion across restart, same-key and cross-key
  retries, different original/replacement completion actors, unchanged unrelated
  work, mismatched task/context rejection, and atomic rollback on audit persistence
  failure followed by explicit retry.
- The reviewer's unchanged eight-command HTTP reproduction returns 200 throughout.
  Both current pointers now reference `task-117`, current open proof tasks are empty,
  proof is matched-current, and both historic evidence links remain. The original
  completed task and first proof snapshot are byte-equivalent as structured records.

See `evidence/proof-task-remediation/verification.json`,
`producer-replacement-http-evidence.json`, `http-source.json`, and the preserved
independent report. All tests and HTTP executions use fresh synthetic fixtures.
Existing runtime state is never test input.

## Local checkpoint

Fix branch: `proof-task-remediation-20261028`.
Prior remediation remains at `e49fe0d` on `payer-lifecycle-remediation-20261028`;
held lifecycle and accepted foundation branches remain at `2587411` and `a6b1867`.
Use `./start-proof-task-remediation.sh` for `http://127.0.0.1:4790` with a distinct
`data/proof-task-remediation-state.json`. Existing listeners and their saved files
are not restarted or reset.

No ownership/maintenance expansion is installed. That work stays paused in the
previous source archive. The original portal and canonical planning documents are
read-only. No remote, push, cloud call, real data, import or live delivery is added.
Independent review is the remaining acceptance gate.
