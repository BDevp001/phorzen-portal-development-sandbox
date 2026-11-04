# Journeys presentation contract and read-only compatibility boundary

This work is a separate copy of the independently accepted local domain, now including accepted operations revision `c31595d` under the parent handoff. The workspace contract is a replaceable presentation adapter and neutral harness. It does not authorize a new database, import, deployment, real delivery, payer send or production account access. Source observations and historical records remain the authority for their own meaning; a screen, action button or contract version is not evidence that a business event occurred.

## Contract and authority

The presentation entry point is `workspace(state, actorId, { practiceId?, screen?, auditBlocked? })`. It returns contract version 1, an explicit local-simulation environment label, current authorized practice choices, role-allowed navigation, the selected screen, existing safe domain-view data and derived action descriptors.

The HTTP read adapter is journeys-only `GET /api/workspace` using synthetic actor/practice/screen identifiers. The journeys listener uses its own `journeys-state.json` file. Existing foundation and lifecycle modes reject this endpoint. Temporary tests create fresh synthetic fixtures; accepted producer state and listeners are not read or modified.

A workspace read is side-effect free: no draft save, receipt, status, clock tick, source event, audit, notice, task, credit or automatic correction is created by rendering a screen. Current authorization is checked again for every read. Performing any represented action still goes through the accepted domain command and exact-version/scope/idempotency/audit gates. The descriptor itself grants no write authority.

## Role and scope mapping

| Existing domain fact | Presentation projection | Guard |
| --- | --- | --- |
| Client owns one practice | Documents, applications, activity and support navigation | Only current own-practice data/actions; no staff notes, future follow-up schedules, admin failures/configuration or unrelated practice labels. |
| Assigned staff owns the whole practice | Tasks, documents, applications and support | Practice choices use current ownership; stale historical assignments or profile membership do not grant access. |
| Supervisor has accepted operational scope | Authorized staff-oriented screens | Existing domain role/scope checks remain authoritative. No new export, reveal, deletion, reversal or account access power. |
| Admin has accepted management scope | Staff-oriented screens plus local outbox/configuration | Simulated effect failure/retry and explicit audit-recovery controls remain local and privileged. Configuration presentation does not enable unresolved policies or live settings. |
| Supervisor grants urgent leave coverage for one task | Only that open task's permitted data and actions | No whole-application blockers, counts, unrelated requirements, future tasks, notes or broadened ownership. After completion, minimal own-operation confirmation uses existing receipt/recovery policy rather than granting continued workspace access. |
| Practice reassignment | Updated current practice choices and actions | Old owner loses reads/actions immediately. Historical actors, credit, event times and deadlines remain unchanged. |
| Actual document receipt/version | Appropriate upload/view/review actions | Pending receipt suppresses forced duplicate client upload. Staff review addresses the exact current pending version. Once reviewed, routine approval is not offered again. |
| Current accepted written-proof match | Requirement completion from accepted domain view | A file approval or superseded evidence alias does not complete a current final matching gate. The workspace does not duplicate or reinterpret accepted proof rules. |
| Actual submission, follow-up and outcome history | Scoped application actions/history | An available submit/follow-up control is not sending, completion, payer approval or activation. No invented progress, dates, evidence or counters. |
| Support thread and waiting state | Current thread actions | Reply/reopen/resolve obey existing role/thread scope and preserve history. A support action does not bypass document review or payer evidence gates. |
| Local effect jobs and audit-recovery latch | Explicit admin-only simulation actions | No actual mail/push/webhook/payment/job or automatic unaudited commit. Fixed diagnostics and existing redaction boundaries remain. |

## Stable action descriptors

Actions have stable typed identifiers, a kind, label, target ID and only the relevant requirement/application/thread/job/task references. They contain no caller-selected external URL, credential, document bytes, sensitive query payload or hidden source note. Only actions for the chosen authorized screen/practice/scope are emitted. A descriptor must reference an authoritative record visible in the corresponding safe domain data.

UI code may replace layout, wording or arrangement without forking domain rules. It must retain the submitted operation key/draft until a successful confirmed save, and use existing recovery after lost confirmation before retrying. A successful persisted action may have no remaining actionable workspace control; that is different from an unknown/failed save.

## Future data compatibility, not an importer

| Preserved source | Read-only presentation mapping | No inferred conversion |
| --- | --- | --- |
| Practice/provider/application IDs | Exact stable scope and choice IDs | Do not merge matching names or invent relationships from display strings. |
| Existing stored status/date/participation | Existing safe domain projection | Do not normalize old strings, backfill missing submission time or infer participation from approval wording. |
| Unknown historical occurrence/source | Blank/unknown source observation | Rendering or a new contract version creates no historic event or review. |
| Document versions, approval actor/time and proof links | Authorized immutable version/history display | No new upload, approval, latest-file substitution or superseded-proof completion. |
| Historic completion actor/credit/deadline | Existing retained history | Reassignment or new navigation cannot reattribute, reschedule or inflate totals. |
| New-rule prospective event | Existing current domain event/rule boundary | Screen view and action availability are not completion events. |

There is no schema migration or actual import executable here. Any later data access needs its own explicit target, approved fields, permission and preservation checks. The executable rehearsal reads a fixed synthetic contract fixture only, reports known boundaries and writes no output file or domain state.

## Unresolved or deferred gates

N02 broader waiting/staff-time policy, O03 support follow-up mode, Q06 activity correction authority, R06 ambiguous legacy-scope handling and credential reveal remain unsupported. Future routine multi-staff distribution stays OFF. Accepted operations behavior may be displayed through its existing safe domain view; this shell adds no new renewal/action-link commands or authority. Bulk export, deletion, real effects, production migrations and import authority are not silently introduced by navigation or configuration controls.

Visual appearance is unapproved and replaceable. Passing presentation/handler tests establishes only their local synthetic contract, permissions and recovery behavior; it does not certify usability, accessibility, real authentication, authoritative payer verification or production operation.

An exact covered follow-up may expose only the application identifier needed for that granted task action even when the safe applications list is empty. This does not expose sibling readiness or broader application data.
