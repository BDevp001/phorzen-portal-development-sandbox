# Independent payer lifecycle candidate review

**Acceptance HELD for PL1–PL3.** Candidate `25874116a82f3e2995295ef6b0ac0c2fafc24af1` on `payer-lifecycle-next-20261028` has three reproducible correctness defects. Continued isolated development is appropriate; this is not production or visual approval. The accepted first slice at `a6b1867` remains accepted within its prior scope and was not changed by this review.

Producer: `/Volumes/DevSSD/projects/Phorzen-Onboarding-Portal-V2`. Execution/evidence copy: `/tmp/phorzen-lifecycle-review-j2vyh3oc`. No source edits, checkout/branch changes, live data, cloud calls, settings changes, deployment or upload. Neither producer listener4786/4787 was requested or controlled. All test state and HTTP listeners were newly created synthetic fixtures; all reviewer listeners are closed.

## Required fixes, prioritized

### PL2 — P2: duplicate outcome detection silently accepts changed safety/proof facts

Source: `src/domain/lifecycle.ts:158–159`. The duplicate comparison covers identity, status, effectiveAt, summary and sourceSummary, but returns before validating/comparing conditionsSatisfied, contradictoryHold, finalConfirmation, writtenProofRequested or denial reason (`:162–171`).

Reproduction: record a valid immediate final phone confirmation under one externalEventId/reference/occurredAt. It activates once. Send the same real event under a new operation key, changing one field to conditionsSatisfied:false, contradictoryHold:true, finalConfirmation:false or writtenProofRequested:false. All four HTTP calls return **200**, the original outcomeId and **Active in Network**. Stored conditions remain true and hold false. A same-real-denial retry with a different reason likewise returns success without a conflict.

Consequence: an attempted correction to a material payer fact is silently ignored and acknowledged as successful. This is not an application of a newly verified hold or a second activation; the defect is the false-success response and lack of a correction conflict. The retained original event should remain immutable, but the conflicting request must fail closed.

Required fix: compare the complete relevant normalized source-event facts, including conditions/hold/proof basis/requirements/reason, before treating a different-key request as the same event. Reject conflicting real-event facts through the authorized correction/reversal path; do not silently mutate the original or simply acknowledge the old active state. Preserve identical-event deduplication, distinct genuine outcomes and administrator reversal boundaries.

Tests: five PL2 cases in `tests/independent-lifecycle-review.test.mjs` fail with missing expected SOURCE_EVENT_CONFLICT. HTTP evidence: `independent-http-evidence.json → PL2`.

### PL1 — P2: corrected outcome still shows superseded written proof as currently approved

Sources: `src/domain/lifecycle.ts:49–60` reuses the written-proof requirement on effective-date correction without resetting/binding its old completion; `:198` sets linkedEvidenceVersionId. `src/domain/service.ts:64–65` and `:336–339` count that linked approved version without matching it to the current outcome/effective instant.

Reproduction: record a future final phone confirmation (effective29October), attach accepted matching reviewed evidence to it, then record a genuine later payer correction moving the future effective instant to30October with a new event/reference. The current outcome correctly says writtenProofPending:true, its new proof task is open, and it has **zero current-outcome proof links**. Nevertheless the client requirement remains **status: approved**, approvedVersionId/linkedEvidenceVersionId pointing to the old outcome's proof. All three HTTP writes return200.

Consequence: the current document requirement falsely appears completed by evidence matched to the superseded decision, contradicting the pending-proof state and open responsibility. Backend task creation and old-proof preservation are correct; the current completion projection is wrong.

Required fix: bind current written-proof completion to an accepted evidence link for the current outcome, scope and effective instant. Retain the previous proof, immutable version and completed task in history. Do not blindly treat an old linked version or old reviewed version in the reused requirement as current proof. The ordinary same-outcome existing-proof reuse control **passes** and must remain supported; no requirement to force a duplicate upload or overwrite approved historical context is inferred.

Test: appended PL1 corrected-date case in the reviewer file fails; initial legitimate proof-reuse control passes. HTTP evidence: `independent-http-evidence.json → PL1`.

### PL3 — P2: an older routine payer status overwrites a newer actual status

Source: `src/domain/lifecycle.ts:143–148`. Actual occurredAt is recorded, but app.status is assigned without comparing the prior status event's actual time.

Reproduction: record Committee Review at28October12:40Z. Enter an evidenced In Review status from27October12:40Z late, with a separate reference/source. Both HTTP calls return200 and both actual dates remain in history, but current app.status becomes **In Review**. The newer Committee Review was replaced purely by entry order.

Consequence: current application state regresses to stale historical evidence even though the chronological history proves the newer update. The contact/outcome chronology safeguards do not cover this routine-status path.

Required fix: retain genuine historical updates without replacing a newer current status, using actual-event ordering and stable tie handling. Alternatively reject an unsupported historic-status application clearly while preserving current state; do not silently reinterpret entry time as payer-event time. Preserve final-outcome protection and existing actor/history provenance.

Test: PL3 reviewer case fails with actual In Review versus expected Committee Review. HTTP evidence: `independent-http-evidence.json → PL3`.

## Verification actually completed

- **134/134 unchanged supplied tests passed**, including all65 accepted first-slice assertions. Strict TypeScript, fresh build, source-safety, server/client syntax and **both8/8 migration rehearsals** passed. `independent-verify.txt`, `evidence/lifecycle/verification.json`.
- **13 reviewer cases:6 passed,7 assertion failures,0 runtime errors,0 skipped.** The seven failures represent the three groups above: PL2 five variants, PL1 corrected-proof context, PL3 chronology. Assertions/log: `tests/independent-lifecycle-review.test.mjs`, `independent-reviewer-tests.tap`. The initial12-case run is retained as `independent-reviewer-initial-12-tests.tap`.
- Reviewer controls passed for valid current proof reuse, future final phone activation once with written proof pending and untouched siblings, client-safe actual summary/date/reference with source/raw notes/next action/future follow-up date withheld, immutable proof snapshots after source invalidation/replacement, denied client/unassigned-staff writes without state mutation, and identical-outcome deduplication without duplicate outcome/contact/activation/notice credit.
- All three defect groups were independently reproduced through actual ephemeral loopback HTTP fixtures. `independent-http-probe.mjs`, `independent-http-probe.txt`, `independent-http-evidence.json`. These traces are reproductions, not additional passing product tests.
- Execution cleared inherited environment/credentials. Reviewer domain tests denied all OS networking; HTTP tests allowed localhost only and denied non-loopback networking. No new dependencies or external data were used.

## Isolation and preservation

**12/12 preservation/trace checks passed** in `independent-verification.json` (`independent-preservation.py`). All30 captured runtime/UI/test/script source files remain unchanged during QA; all26 integration source hashes match producer and copy. Candidate HEAD/branch remain2587411/payer-lifecycle-next-20261028; accepted branch remainsa6b1867; all168 accepted committed-file hashes match the preserved manifest. All65 accepted test sources and original public3 files remain byte-identical to the accepted commit. No Git remote exists.

Foundation-state bytes match both the integration hash and the pre-review hash. Only bytes were read for hashing: no record parsing/copying into fixtures or mutation, and no foundation listener call. All396 original-project baseline files remain present with zero nonplanning source changes; original HEAD/status match the captured baseline. Canonical planning differences are recorded separately. Runtime/UI pattern scanning found no external-resource URLs or recognized credential patterns; this is not an exhaustive secret or future-code security certification.

## Remaining boundaries

The functional lifecycle UI is explicitly an unapproved harness, separate from R6 presentation. No fresh visual, mobile, keyboard or accessibility approval is claimed here. The local identity picker is a synthetic control, not production authentication. Real document semantics, authoritative payer verification, production imports, encrypted storage, durable multi-process transactions and actual outbound delivery remain untested/disabled. Clock/audit tests establish their stated local synthetic behavior, not production operational safety. The supplied recovery tests intentionally permit a successfully persisted explicit post-repair business command to clear the audit latch as well as the admin recovery command; this review does not certify an admin-exclusive repair latch.

No accepted profit/finance work or other source project was changed. This report authorizes no deployment, live source action or production release.
