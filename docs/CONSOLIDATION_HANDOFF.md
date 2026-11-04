# Consolidated local V2 base

**Later runtime supplement:** the standard approval path completed all12 retained
socket assertions and34 post-merge browser checks with unchanged product code.
See `RUNTIME_VALIDATION_HANDOFF.md`. The restricted-run limits below describe the
original checkpoint and are preserved as history, not current producer blockers.

The accepted J1 commit `7b02d26` already contains the accepted document, lifecycle
and operations services in its ancestry. They are not separate service writers.
This branch consolidates their execution into **one portal entry point, one
synthetic store, one role-aware shell and the accepted J1 confirmation protocol**.
It does not merge the original portal or any real database.

Workspace: `/Volumes/DevSSD/dev/Codex/2026-10-28/task-7/phorzen-v2-portal-consolidation`.
Branch: `portal-consolidation-20261028`, independent Git objects/index, no remote.
`./start-portal.sh` opens `http://127.0.0.1:4796` with its own new
`data/portal-state.json`; all earlier producer fixtures/listeners are preserved.

## What coexists here

| Accepted source | Same store/domain/API | Current shell coverage |
| --- | --- | --- |
| Document first slice `a6b1867` | Request, portal/email-on-behalf upload, exact-version approval/return, replacement/placement, readiness/milestones/history, atomic audit and recovery | Request/upload/exact review/return forms and client history; privileged replacement/placement use the API |
| Lifecycle `eda0706` | Initial send, proved follow-up, scoped supplemental blockers/send, status/outcome, automatic verified activation, later written-proof matching and protected provenance | First send/follow-up, application projection and safe history; supplemental/outcome/proof execution uses the API |
| Operations `c31595d` | Whole-practice transfer, exact urgent leave coverage, support links, renewal/maintenance/admin reminder, preserved actual-actor credit | Tasks/support/current authority/operations projections; transfer/coverage/link configuration/renewal execution uses the API |
| Journeys/J1 `7b02d26` | Workspace/action contract, same-origin commands/recovery with matching actor/key protocol and persisted result | Client/staff/admin journeys, retained drafts/uncertain intent, validated exact retry, local admin outbox and read-only configuration |
| Feedback `0399a97` | Qualified accepted read-only contract, merged here without replacing J1 | New local observer hydrates/resynchronizes and dispatches stable per-version custom events; no celebration design or real delivery |

The current shell is a functional harness. R10 remains separate. API coverage is
not a claim that every approved operation already has a complete product screen.
No new policy, auth model, security configuration or live integration is introduced.
The accepted domain modules, workspace, HTML/CSS and command mappings remain byte-identical to J1. The shell app adds only the feedback import and synchronization wiring; the accepted API/acknowledgement/result/recovery/postPending logic is byte-identical, checked against the retained commit.

All source commits remain recoverable in local named refs:
`source-accepted-first-slice`, `source-accepted-lifecycle`,
`source-accepted-operations`, `source-accepted-journeys`, and
`source-feedback-pending-qa` (historic name) and `source-accepted-feedback`. The feedback merge follows its qualified independent contract acceptance. Component acceptance does not accept this combined candidate. All original accepted source branches are untouched.

## Integrated verification

Fresh workflows cross the actual shared Node HTTP request handler and atomic store boundaries, not mocked domain replies. After the reported bind denial, combined tests use in-process request/response streams and do not bind sockets. Each successful command/recovery must retain matching protocol1
actor/key, boolean replay status and exact persisted result. They cover:

- Client support/request/upload → stable linked action → staff exact review →
  initial send/follow-up → client-safe history → admin deduplicated effect failure
  and effect-only retry, without another submission or follow-up.
- Referenced phone final confirmation → verified-date activation → emailed proof
  review/matching → completed proof task → admin maintenance opt-in/reminder →
  actual renewal work, preserving original enrollment and avoiding a second outcome alert.
- Supervisor exact urgent coverage → actual covered action → whole-practice
  transfer → new shell owner/current permissions, with original actor credit intact.
- Atomic audit failure → no saved version/receipt → validated unknown recovery →
  explicit identical-key retry once. No automatic unlogged commit.
- Actual initial submission credit remains separate from status observations,
  approval, final confirmation and effective activation.

All original345 tests remain byte-identical. The unchanged accepted browser
workflow/fault assertions also run against portal-mode copies of their runners;
the original runners remain preserved. Before feedback integration, all351 tests and10 Chrome workflows passed in the accepted-base portal preparation. That evidence is explicitly labelled pre-feedback. Combined browser/fault execution is not rerun after the bind restriction. File/direct tests use fresh fixtures; no bind escalation or alternate listener is used.
No old producer state is test input. Reports: `evidence/consolidation`.

`node scripts/verify.mjs --consolidation` includes strict typecheck/build, safety,
all retained regression tests and six offline migration/compatibility rehearsals. Add `--file-only` in the current restricted environment: 12 socket-bound cases are explicitly excluded/unverified, never called passing. The report sets `fullyVerified:false`. The new
analytics rehearsal preserves ambiguous legacy activity labels/start times as
unknown. Parent-supplied research aggregates are context, not imported source rows
or a claimed historical send total. See `docs/migration/analytics` and the coverage map.

## Remaining gates, by owner

| Gate | Requires user input now? | Next work |
| --- | --- | --- |
| Independent review of this consolidation and cross-module tests | No | Parent/reviewer verifies exact commit and preservation |
| Feedback0399 and consumer integration | No policy input | Contract qualified accepted and merged; direct/in-process checks pass. Combined socket/browser execution and independent consumer review remain pending |
| Complete shell controls for already accepted operations/lifecycle APIs | No new policy for existing rules | Bounded functional UI implementation after this consolidation checkpoint; preserve J1 matching-result semantics |
| R10 design handoff and visual approval | Separate design/user gate | Keep assets separate until its explicit handoff/approval |
| N02/O03/Q06/R06/credential reveal | Yes, only to implement those undecided features | Keep those actions/settings unavailable; they do not block accepted flows |
| Intake/provider/address/package/checklist/resend/contract/admin-lifecycle backlog | Some configuration/validation details, not blanket reapproval | See coverage map; implement approved slices with explicit synthetic configuration, no inferred defaults |
| Real identity, file storage, import, delivery, payments and deployment | Correct access/configuration and explicit activation/release authorization later | Remain disabled; no production-ready claim |

No user decision is needed to complete the accepted local consolidation itself.


## Actual feedback consumer

`public-journeys/document-feedback.mjs` is wired to the existing client workspace refresh only when the portal advertises the local feed. It dispatches `phorzen:document-interaction` with an immutable client-safe `DocumentReceived` or `StaffDocumentApproved` detail. There is no visual celebration handler, background polling or notification sender. Receipt never implies approval. Historic approvals dispatch current-approval feedback only while `currentlyApproved` remains true.

Initial load/reload, new identity/practice context and stale-cursor resync hydrate without dispatching old events. Cursor/event-ID state is namespaced by identity, practice and contract version. Only opaque IDs/scope are retained locally, not drafts, files, event text or credentials. Each page is validated and handled before cursor advancement; failed handlers retry the unhandled item while same-session source-ID dedup protects already handled items. Current context is rechecked across async reads/handling; disposed scopes cannot dispatch. Local storage/read failure cannot roll back a domain save or clear its pending command.

This does not claim exactly-once rendering/delivery: a browser crash before durable cursor write has normal consumer limits; reload safely hydrates history instead of replaying celebrations. The UI worker must preserve these semantics when adding visuals. New operations forms also need explicit complete-result cases in the J1 validator before exposure; do not replace its default rejection with a generic success rule.

## Current evidence limits

The feedback independent report explicitly could not start its OS wrapper or bind loopback. Its281 supplied direct cases and8 added reviewer assertions passed; twelve HTTP cases were unverified. This consolidation does not bypass that denial. The accepted-base pre-feedback351/351 and10 Chrome checks are producer evidence only and do not prove the merged consumer. Current combined checks use file/direct/in-process HTTP; socket tests and post-merge Chrome/fault/back-navigation runs remain unverified until a permitted environment is provided. The earlier functional shell also retains its documented lack of URL-backed SPA Back navigation; no new history-routing claim is made.

Launch at127.0.0.1:4796 is prepared by `start-portal.sh` but has not been attempted after the bind restriction. The code is runnable in a permitted local environment; this handoff does not claim a consolidated listener is currently running. No user policy decision blocks the code consolidation. Independent combined review and a permitted socket/browser verification environment are implementation/execution gates.


## Verified checkpoint totals

**405 executed assertions pass, zero failures**, including the union of retained component assertions,22 observer cases,8 cross-module/coupled checks and11 unchanged independent-reference assertions rerun by this producer. Twelve retained socket-bound assertions were deliberately not executed under `--file-only`; the full retained union is417. Node reports zero skips because the restricted verifier excludes the two socket-only files and filters the three socket tests in the mixed file; its JSON explicitly lists all12 as unverified and sets `fullyVerified:false`. This is not a full-suite or independent combined acceptance claim.

Strict typecheck, build, source safety and all syntax checks pass. Six fixed offline rehearsals pass8/8 each. The entire original345-test source set and the feedback31-test source set are preserved unchanged. The three coupled J1 and eight feedback reviewer fixtures are retained byte-for-byte at the project root and included in the verifier. All accepted source workspaces, their saved files and original372 nonplanning hashes/HEAD/status remain unchanged.
