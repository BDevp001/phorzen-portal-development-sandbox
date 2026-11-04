# Role-aware local journeys checkpoint

Status: verified producer checkpoint in an independent workspace and Git branch.
Independent journeys review and visual approval remain separate gates.

Workspace: `/Volumes/DevSSD/dev/Codex/2026-10-28/task-7/phorzen-v2-journeys-next`.
Branch: `journeys-next-20261028`, based on independently accepted operations commit
`c31595d`. It has independent Git objects/index and no remote. The accepted producer
in `/Volumes/DevSSD/projects/Phorzen-Onboarding-Portal-V2` stays unchanged.

## Concrete completed slice

A neutral functional workbench now connects client, staff and admin screens to
accepted services through a versioned, replaceable presentation contract.
No visual demo assets are reused or accepted by this checkpoint.

- Client: requested document upload, exact saved version history, application
  readiness, actual completed payer updates/reference, expandable client-safe
  detail, and same-thread support replies/reopening.
- Staff: current work, externally received synthetic documents on behalf of the
  client, exact-version approve/return, actual initial submission and proof-supported
  payer follow-up, and support reply/resolve. Actions follow current scope; a covered
  follow-up grants only its exact task action without sibling readiness or new-task
  authority.
- Admin: the same authorized work, redacted simulated outbox failure/retry and a
  read-only local configuration view. An effect retry preserves the saved business
  action and cannot perform live delivery. Required-audit recovery remains explicit.
- Recovery: editable drafts stay in memory. An unconfirmed synthetic command and
  its operation key survive this tab's reload in sessionStorage. Recovery runs before
  retry; an explicit retry uses the identical command/key. A confirmed save whose
  refresh failed remains confirmed. No editable draft is put into localStorage.

The interface is deliberately a functional harness. The separate design effort can
replace its presentation while retaining the contracts and accepted command gates.
Production identity/authentication and real records are unavailable.

## Stable contracts

`src/presentation/workspace.ts` exports the pure read projection:

`workspace(state, actorId, {practiceId?, screen?, auditBlocked?})`

Journeys-only `GET /api/workspace` returns `contractVersion:1`, explicit synthetic
local environment flags, authorized practice choices, permitted navigation, current
screen, safe domain-view data and bound action descriptors. Client/admin-only screen
boundaries and current practice/task grants are checked on every read. Reading it
creates no event, task, receipt, credit, effect or migration.

`public-journeys/commands.mjs` is a fixed transport adapter. Target, version, task,
thread and job identifiers bind to the server descriptor rather than editable form
fields. The accepted `/api/command` domain service remains the write authority.
The browser uses textContent/native forms and same-origin requests; no external
URL or integration destination is configurable.

Existing domain source under `src/domain/` is unchanged from accepted `c31595d`.
The five unresolved policies and disabled routine task distribution remain unchanged.
The new presentation contract does not become a database/import authority.

## Run and verify

Run `./start-journeys.sh` for `http://127.0.0.1:4792`.
It owns only this workspace's `data/journeys-state.json` and related lock/failure
files. Existing accepted fixtures and listeners are never used as test input.

Using the bundled Node runtime:

- `node scripts/verify.mjs --journeys`: **290 tests pass** (all 262 accepted producer
  assertion sources unchanged, plus 28 new contract/handler/transport cases), strict
  TypeScript/build/safety/syntax checks, and all four offline 8-case rehearsals.
- `node scripts/journeys-browser.mjs`: **10 browser workflow checks pass** through
  installed Chrome in a fresh ephemeral profile and a fresh loopback fixture. All
  browser application requests outside that fixture origin are blocked. No browser
  or package is downloaded and no existing profile is used.

The browser run exercises invalid-date draft retention, dropped POST and recovery
responses followed by reload, exact-version review, initial submit/follow-up,
client-safe history, support waiting/resolve/reopen, audit persistence failure with
explicit identical retry, effect-only outbox retries, readonly configuration and a
390px viewport. It creates one initial submission and one actual follow-up.

Evidence: `evidence/journeys/verification.json`, `browser-verification.json`, and
`browser-client-history.png`. Earlier harness-locator diagnostics are retained under
`evidence/journeys/attempts`; the completed browser result is successful.
The offline schema/mapping/rehearsal is under `docs/migration/journeys`.

## Remaining boundaries

This checkpoint authorizes no live identity, real document, PHI, cloud connection,
notification delivery, import, push, deployment, payment, deletion or credential
reveal. N02/O03/Q06/R06/credential-reveal decisions remain explicit unavailable gates.
Actual support calendar editing, broader administrative workflows and final design
integration are separate slices, with their existing approved/unresolved scopes.
