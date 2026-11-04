# Local lifecycle compatibility and rehearsal contract

This contract covers the next local V2 payer-lifecycle slice. It is separate from the preserved first-slice QA/evidence and from any actual migration. The adjacent fixtures are synthetic. No old database, real record, file, secret, endpoint, live payer action or delivery channel is accessed.

## Approved behavior and scope

The implementation must enforce the latest accepted decision text, not every example in historical scenario documents. Relevant approvals: D-068; D-074–D-078; D-081–D-082; D-088–D-094; D-097; D-100–D-101; D-106; D-118; D-135; D-145; D-148–D-149. The later local-development authorization permits synthetic implementation only. It does not authorize a production import, schema migration, send, push or deployment.

The separate accountabilities remain: one accountable staff member owns the practice; application work and actual completion actor are distinct; task distribution stays OFF. A lifecycle event is scoped to one authoritative application identity. Matching payer/provider display names do not expand that scope or merge applications.

| Source observation or action | Local domain contract | Preservation constraint |
| --- | --- | --- |
| Existing application identity and provider/payer/plan/state/location references | Stable application ID and explicit scope references where available | Do not recreate IDs, merge by display strings, invent missing plan/location identity or cascade a partial outcome to sibling applications. |
| Legacy lifecycle status | Exact stored `status` observation | Preserve original text and history, including unknown strings. Import or initializing optional lifecycle state cannot generate historical transitions. |
| `network_participation` | Independent participation value | `Approved` or a received contract does not imply present in-network participation. Lifecycle status and participation require their own supported meanings. |
| First actual sending | Immutable initial-submission observation plus one prospective action event | Preparation is not sending. Gate true prerequisites only for the dependent application; optional requests or approval-only dependencies do not block initial sending. Count the actual initial submission once, preserve actual method/date/reference/evidence, and do not send anything externally in this local slice. |
| `submitted_at` | Original source timestamp or unknown | Later tracking, proof, supplementary material, status changes and full resends never replace this value. A missing legacy date stays unknown; do not invent a past date from a new letter or first new-system event. |
| Additive references and evidence | Multiple immutable evidence references with purpose/source and application scope | Preserve phone/tracking/document evidence together. No last-write-wins clearing of older proof modes. Use an approved exact document version and its historical context when required. |
| Exact documents actually sent | Immutable sent-version binding or snapshot | Preserve version ID, origin/context, approval observation and digest/file identity as recorded at sending. A later replacement or placement correction must not mutate what the prior submission says was sent. |
| Qualifying follow-up | Actual interaction event with occurrence time, channel, application context and proof | Tracking/case ID alone can qualify on a real call (D-077). No response/Left message is not a qualifying completion. Unsupported notes remain internal discrepancy, with no verified credit or lifecycle inference. |
| Early actual payer response | Resolve only matching follow-up occurrence | Preserve original schedule and response context; create the next applicable work once. Unrelated deadlines continue. No submission count changes. |
| Additional-document request | Specific scoped request/response with known deadline | Reuse suitable reviewed evidence or client/staff upload through normal review. Receipt moves responsibility to staff review; it does not approve evidence or send a response. Hold only affected work. |
| Actual supplemental response | Separate response event linked to original request and exact reviewed versions | Completes that response work once and creates applicable next work once. No first/full-resubmission count, no resetting original `submittedAt`. |
| Actual full corrected resend | Separate resubmission event with factual instruction/correction context | Review affected corrections and true gates, preserve unchanged valid items and original sending history. Count only actual full resend once; a changed status/dropdown or supplemental response is not a resend. |
| Actual payer denial | Scoped factual outcome/date/reason/evidence | Replace obsolete awaiting-decision work with targeted denial review; retain deadlines/history. No automatic resend, refund, replacement payer, deletion or practice closure. Internal document return is not payer denial. |
| Payer approval | Supported scoped approval | Keep contracting/acceptance/activation obligations when applicable. Approved alone is not completed service or present participation. Direct final outcomes need no fabricated intermediate stages. |
| Contract original, signature and actual return | Separate immutable versions and actual return event | Upload is not signature; signature/return alone is not activation. No authority for staff to sign and no new signing service is inferred. Preserve original/signed files, tracking and prior proof. |
| Referenced final phone confirmation | Final confirmation basis with actual call provenance/reference, exact scope and effective date as available | D-100 amends the file-first gate for this exact case. Keep written-proof request pending with one same-owner task. No routine second owner/admin approval, no unsupported note accepted as final proof. |
| Verified effective date reached | Prospective activation event from verified final scope/conditions/no contradictory hold | Activate once without extra routine confirmation. If conditions or hold prevent activation, keep exact affected work open. Date correction retains old/new history and supersedes obsolete scheduling; no fake elapsed progress or new contact/submission credit. |
| Later matching written confirmation | Add evidence and client-safe receipt history; resolve matching written-proof work | Confirm normal review and an actual match to the accepted scope/date/outcome. Preserve active state, original dates/references and counts; no second unchanged approval alert or new contact credit. Contradictory or unreviewed evidence cannot use this quiet-match path. |
| Prior final outcome overturned | Evidence may be recorded separately; final reversal requires admin approval | Preserve original outcome, incoming evidence, reason and approving actor/time. A supervisor's whole-practice reassignment permission does not confer final-reversal authority. |
| Duplicate payer outcome attempt | Idempotent command and exact same-real-event identity | Verify the same application/scope, date and evidence for the same real payer event. Same day/payer/status alone is insufficient. Preserve historical originals and correction audit; do not silently delete duplicate hypotheses. |
| New action on legacy unknown history | Current actual action recorded prospectively | Leave unknown historical submission fields/events blank or explicitly unknown under D-149. New evidence does not certify old history. Do not infer first-ever or full resend solely from absence of a new-system event. |
| Client history | Dated plain-language actual summary/reference with optional safe detail | Preserve multiple scoped contacts and corrections. Raw notes, future follow-up dates/schedules and internal proof details stay internal. |
| Occurrence versus recording | UTC/source instants stored separately | Use actual occurrence for staff credit in Asia/Karachi; keep recording time/actor. Late entry does not block current work. Client display uses practice IANA zone; do not guess a zone from state alone. |

## Optional lifecycle state and first-slice compatibility

The next implementation may add optional `State.payer` as a local additive domain boundary. Loading an older first-slice synthetic snapshot without it must still work. Initialization must be side-effect free: no generated historical submission, approval, follow-up, notice, task or credit merely because an existing application has a lifecycle status.

The first-slice `readiness` result counts reviewed document requirements. It is not a complete permission to submit or activate. Lifecycle services must separately check scoped initial-submission dependencies, approval-only dependencies, pause, actual hold and final conditions. Reaching readiness never automatically performs an external send.

First-slice document version numbers belong to origin histories. Placement correction can create equal version numbers in the target context, so current-context order is distinct. Preserve an exact sent snapshot rather than following the current requirement placement or choosing a version solely by number. Historic approved evidence stays protected.

## Future import gates

No importer is enabled here. A future explicitly authorized read-only mapping must verify stable IDs/foreign keys, exact legacy strings/nulls, file/version references, evidence coexistence and status/participation distinction. Preserve historical totals separately from prospective lifecycle counters. Report unsupported or ambiguous data without repair, backfill or inferred credit.

Before any later cutover, separately approve and rehearse physical schema, legacy read compatibility, old-writer behavior, rule-version boundary, bounded export fields, protected storage and rollback that retains accepted writes. Required audit and affected domain change must commit together; failure blocks that change and preserves its draft. Retry failed external effects independently of successful business records. None of these local contracts enables live operations.

## Open design boundaries

- Exact recurring follow-up intervals and escalation thresholds are not invented by this slice.
- Effective-date-only input needs an explicit accepted timezone/date interpretation before conversion to an activation instant; midnight UTC is not an assumed business rule.
- A historical status string is an observation, not proof of a complete old event chain.
- A declared historic action classification is attributable context, not newly verified old history.
- No automatic expiry engine, appeal module, global payer-document mapping, client post-submission cancellation, real signature service or deferred task-distribution feature is introduced.

## Verification

`node docs/migration/lifecycle/rehearsal.mjs` checks the fixed synthetic contract only. It does not call the lifecycle implementation, connect data, import files or mutate the source fixture. The concrete next-slice domain integration tests are in `tests/lifecycle.test.mjs` (32 scenarios passed during this task). They cover the enabled local initial-send, follow-up, document-request, supplemental-send, outcome, matching-confirmation and activation paths, including permissions, privacy, idempotency, exact sent snapshots and legacy compatibility. Actual full-resend and external-send commands remain disabled; their approved compatibility requirements above are future contracts, not a claim of implemented resend or live delivery. Contract signing/return is also retained as a future mapping boundary rather than a newly enabled signature service.
