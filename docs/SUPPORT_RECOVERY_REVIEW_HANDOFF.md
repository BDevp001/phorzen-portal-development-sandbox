# WF1 support-draft recovery and V1 checklist successor

Independent re-review is required before any publication. This successor to HOLD d384d803245b035d60d714ce218e51ba0a15c6a6 repairs the support composer lifecycle and checklist action separation only. Accepted CD1 classification, existing R15 adaptation and explicit unsupported-capability mapping remain unchanged. No cloud, hosted snapshot/binding, operational portal, credential, access or security/settings change occurred. Prior frozen inputs were not edited.

## WF1 cause and repair

The previous inline submit listener cleared its draft only when that original event completed with no pending operation. A malformed acknowledgement after a real commit correctly left the operation pending. Recovery later confirmed and cleared the pending operation, but never reconciled the submitted composer draft; ordinary Save then generated a fresh key and another conversation.

The inline draft now has a unique revision, actor/practice/session-epoch ownership and normalized subject/message/application values. New inline support operations retain a presentation-only submission binding containing that revision, owner and exact command key. Normal acknowledgement, unchanged-key retry and explicit recovery run the same reconciliation only after existing authoritative confirmation and successful browser-storage reconciliation. Only the exact submitted revision/content is cleared. Newer edits (even an intentional edit back to identical text), other topics/enrollments, changed actors/practices/epochs and unmatched legacy bindings are preserved. There is no text-wide deduplication: an intentional later identical message can still create its own new conversation.

The original acknowledgement predicates, operation-key matching, storage reconciliation and session/pending ownership checks are unchanged. The protected post/recovery/submit block now has three explicit presentation hooks: bind before the pending snapshot; reconcile after acknowledged post; reconcile after confirmed recovery. Its remainder is byte-identical to accepted code. The preservation test strips only those exact three hooks, checks their counts, and retains the original accepted comparison. It is no longer accurate to call the entire block byte-identical. The private API/auth ownership function itself remains byte-identical. No server, domain, Auth, TLS, RLS, storage or business command code changed.

Uncertain/network-failed/wrong-operation acknowledgements and storage-clear failures retain the original draft/key. Refresh replacing an in-flight pending object leaves the stale completion inert; later current recovery clears the matching original draft. A read failure after confirmed persistence cannot restore the already-saved composer. The old event-specific optimistic clearing logic was removed.

## V1 action spacing

Each saved version is a separate group. View-file controls have a wrapping flex row with explicit 10/18px gaps and minimum control height; next document commands occupy a distinct divided row. File names wrap without concatenating into Add document. Buttons retain their exact IDs, actions and authority.

## Exact verification

- 1,015/1,015 standard tests pass, zero failures/skips; all 34 verifier steps and six migration rehearsals pass.
- 26 new source-executed support-draft cases cover the exact committed-but-incomplete response/recovery, same-key replay, unknown recovery, delayed success, newer text/topic/enrollment/revision, stale actor/practice/epoch, storage reconciliation failure, wrong-operation recovery, reload, intentional later duplicate content, no-input-event form snapshot, refresh and post-confirmation read failure.
- Five unchanged reviewer cache/server cases pass.
- Both byte-unchanged independent CD1 domain reproductions pass. Their historical source label remains unchanged; imports resolve to this successor.
- Actual local ChatGPT in-app browser reproduced the reviewer's interrupted support command with the real in-memory fixture: support.open committed, its response body was replaced with an empty object, and Check saved action confirmed it. The composer became empty, exactly one matching conversation appeared, and clicking ordinary Save again invoked native empty-required-field validation with matching count still one. These are both reported WF1 failure consequences, now checked in the actual UI.
- Actual 1440px checklist screenshot and DOM geometry show separate flex groups, 10/18px gaps and distinct file/next-command rows. Current screenshots were visually inspected.

Evidence board: /Volumes/DevSSD/dev/Codex/2026-10-29/task-5/support-recovery-review-20261101/comparison.html. Source-bound result, spacing measurements, screenshot hashes and preservation evidence are under evidence/support-recovery. Full standard verification remains in evidence/consolidation/verification.json; 26-case output and retained cache logs are external adjacent files.

## Limits and action status

A developer viewport/capture call stalled until the fixture's normal five-minute session expired. The resulting expired-session captures were moved to an excluded folder and are not proof of successful recovery. After restarting only the disposable fixture, normal browser actions completed the exact recovery and second-save assertions again and produced the current desktop screenshots. Fresh phone spacing capture, the full independent browser suites, hosted authenticated workflows, physical-device behavior and hosted latency remain unverified. Do not treat source-test counts as independent visual acceptance or claim full R15 capability parity.

The existing reference-only practice editing, business/address confirmation, scheduling/response-calendar experience, payer purchase/addition, provider profile/photo editing and canonical whole-practice payer/plan aggregation remain absent and explicitly mapped in the prior handoff. No fake controls or completion were added.

No permission request, denied action or uncertain deployment exists. No deployment was attempted. The owned local browser tab was closed (discarding its tab-scoped emulation) and owned loopback fixture was stopped. Remaining next step is independent exact-candidate review, including fresh mobile checks.
