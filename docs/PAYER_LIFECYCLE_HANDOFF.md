# Payer lifecycle candidate · independent review handoff

Status: producer-verified local synthetic candidate; **independent review pending**.
The first-slice acceptance does not cover this expansion, production or visuals.

The accepted foundation is recoverable at commit
`a6b186777ea9efb2d4e24117da8392144e54b2f7` on branch
`accepted-first-slice-20261028`. Its independent report is preserved in
`docs/reviews/first-slice-independent-review.md`. The next source is on the separate
`payer-lifecycle-next-20261028` branch. No Git remote or push is configured/performed.

## Execution boundary

Run `./start-lifecycle.sh` from this V2 project to serve the functional harness at
`http://127.0.0.1:4787`. It owns only `data/lifecycle-state.json`, its lock, recovery
latch and redacted failure sink. The foundation listener/state at port4786 remain
separate. Foundation HTTP mode refuses `payer.*` commands even after loading expanded
source. No old state, real records, environment files or credentials are copied.

The harness is explicitly unapproved presentation. R5 was rejected except the billing
pill, and a separate worker owns R6. Domain commands do not import any presentation.

## Implemented review targets

1. Record an actual initial send only after its exact required versions were reviewed.
   Preserve sent-version snapshots, original instant and once-only initial credit.
2. Record proof-backed payer contacts, including phone reference-only completion.
   Duplicate entry has no new credit; changed facts under the same real event fail
   closed. Late historical entry keeps actual occurrence/credit day and cannot replace
   newer open work/deadlines. Client history excludes raw source, notes and schedules.
3. Create an application-specific payer document request, non-blocking by default.
   Explicit submission/activation prerequisites affect only their declared gate.
   Supplemental receipt/review/sending never resets original submission or siblings.
4. Record a verified final referenced phone confirmation with written proof pending.
   Preserve one same-owner responsibility, actual scope and effective instant.
   Future, held or scope-mismatched outcomes cannot claim present active participation.
5. Let the local clock activate eligible final participation once. It records a system
   event without contact/submission credit. Required-audit failure blocks atomically;
   its recovery latch survives restart and prevents an automatic unaudited retry.
   An admin-only audited recovery command retries eligible work after repair without
   creating dummy business activity or bypassing proof/conditions. Foundation mode
   refuses this maintenance command as well as payer commands.
6. Upload/review matching written proof and link it to the current exact outcome/scope/
   effective instant. Preserve reference, status, dates, versions and counts; no second
   unchanged approval alert. Superseded proof cannot close current work, and date
   correction during pending review cannot create orphan responsibilities.
7. Verify denial/outcome idempotency against actual scope/date/evidence. Distinct real
   outcomes remain distinct; contradictory final decisions need admin approval with
   retained reason/history. No heuristic historical cleanup is implemented.
8. Verify immutable document proof snapshots on contacts, outcomes, written links and
   sent responses after later document replacement or known invalidation.

## Evidence and deliberate limits

Producer verification: **134 tests passed**, strict TypeScript/build/syntax/safety
checks passed, and both offline migration rehearsals passed **8/8 each**. This includes
all65 accepted first-slice assertions and69 lifecycle/adapter/boundary checks.

`evidence/lifecycle/verification.json` records the complete producer checks, including
unchanged first-slice/reviewer assertions. `tests/lifecycle-boundaries.test.mjs` adds
the late-entry, correction, current-proof, scope and historical snapshot boundaries.
`docs/migration/lifecycle/` contains fixed synthetic mapping contracts and an offline
rehearsal. It is not an importer and makes no real-data conversion claim.

The final source/commit manifest and state-preservation record are in
`evidence/lifecycle/integration.json`. Tests use fresh temporary fixtures and ephemeral
loopback listeners, not either saved runtime state. Outbound adapters remain disabled.

No defaults are inferred for N02/O03/Q06/R06/credential-reveal T07. In particular,
activity correction authority is not invented, legacy initial history stays unknown,
no next follow-up interval is selected, and credential reveal is unavailable.
Actual withdrawal, full resends, contract-sign/return, renewal episodes and generalized
cross-application dependency processing remain outside this candidate. There is no
production authentication, real document intake, cloud connection, delivery or import.

Independent acceptance of this expanded candidate is the next gate.
