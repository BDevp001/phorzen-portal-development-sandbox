# J1 acknowledgement remediation

Status: verified producer fix, ready for independent re-review. Journeys acceptance
remains pending. Prior held candidate `54606c0` and accepted operations `c31595d`
remain unchanged in their original workspaces.

New independent workspace:
`/Volumes/DevSSD/dev/Codex/2026-10-28/task-7/phorzen-v2-journeys-remediation`.
Branch: `journeys-ack-remediation-20261028`; no remote or shared Git index/objects.
Run `./start-journeys.sh` for `http://127.0.0.1:4794`, with a fresh local synthetic
state file inside this workspace. Existing port4792 and all earlier fixtures remain
untouched.

## Fixed behavior

A successful HTTP status and parseable JSON alone never confirm a save. The shell
now requires a complete command-specific result and boolean replay indicator.
New pending commands carry acknowledgement protocol version1; successful journeys
command/recovery responses include an operation selector `{version:1,actorId,key}`.
The selector and available practice/version/thread/job/task bindings must match the
retained command before it can confirm. The selector is correlation metadata, not
new authentication or a replacement for the persisted domain receipt.

An incomplete or mismatched response triggers recovery for the original actor/key.
Only a complete matching confirmed recovery clears the pending operation. Otherwise
the shell retains the original command, key and editable draft, leaves the form
unconfirmed, and announces uncertainty. It does not refresh into a false saved state.

Recovery buttons use the same validation. A retry can POST only after a validated
`unknown` recovery response, using the identical original payload/key. Malformed
confirmed/unknown responses, wrong selectors and pending finalization cannot trigger
that POST. No new operation key is manufactured to escape uncertainty.

Explicit structured4xx rejections retain the editable draft while releasing a known
rejected pending command. Malformed/unbound error responses remain uncertain.
Confirmed completion clears only its associated pending command/draft; unrelated
drafts remain. Marker-absent older pending commands retain compatibility with the
complete earlier local response contract, including the unchanged reviewer control.
An explicitly unsupported protocol marker never falls back to that legacy path.

The underlying domain, persisted receipt format, accepted lifecycle/operations
rules and old foundation/lifecycle/operations HTTP contracts are unchanged. Journeys
metadata is emitted only after the existing save/recovery authorization succeeds.

## Verification

- **345 tests pass**, zero failures/skips: all290 prior assertions unchanged, the two
  unchanged reviewer acknowledgement cases,36 protocol/caller boundaries,9 HTTP
  protocol cases,7 additional retention/context boundaries and one existing-event
  compatibility case.
- Strict typecheck, fresh build, source-safety and syntax checks pass. Four offline
  migration/compatibility rehearsals pass8/8 each.
- **14 real Chrome acknowledgement-fault cases pass**: incomplete200 with no write;
  stripped/mismatched committed acknowledgements recovered without repost; wrong
  actor/key/protocol/practice/review version; malformed recovery replies; reload and
  identical-payload/key retry with one domain commit.
- The original **10 Chrome workflows pass unchanged**, including atomic audit
  failure, draft retention, dropped responses, client/staff/support and outbox flows.
  All executions use fresh synthetic fixtures and browser profiles. No existing
  producer listener/state is test input.

Run `node scripts/verify.mjs --journeys --ack-remediation` for the full report.
Browser scripts: `scripts/journeys-browser.mjs` and `scripts/journeys-ack-browser.mjs`.
Reports are under `evidence/ack-remediation/verification.json`,
`browser-fault-verification.json`, and `evidence/journeys/browser-verification.json`.
The offline envelope schema is `docs/migration/journeys/acknowledgement.schema.json`;
command-specific matching remains an explicit runtime invariant.

Original independent review and assertions are preserved at
`/tmp/phorzen-journeys-review-rir4cbne`; their source hashes and a review copy are in
`evidence/ack-remediation`. The reviewer assertion source is copied byte-for-byte.

## Follow-on interaction requirement recorded

The parent approved distinct saved-document receipt and staff-document approval
feedback per version, with stable identity and no duplicate event/credit on retries
or reload. Existing accepted domain events already provide that foundation:

| Interaction | Existing canonical event | Evidence / distinction |
| --- | --- | --- |
| Successfully saved document receipt | `document.received` | Persistent event ID and exact version ID; no approval or review credit |
| Staff approved the version | `document.reviewed`, decision `approved` | Different persistent event ID, exact version, actual staff/time and one review credit |

The new compatibility test verifies atomic-save failure emits neither receipt nor
approval, successful receipt remains pending-review, approval is distinct, and
same-key/cross-key retry plus restart preserves one event of each kind per version.
No new event publisher, notification delivery or visual celebration is introduced
in this acknowledgement fix. The separate UI worker owns milestone feedback and
dynamic hero design; future presentation aliases must reuse canonical event IDs and
client-safe scope rather than react to clicks, HTTP status, elapsed time or reload.
Only local mock notification boundaries remain available.

## Limits

Independent J1 re-review is the remaining acceptance gate. This checkpoint adds no
new workflow feature, live notification, real identity/record, cloud connection,
import, push, production edit or visual approval. The five unresolved policy gates
and disabled task distribution remain unchanged.
