# Local operations policy and future compatibility mapping

Scope: the isolated operations slice, synthetic records only. No original database/import, reviewed producer, live delivery, real payer action, permissions installation or deployment is changed. This is a mapping and acceptance contract, not a live migration.

## Reuse the existing domain boundaries

The pre-existing service already implements one practice owner, supervisor/admin whole-practice reassignment, transfer of every open task, historic completed actors, supervisor-assigned urgent leave coverage, grant-specific minimal recovery after a covered completion, threaded support, waiting-on-team/client, same-thread reopen and once-per-version document review. The payer slice already has scoped initial sends, actual follow-ups, supplemental responses and immutable evidence/history. Extend those services; do not add competing writers, assignment tables, reporting forms, support threads or review gates.

The audit found concrete gaps: typed support-to-action links, current-permission link resolution, task-scoped payer follow-up/supplemental coverage, actor-attributed responsibility metrics, and per-practice maintenance opt-in/renewal episodes. Existing payer command authorization omitted task scope, so a coverage grant alone could not authorize these payer actions. Supplemental review completion also lacked a distinct open actual-response task to cover. Resolve these gaps with exact task/source identities and ordinary events, without broadening coverage to the whole application.

## Approved policy mapping

| Decision | Accepted direction | Local operations contract / boundary |
| --- | --- | --- |
| D-079 | One staff member owns the whole practice | Keep the current accountable owner authoritative. Provider/payer/task links do not create routine secondary owners. |
| D-103 | Evidence-supported renewals; staff maintenance opt-in per client | Preserve the original enrollment, submission dates, counts and evidence. Track a separate renewal episode only from a supported date/cycle/basis. Admin may enable maintenance per practice; default OFF for one-time clients. Admin reminder is a local stub, not authorized outreach, a sale, automatic renewal, fee or payment. No universal interval or new document-expiry automation is inferred. |
| D-116 | Transfer unfinished responsibilities; preserve actual historic credit | Reuse `practice.reassign`: every open follow-up, review, support, supplemental and enabled renewal task follows the practice. Keep deadlines, completedBy, prior events and attribution unchanged. Incoming staff starts with their own actual completed credit, not inherited practice totals. |
| D-117 | Supervisor chooses missing/conflicting owner | Use an explicit authorized supervisor choice with history. Do not assign randomly or infer an offboarding/access change from missing ownership. |
| D-120 | Support reuses authorized context | Keep one existing practice/application-linked thread; action links reuse authoritative requirement/task IDs, without repeated client entry. |
| D-121 | Threaded conversation and waiting responsibility | Preserve existing thread/replies and waiting-on-client versus waiting-on-team state. Do not add another discussion channel or new summary overwrite. |
| D-122 | Same-thread reopen | Retain messages, prior cycle/completion actor and history; create one prospective response cycle. Reopening does not replay historic completion credit. |
| D-123 | Waiting for client is unresolved | A staff response or waiting state does not auto-resolve the thread. The separate unresolved O03 follow-up-mode choice is not settled by this approval. |
| D-124 | Link true duplicate support to one primary with reason | Preserve distinct unrelated issues/history. The typed action-link feature is not an implicit duplicate-thread merge or deletion feature; a separate primary/duplicate operation remains outside this narrow command slice unless explicitly implemented and tested. |
| D-125 | Link requirement without bypassing its review | `support.link-action` may point to an existing authorized requirement/task. Sending a reply, following a link or resolving support never approves a document, completes actual payer work or advances readiness. |
| D-126 | Actionable notice opens exact authorized action | Resolve a typed link against current actor/practice/target scope at opening time. Only a safe internal action descriptor/route may be returned; no user-provided URL, external redirect, token, secret or query payload. Routine actual history is not a new interrupting alert. |
| D-127 | Generic locked-phone notice | Preserve generic external/locked preview wording. Requirement/provider details appear only in the authorized local view. This slice enables no real email/push or OS permission request. |
| D-128 | Supervisor may cover an absent owner's urgent payer response | A supervisor-created grant names one open urgent task while its accountable owner is on leave. Use that task's exact application/request/evidence context; preserve deadline and actual actor. |
| D-130 / D-141 | Admin controls company delivery schedule; staff requests are immediate | Automated renewal reminder timing is explicitly configured by an authorized admin, never inferred from a staff-entered due date or chosen by a client. Staff-triggered client requests retain their immediate timing; notification delivery remains separate from support-response timing. No real delivery is enabled. |
| D-140 | Whole practice ownership/transfer; narrow urgent leave exception | Distinguish accountable owner, temporary task actor and actual completion actor. A completed covered action may return its own minimal confirmation under the same unrecalled grant/owner/leave conditions; it grants no continuing application access or unrelated task power. |
| D-146 | Supervisor or admin may reassign whole practice | Reuse the existing role check; no new reassignment authority. Reassignment revokes old coverage/access and recovery exceptions. This power does not confer final-outcome reversal, deletion, export or live infrastructure permissions. |

## Typed action-link contract

Concrete local action interfaces supplied for this slice:

- `support.link-action { threadId, targetType: 'requirement' | 'task', targetId, reason }`
- Read-only `resolveActionLink(state, actorId, threadId, linkId)`, exposed as the operations-mode `GET /api/action` handler with those identifiers. The conceptual `action.resolve` performs no business command, receipt or state mutation.

The link stores stable IDs, origin thread, creation actor/time and reason. Link creation and later resolution must both verify the target belongs to the thread's authorized practice and any required application/task scope. Existing support permission does not grant permission to an arbitrary target. A covered support task does not imply coverage of linked payer work.

Resolution returns an exact safe internal descriptor only after checking current permission and target actionability. A completed/closed target cannot masquerade as a still-open action. A reassigned/revoked actor cannot follow an old saved link or obtain stale action details from a receipt. A client cannot resolve a staff-only payer follow-up, renewal or internal next-action task. Plain history and an unavailable-action explanation may remain, but future staff schedules, raw notes and internal evidence must not leak.

Linking/resolving affects no document version, reviewer, prerequisite validity, application status, actual-send counter or support completion. A read receipt/audit, if implemented, is distinct from a business transition. A caller-supplied route is never accepted as authority.

## Responsibility and credit projection

A staff responsibility view should separate the practice's current owner and open work from the viewer's actual completed tasks and credited events. Count completed work only from its recorded actual actor, with event-category boundaries retained. Do not add a review, follow-up or submission credit because work was transferred, linked, viewed, reopened or scheduled. A completed task and its corresponding source event are two observations of one action, not two credits to add together.

Preserve prior actor IDs even if they are no longer the practice owner. Visibility remains current-scope governed; preserving history is not granting old owners access. No time-spent, productivity percentage, SLA score or waiting-time metric is invented. Occurred-at credit and recording time retain their existing approved timezone semantics.

## Coverage of payer work

Grant authorization must reference an existing exact open task and its source application/request. For a follow-up, complete that occurrence and retain the newly scheduled future occurrence with the accountable practice owner; the temporary actor does not gain that next task. For a supplemental response, use reviewed exact evidence and a distinct actual-response task; ordinary upload/review does not itself send it. Record actual actor/time, preserve the original deadline, and count no extra initial/full submission.

Command results, retained receipts and recovery must share the same scope policy. Minimal own-operation confirmation may expose stable identifiers/state of the just-completed covered task, never whole application counts, unrelated blockers, future work or hidden source notes. Leave ending, grant replacement/revocation, role change or whole-practice reassignment invalidates that narrow exception.

## Administrator reminder scheduling

Staff may record evidenced renewal dates and original source facts, with no reminder time inferred. Supplying an initial `remindAdminAt` during `renewal.record` requires an authorized admin. After an episode exists, only an authorized admin may call `renewal.schedule-admin-reminder { episodeId, remindAdminAt, reason }`.

That command stores separate `episode.adminReminderSchedule { at, changedAt, changedBy, reason }`. It does not overwrite the original `remindAdminAt`, due date, reference, recorder, evidence or calculation basis. The local reminder tick uses the explicit configured `at` when present, otherwise an original admin-recorded reminder instant. With neither, there is no invented reminder default. Rescheduling retains source facts and emits at most one local admin notice per episode; it does not start staff maintenance work, create client outreach or send a real notification.

Reminder configuration and its required audit persist atomically. Failed saves preserve the same-key draft and source record, create no notice and require explicit repaired retry. Timing is administrator-owned under D-130/D-141, without inventing company-hour defaults, client quiet-hour controls or a second support calendar.

## Future old-data mapping, no importer

| Existing observation | Future read-only mapping | Guard |
| --- | --- | --- |
| Current owner / historical assignment rows | Separate accountable owner from historic attribution | Do not grant current access from old membership or recreate actors. |
| Existing work items and due dates | Preserve source ID, action/cycle/application/request identity, owner and actual completion actor | No rescheduling, duplicate tasks or completion credit at import. |
| Existing support thread/replies | Preserve thread/message IDs, chronology, context and explicit waiting state | Unknown old resolution state stays a source observation; no inferred merge or resolution. |
| Existing requirement/task links | Typed source reference with verified practice/action relationship | Report dangling/cross-scope references without repairing them automatically. |
| Old metrics | Historical totals as stored, separate from prospective new-rule actor metrics | No retrospective re-score or first-event inference. |
| Renewal source date/cycle/evidence | Preserve source basis and separate episode identity | Unknown remains unknown. No default annual interval, automatic purchase or document-expiry gate. |
| Legacy ambiguous scope | Preserve source as observed and report ambiguity | R06 is unresolved; no automatic scope selection or source cleanup. |

Any future data read/import needs separate authorization, validated field mapping, preservation hashes, foreign-key checks and rollback. No source records or files are copied here.

## Explicit non-implementation gates

- P-012 future routine task/submission distribution stays OFF; no hidden server bypass.
- N02 broader waiting/staff-time measures, O03 support follow-up mode, Q06 activity correction authority, R06 ambiguous legacy-scope response and credential-reveal policy remain unresolved. This slice does not choose automatic defaults or grant those actions.
- D-103 does not reopen deferred document-expiry/OCR automation or authorize client outreach.
- No real delivery, mailbox ingestion, external job, secret reveal, export, deletion, production migration, payment, account access change or deployment is enabled.

## Executable read-only rehearsal

Run `node docs/migration/operations/rehearsal.mjs` from this isolated project. It reads only the adjacent fixed synthetic contract, cases and fixture; accepts no arbitrary import path; reports invalid link scope without repair; and prints preservation hashes plus pass/fail results. It writes no files and creates no task, credit, assignment or external effect. Persistence and operations-mode HTTP behavior are separate tests in `tests/operations-persistence.test.mjs`.
