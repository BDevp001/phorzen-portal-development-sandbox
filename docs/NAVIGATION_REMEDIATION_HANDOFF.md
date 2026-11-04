# Back/Forward navigation remediation

Status: producer-verified isolated local candidate; independent review pending.
Workspace: `/Volumes/DevSSD/dev/Codex/2026-10-28/task-7/phorzen-v2-navigation-remediation`.
Branch: `portal-history-remediation-20261028`, based on runtime checkpoint `11b7daa`.
Original consolidation/runtime source and every earlier accepted commit remain
unchanged in their separate workspaces. This repository has independent Git objects
and index, no remote, no copied state or environment file.

## Fixed behavior

The functional portal now keeps authorized identity, practice and screen IDs in a
same-origin query route. Normal screen/identity/practice changes push one entry
after their server response has been validated. Initial load replaces its current
entry, so Back can leave the app normally. Ordinary save refreshes do not create
entries or delete the Forward stack. Back/Forward traverse existing entries and
restore the corresponding context; reload resumes that route rather than resetting
to client home. Fragment anchors are not treated as screen/privilege parameters.

Every traversal fetches the current authorized workspace. URL IDs select only the
local synthetic context; they confer no new access. Unknown/ambiguous route fields,
forbidden screens and revoked contexts fail closed, clearing old workspace/actions
instead of displaying cached privileged data or silently changing identities.
The route stores no draft, command, reference, document content or credentials.

Navigation closes an open modal while preserving its existing scoped in-memory
draft. Unconfirmed commands keep their original actor/key/payload in the existing
session recovery mechanism. Traversal itself neither retries nor cancels a domain
command. Explicit recovery still requires the accepted matching J1 confirmation.
The API/result/recovery validators, `postPending`, recovery controls and domain
services remain byte-identical to their accepted versions.

Requests carry a navigation generation. A superseded response cannot render a
previous screen or push it back into history after Back has moved elsewhere.
Location changes are checked even before a later popstate callback is delivered.
History restoration rechecks scope and disposes feedback observers across changed
contexts. A restored cached page refreshes current authorization and quietly
hydrates feedback. No unload veto, forced Forward/Back, repeated push on traversal
or exit trap is installed.

## Verification

- **436/436 assertions pass**, zero failures/skips: all417 prior assertion sources
  unchanged plus19 route/parser/race/authority cases. Strict typecheck/build,
  source safety and syntax checks pass; six offline rehearsals pass8/8 each.
- **12/12 new real Chrome navigation checks pass**: screen/role/practice
  Back/Forward, cold reload/deep link, preserved draft, uncertain-key retention,
  explicit exact retry and Forward-stack preservation, delayed-response race,
  revoked access, forged/ambiguous routes and legitimate cross-document exit/return.
- Existing browser suites pass against this fix: **10 workflows,14 acknowledgement
  fault cases,10 feedback checks**. The feedback runner's prior observation of
  broken Back is replaced by a Back/Forward restoration assertion; its other
  checks remain. Total browser checks:46, with no page errors.
- All executions use fresh synthetic fixtures/profiles. The normal supported
  `require_escalated` path was approved; each process clears inherited credentials
  and denies remote networking at the OS profile. Browser access is restricted to
  its own ephemeral loopback origin/local IPC. No existing producer state/listener
  is a test input; billing4198 and the original portal are not targeted.

Run `node scripts/verify.mjs --consolidation --navigation` with the installed runtime.
Browser runners: `navigation-browser.mjs`, `portal-browser.mjs`,
`portal-ack-browser.mjs`, `portal-feedback-browser.mjs` under `scripts/`.
The prepared `start-portal.sh` remains local-only; tests leave no persistent portal
listener. No dependency installation, production/configuration change or push occurs.

## Evidence and remaining gate

`evidence/navigation/verification.json` contains the full436-test report and
rehearsals. `browser-verification.json` contains the12 navigation scenarios;
`browser-regressions.json` contains the other34 cases and their exit codes/logs.
`preservation.json` records protected source/state hashes, original372 nonplanning
hashes/HEAD/status, and unchanged domain/J1/feedback contracts.

Independent review of this exact candidate is the remaining acceptance gate.
R10 visuals, full product controls for API-only operations, real auth/storage/data,
delivery/payments and production release remain separate scope. Existing ready
data/copy-paste preparation is preserved; no duplicate data UI or payer automation
was built as part of this navigation fix.
