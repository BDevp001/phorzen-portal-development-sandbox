# Future old-data import rehearsal contracts

This is an offline contract and synthetic rehearsal. Import of actual old data is disabled. No original records, file bodies, environment settings, credentials, storage URLs or production configuration are included. There is no database adapter, migration SQL, export script or network operation in this folder.

## Approved preservation boundary

The read-only source of these constraints is the current canonical portal-upgrade decision register and data-continuity rules. This V2 project is a separate local implementation; it does not establish that old source equals deployed behavior.

- Preserve business identities, stored values, original references, dates, history, deadlines and historical totals as-is. A rollout does not rewrite, clean, backfill, reconstruct, re-score or reclassify the past.
- Apply new workflow rules to newly accepted actions, including actions on existing cases. A missing new-system event does not mean an application was never submitted.
- Keep historical metrics and new-rule metrics distinct. Historical credit stays with the actual recorded actor; unknown actors stay unknown. Practice reassignment transfers unfinished responsibilities while preserving prior actors and deadlines (D-116, D-140, D-146).
- New documents use exact-version approval and normal review. A pending or returned replacement does not remove readiness supplied by a still-valid earlier approved version (D-070, D-099). Original sent versions remain attached to the old submission.
- Preserve a legacy active/in-network application with no proof as stored. Later evidence does not reset its original status, submission date, reference or history and does not invent a new submission (D-100, D-135 and continuity rules).
- Prevent duplicate new actions by idempotency. Historical payer duplicates may be counted once only after verification of the same real event across application scope, date and evidence, with originals and correction audit retained (D-145). An internal document return is not a payer denial.
- Document placement correction is permitted only within the actor's existing authorized contexts. Preserve original context/version/uploader and correction actor/time; re-evaluate context-specific approval rather than carrying approval from a wrong context (D-144).
- Capture review, return and replacement-approval activity automatically from normal work, without a separate reporting entry or submission credit (D-147).

## Read-only mapping proposal

These are adapter contracts, not an approved physical schema or executed conversion. A future import must retain a read-only source envelope plus explicit field-level provenance. IDs below refer to source field names, not actual records.

| Existing source | Future read contract | Preservation and validation |
| --- | --- | --- |
| `profiles.id` with client role | Practice/client identity reference | Preserve the source ID and role. Do not generate replacement client IDs or infer practice merges from matching names. |
| `profiles.assigned_staff_id` | Current accountable practice owner | Preserve current assignment value and source. Missing/conflicting ownership requires supervisor selection; do not randomly assign. |
| `client_staff_assignments` | Historical assignment context | Preserve rows and dates; historical membership does not grant current access under whole-practice ownership. |
| `providers.id`, `client_id` | Provider and practice references | Preserve IDs and foreign keys; report orphans without silent repair. |
| `client_insurances.id`, `client_id`, `provider_id`, `insurance_id`, `plan_id`, `state_id` | Application identity and payer/plan/state scope | Preserve every identifier and scope. Do not merge on payer/provider name or collapse distinct plans/states. |
| `client_insurances.status` | Legacy lifecycle value | Preserve exact stored text, including case/spacing/unrecognized historical values. New command validation may use the known selectable vocabulary without changing old values. |
| `network_participation` | Participation classification | Preserve independently of lifecycle status; do not infer from an `Approved` string. |
| `submitted_at`, `submission_tracking_id`, `submitted_over_phone` | Existing submission/evidence context | Preserve original/null values. A new file or import timestamp never replaces a source submission date or erases tracking/phone evidence. |
| `submission_proof_document_id`, `submission_proof_uploaded_at` | Legacy proof pointer and timestamp | Preserve the pointer and its original timestamp. Do not arbitrarily select a newest contract as replacement. Resolve referenced documents read-only before a future pilot. |
| `dependency_target`, `dependency_reason` | Legacy dependency context | Preserve unchanged on unrelated evidence operations. Validate only the affected new action. |
| `documents.id`, `client_id`, `provider_id`, `document_name`, `file_path`, `status` | Original document identity, scope and approval observation | No file bytes or paths are copied now. Future authorized adapter must preserve source identity and immutable file references; do not manufacture historical versions/reviewers from a latest-row snapshot. |
| Existing document evidence/version history | Read-only historical evidence chain | Preserve known version/source/reviewer/time and exact sent-version links. Missing metadata remains unknown; a source `Approved` observation is not proof of a new-rule review event. |
| `insurance_status_events`, `payer_followups`, `staff_activity_events` | Historical events and contact context | Preserve actors, occurrence/recording times where known, evidence and application scope. No import-generated completion credit. |
| `work_items` | Existing open/completed work | Preserve action/cycle/context identity, deadline, completion actor and status. Do not generate duplicate work merely because a record is being imported. |
| `support_tickets` and existing replies | Thread, context and waiting state | Preserve thread/reply IDs and history. Waiting on client does not mean resolved; reopen creates one new response cycle prospectively. |
| `milestones` and historical totals | Legacy observations/reporting surface | Preserve as stored; do not recalculate historical completion percentages or certify them as new-rule truth. New milestones derive only from actual new-rule source events. |
| Legacy unknown fields | Raw preservation envelope | Retain rather than silently drop. Sensitive values require a separately approved protected storage design and are excluded from this rehearsal. |

Known selectable lifecycle strings from local source are recorded in the JSON contract. Historical readers also recognize `Cancelled` and `Terminated`; neither is permission to rewrite an unknown stored value. Physical mapping, mixed-reader compatibility, cutover activation and rollback must be approved and tested separately.

## Time policy boundary

D-148 records the later explicit Q08 approval: persist UTC/source instants with `occurredAt` distinct from `recordedAt`; staff credit uses occurrence time in the Asia/Karachi shift/day; late entry does not block today's work. Client display uses the practice's IANA zone; staff see client zone/current local time. Infer a zone only from an unambiguous existing address, without blind state mapping (split zones/DST). This contract records that approved direction without fabricating missing historical occurrence times. D-149 now explicitly approves recording a current actual action on a legacy record while unknown old submission/history fields remain blank or unknown. Preserve existing source/history and enforce current evidence, authorization and context gates for that new action; do not backfill guessed events.

`null` remains `null` for unknown legacy occurrence time or time zone. A source recording timestamp is not silently promoted into a proven occurrence timestamp. No old credit is regrouped by the new policy merely through import.

## Future gates before actual data access

1. Obtain explicit authorization for the exact read-only source, approved export fields and handling location. Do not use credentials or endpoints from inherited local config.
2. Verify schema, source revision, read grants, source foreign keys and file-reference behavior without mutating records. Keep observed source shape distinct from assumptions in old documentation.
3. Approve an additive schema/mapping and rule-version activation boundary. Reconcile old/new readers and stale writers before enabling any new writes.
4. Run a bounded dry run against an explicitly authorized snapshot. Report record counts, field-preservation hashes, unresolved references, unsupported values and unknown metadata. Output no secrets or document bodies.
5. Require zero destructive changes, zero inferred history, zero new work/credit from import, and zero missing preserved IDs/values. Duplicate hypotheses are report-only until evidence and correction approval exist.
6. Rehearse new scoped actions on synthetic clones: legacy active/no-proof evidence addition; pending replacement with valid older approval; exact-version review; upload response loss; reassignment; historical duplicate review; date/time boundary display.
7. Define rollback that retains accepted new events and old values, plus authorization and compatibility tests. Required audit persistence must be atomic with the affected new action: audit failure blocks that change and preserves its draft (D-151). A failed background effect preserves the domain update and retries only that effect, with deduplicated redacted owner diagnostics held locally (D-150). No real email is activated. A passing local rehearsal is not a production release or data-migration approval.

## Still open or deferred

- Exact old/new physical schema, cutover point, compatibility projection and operational rollback are design work.
- Unknown historical metadata stays unknown under D-149; no cleansing policy is inferred.
- Automated document-expiry collection/monitoring/OCR is deferred (D-071).
- Future task/submission distribution is deferred and OFF (P-012); accountable owner, temporary task coverage and actual actor stay distinct.
- Broader staff time/SLA metrics remain subject to their own unresolved decisions; Q08 time storage/display approval is not blanket approval of every performance metric.
- D-152–D-157 later define scoped staff-recorded pre-submission pause and high-impact permission boundaries. This mapping adds no client pause/cancellation flow, whole-case close/reopen, deletion or bulk export command. Product permission approvals authorize no actual high-impact action or live access change.
- No real notification delivery, inbound mailbox, OneDrive/Excel integration, production migration or deployment is enabled.

## Run the synthetic rehearsal

From the V2 project root:

```sh
node docs/migration/rehearsal.mjs
```

The command reads only the two neighboring synthetic JSON files and emits a pass/fail report to stdout. It accepts no arbitrary input path, writes no imported data, and performs no network request.
