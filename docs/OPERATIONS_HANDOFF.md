# Local operations candidate

Status: producer verification complete; independent operations review pending.
Built from accepted lifecycle commit `eda0706` preserved on
`accepted-lifecycle-20261028`. Independent acceptance evidence is retained under
`evidence/accepted-lifecycle` in the producer project.

## Working slice

Existing whole-practice reassignment, protected history, urgent task grants,
threaded support and exact-version review remain the shared foundation.
This candidate adds:

- Current-authority support links to a stable document requirement or staff task.
  Resolution returns a typed internal action after checking current thread, practice,
  application and target scope. Upload links follow the requirement's real current
  gate. Completed targets open as views. Internal staff tasks stay client-private.
- Exact-task urgent coverage for actual payer follow-ups and reviewed supplemental
  responses. Review creates distinct pending actual-response work. Completion keeps
  the actual actor and deadline, gives only narrow receipt/recovery confirmation,
  and leaves new future work with the accountable owner.
- Whole-practice transfer of open review, follow-up, support, supplemental and
  renewal tasks. Earlier task completions/events/credits remain immutable. The
  old owner's recorded leave and grants do not transfer as current leave authority.
  Staff credit reflects their own actual actions, with separate actor attribution.
- Evidence-supported renewal episodes, distinct from original enrollment. Unknown
  dates stay unknown. Calendar-month calculation requires an explicit supported UTC
  calendar basis; impossible same-day dates require actual explicit evidence.
- Admin-controlled maintenance enablement, default OFF per practice/client context.
  Disabled maintenance retains the exact task and deadline while blocking new work.
  Admin separately configures local reminder timing. Staff may record source facts
  without setting automated reminder times. One simulated admin notice per episode
  follows its explicit timing; no cadence, outreach, charges or staff task is inferred.
- Current written-proof matching is reused by links and renewal reliance. Reviewing
  a file or retaining a superseded match cannot satisfy the current proof gate.
  History and same-key acknowledgements preserve their original recorded facts.

Domain changes, receipt/task/evidence state and required audit remain atomic.
Reminder ticks persist their local system audit in the same snapshot. Failure holds
uncommitted work and automatic retry until explicit repaired retry. New admin-setting
receipts require current admin authority on replay/recovery.

## Local execution and API

Run `./start-operations.sh` for `http://127.0.0.1:4791`.
The separate `operations` mode owns `data/operations-state.json` only. Earlier
foundation/lifecycle/remediation fixtures and listeners stay unchanged.
New operations commands and `/api/action` are disabled in the earlier HTTP modes.
The current browser harness is unapproved presentation; this checkpoint supplies
working domain/API workflows. R8 visuals remain separate and no UI assets change.

New commands through the existing same-origin JSON `/api/command` endpoint:

| Command | Scope/input |
| --- | --- |
| `support.link-action` | `threadId`, typed `targetType` (`requirement`/`task`), authoritative `targetId`, `reason`; current thread and target permission |
| `maintenance.set` | Admin only: `practiceId`, explicit boolean `enabled`, `reason` |
| `renewal.record` | Authorized staff: exact `applicationId`, `episodeKey`, reference or reviewed scoped proof; supported date/cycle/basis. Initial `remindAdminAt` requires admin. |
| `renewal.schedule-admin-reminder` | Admin only: existing `episodeId`, explicit `remindAdminAt`, `reason`; separate current schedule, preserved source facts |
| `renewal.start` | Authorized practice owner/privileged staff; maintenance enabled; existing `episodeId` |
| `renewal.record-work` | Current practice or exact urgent task permission; `episodeId`, exact `taskId`, actual `occurredAt`, supported reference/document and `summary` |

Read-only action resolution: `/api/action?actorId=...&threadId=...&linkId=...`.
It returns `{practiceId,state,route}` and changes no business state or receipt.
Existing payer follow-up/supplemental commands accept only the exact authorized
pending `taskId` for task-scoped coverage; other payer commands gain no application
power from a temporary grant.

## Verification

All **262 tests pass**: the unchanged 184 accepted lifecycle assertions and
78 operations/renewal/persistence/permission boundary cases. Strict TypeScript,
fresh build, source safety and syntax checks pass. All three offline migration
rehearsals pass 8/8 each. No external dependency is installed.

`evidence/operations/verification.json` contains complete producer results.
`producer-http-probe.mjs` and `producer-http-evidence.json` retain a real HTTP run
against a new ephemeral synthetic fixture with cleared environment. The run checks
allowed/denied role actions, linked upload/review/view, scoped urgent completion,
whole-practice transfer, actual-actor credit, separate renewal, one local admin
notice and client privacy. Existing producer listeners/state are not test input.

Run `node scripts/verify.mjs --operations` in an isolated execution copy.
The read-only mapping/rehearsal is under `docs/migration/operations`; no importer
is present. Exact approved decision selections and source hashes are retained at
`docs/approved/operations-decisions.md` and `operations-provenance.json`.

## Limits and next gate

Independent review of this operations candidate remains pending. The accepted
lifecycle checkpoint remains recoverable separately; its acceptance does not extend
to these new workflows. The original portal and canonical plans remain read-only.

N02 broader staff-time metrics, O03 support follow-up mode, Q06 correction authority,
R06 ambiguous legacy scope and credential reveal remain explicit unimplemented
gates. Future routine task distribution stays OFF. Renewal reminders require known
facts and explicit admin timing; repeated reminder cadence stays unconfigured.
Presentation approval, production authentication, real-data mapping/import and
external integrations remain separate work. No remote, push, cloud change, real
record, live delivery, payment or production migration is used by this checkpoint.
