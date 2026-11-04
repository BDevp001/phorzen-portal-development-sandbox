# Local payer/application lifecycle checkpoint

The repaired foundation has qualified independent acceptance for synthetic local use,
recoverable on `accepted-first-slice-20261028`. This expansion awaits its own independent
review. Foundation HTTP mode rejects payer commands; lifecycle mode has a separate
listener, state file and clock.

This is a domain-and-adapter checkpoint. The owner rejected the R5 presentation except
the bottom billing pill. A separate worker owns the new R6 design. `public-lifecycle/`
is an **unapproved functional harness**, isolated from the first-slice `public/` QA
surface. No visual direction is locked into the domain or API contracts.

## Run without disturbing first-slice QA

```sh
cd /Volumes/DevSSD/projects/Phorzen-Onboarding-Portal-V2
./start-lifecycle.sh
```

The lifecycle harness runs at `http://127.0.0.1:4787` with its own
`data/lifecycle-state.json`, lock and failure sink. The existing foundation listener,
`data/local-state.json` and first-slice evidence remain in place. No QA state is reset,
copied or reseeded by this command. Each state file has one exclusive writer.

## Implemented domain behavior

- Initial submission records one actual instant, method/reference and exact reviewed
  sent-version snapshots. A later file replacement cannot rewrite those snapshots.
  Preparation, status selection and supplemental responses do not add initial credit.
- Completed payer contacts require a real reference or normally reviewed scoped file.
  A phone tracking/case ID qualifies without extra substantive explanation. Multiple
  actual contacts remain in each application’s dated client-safe history. Internal
  source/notes, next action and future follow-up dates are excluded server-side.
  Late historical contacts cannot replace current tasks/deadlines; same-event factual
  corrections fail closed while activity-correction authority remains unresolved.
- Additional document requests explicitly identify their affected step. Staff extras
  default non-blocking. Only a declared true prerequisite gates initial submission or
  activation. A post-submission response holds only that response; it does not reset
  status, original send date or sibling applications. Receipt/review uses the existing
  normal version gate. Actual supplemental sending is recorded separately once.
- Payer approval remains distinct from in-network participation. Verified final phone
  confirmation needs a payer reference, final confirmation, exact scope/effective
  instant and an explicit written-proof request. It creates one same-owner proof
  responsibility. Upload and review alone do not claim matching final written proof;
  exact scope/effective-instant confirmation is a separate evidence-link decision.
- The local activation clock runs only in lifecycle mode. It activates a current,
  verified final outcome once when its effective instant is reached, its declared
  conditions are met, and no hold, pause or outstanding activation gate applies.
  Activation is audited as a system event, with no contact/submission credit.
  Authoritative scope drift blocks automatic activation without rewriting history.
- Matching reviewed written confirmation attaches additively. Original payer reference,
  outcome, effective date, submission and historic versions remain. There is no second
  unchanged approval notice and no extra contact/submission credit.
  Superseded outcomes cannot consume current proof work. Corrected confirmations retain
  one linked responsibility through upload/review. Document-backed contacts, outcomes
  and matching evidence preserve immutable reviewed-proof snapshots.
- Exact new-event identity prevents duplicate outcomes at entry. Different factual
  dates/proof are retained; no historical heuristic cleanup occurs. A contradictory
  prior payer decision requires admin approval/reason. Natural Approved→final active
  progression adds no routine admin gate. Generic status controls cannot bypass it.
- Required-audit failure blocks the atomic domain/clock commit. A separate fixed,
  redacted recovery latch survives restart and blocks automatic retry until an explicit
  repaired user action succeeds. Optional notification failure still retries only its
  local effect. No email is sent.
  A dedicated admin recovery retry avoids inventing other business work just to resume
  the local activation job; it keeps the original eligibility and audit gates.

`src/domain/lifecycle.ts` owns these commands; it does not import the UI, HTTP server,
database or delivery SDK. `State.payer` is additive/optional. Reading an older local
state or running the clock does not manufacture missing historical submissions,
approvals or activation dates. Source scope IDs are distinct from display names.

## Boundaries and remaining work

The local harness uses supplied exact UTC instants; it does not choose an unapproved
date-only timezone policy or new scheduling intervals. No new default is inferred for
unresolved waiting-time, support follow-up, activity-correction, legacy-scope response
or credential-reveal questions. A client future follow-up date is never exposed.

Actual payer withdrawal, full corrected resends, contract-sign/return episodes,
renewals, dependency graphs across applications and historic deduplication correction
are not enabled commands in this checkpoint. High-impact deletion/export/close and
live infrastructure remain disabled. Existing legacy active records can receive
current contact/evidence without guessed first-submission or activation history;
the unimplemented legacy transition path fails closed.

The migration files under `docs/migration/lifecycle/` are offline synthetic contracts,
not an importer. Production data, credentials, environment files and config are absent.
There is no Git remote, push, cloud write or outbound delivery.
