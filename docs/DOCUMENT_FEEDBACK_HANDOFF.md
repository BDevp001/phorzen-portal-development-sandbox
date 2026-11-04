# Document feedback contract candidate

Built independently from accepted operations `c31595d` on branch
`document-feedback-next-20261028`, in
`/Volumes/DevSSD/dev/Codex/2026-10-28/task-7/phorzen-v2-document-feedback-next`.
J1 candidate `7b02d26`, held journeys `54606c0` and accepted operations remain
unchanged. No J1 source or visual assets are copied into this slice.

## Contract

`documentInteractions(state, clientActorId, {practiceId?, after?, limit?})` exposes
only committed canonical `document.received` and explicit approved
`document.reviewed` events, under distinct names `DocumentReceived` and
`StaffDocumentApproved`. `id === sourceEventId`; both names carry exact requirement
and version identity, UTC occurred-at/recorded-at and fixed client-safe labels.
They never create additional domain events, receipts, staff credit or notices.
No new state schema or persistence writer is introduced.

Current client/practice authorization is checked on every read. Staff/admin/task
coverage identities cannot read the client feed. Raw summaries/notes, evidence
payloads, uploader/reviewer identities, filenames, future work and internal scopes
are excluded. Current disposition and `currentlyApproved` accompany historical
events, so an old approval is not represented as the current evidence gate.

Persisted append order governs pagination, not occurrence date: late-entered work
does not disappear behind an already observed cursor. A cursor is an exact visible
source event ID. Unknown, moved or out-of-scope cursors fail closed with
`STALE_FEEDBACK_CURSOR`; callers must resynchronize history. Missing/ambiguous
legacy decision data is never backfilled into approval feedback. Duplicate source
events for the same type/version fail closed with `FEEDBACK_INTEGRITY`.

The HTTP boundary is `GET /api/document-interactions?actorId=client-avery` with
optional `practiceId`, `after`, `limit` (integer1–100, default50). Only the new
`document-feedback` server mode exposes it. Earlier API modes keep it disabled.
`./start-document-feedback.sh` runs at `http://127.0.0.1:4795`, with its own new
synthetic file `data/document-feedback-state.json`. Root returns a contract
descriptor; no old harness or unapproved redesign is served in this mode.

## Consumer / notification boundary

This is a replayable read contract, not a delivery acknowledgement. Re-reading
without a cursor returns the same canonical identities; it does not create fresh
events. Store the last successfully handled cursor per identity/practice/contract
version; deduplicate UI handling by `sourceEventId`, not HTTP request/key/time.
Initial load, lost cursor or stale-cursor resync is **history hydration**, never an
instruction to replay celebrations or send alerts. Process pages in order; advance
the cursor only after the page is successfully handled. A crash between rendering
and cursor save requires the same-ID deduplication at the actual consumer boundary.
This feed does not claim exactly-once browser rendering or delivery.

Receipt remains receipt even if review happens before polling. Approval feedback
requires the distinct saved approval event. A returned/voided/invalid historic
version must not produce a current-approval celebration. This contract reports
`currentlyApproved`; the visual worker owns its presentation and resync behavior.
Matching late written proof is not a second application-approval alert D-135.
The document feed does not manufacture such an alert or change payer outcomes.

`delivery:'none'` and `creditSource:false` are fixed. Existing local mock outbox
and failure semantics remain unchanged. Mapping an interaction to an actual
notification requires a separately reviewed notification policy/consumer; this
slice does not mark any email/push sent, create a recipient or activate a channel.

## Verification / limits

**293/293 supplied tests pass** (262 accepted-base assertions unchanged plus31 new feedback/HTTP/schema/provenance cases); strict typecheck/build and source safety pass. All four offline rehearsals pass8/8.

Run `node scripts/verify.mjs --document-feedback` with the installed local runtime.
It builds/types checks, scans for unsafe source/config, runs all supplied tests,
and inspects four fixed synthetic migration contracts. New domain/store tests
cover atomic failure, exact/cross-key retry, restart, version replacement,
historical invalidation, late entry, pagination, changed authority, privacy and
read-only polling. Fresh real HTTP fixtures exercise command→feed→review→feed,
failure→recovery and previous-mode isolation. Existing listeners/state are not
test inputs. Schema and fixed read-only mapping rehearsal are in
`docs/migration/document-feedback`; there is no importer.

Independent acceptance is pending. Presentation aliases are ready for review;
visual celebration, durable client consumer, service-notification policy mapping,
real auth/files/data/delivery and production integration remain separate gates.
The coverage map is `APPROVED_FEATURE_COVERAGE.md`.
