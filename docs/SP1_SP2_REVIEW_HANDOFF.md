# SP1 / SP2 review successor

This isolated successor addresses the independent HOLD of frozen 250b73c7475976909b73b035d81a955b0471c391. The original source and artifact remain unchanged. No deployment, cloud mutation, account creation, credential access, protection change or live-portal operation occurred. Re-review is required before publication.

## SP1: invalidate presentation when the shared login changes

A sign-in attempt now changes an opaque, nonsecret presentation marker before submitting credentials. Completion changes it again, including failed/uncertain responses because the cookie outcome may be uncertain. The marker contains no actor, practice, password, token, session ID or authority; it cannot grant server access. It is the only new local-storage value. Protected workspace data remains memory-only.

Other same-origin tabs observe the marker through storage events and BroadcastChannel. More importantly, warm rendering, interactive actions and API result ownership synchronously compare their captured marker with current storage. Thus a queued notification cannot permit the old actor's cache to render. If this coordination is unavailable, cache reuse fails closed. The handler clears private views, dialogs, feedback and read ownership while retaining the original actor-keyed pending-operation receipt for proper recovery. Existing empty sign-in forms stay available for private entry; receiving a session-change event does not read or reset their fields.

Successful old in-flight responses cannot install into a newer context. A late sign-in completion announces replacement even when its UI attempt no longer owns the view, because its shared-cookie side effect may already have occurred. Observed current-session changes/denials also invalidate the shared presentation scope. No JWT/session validation, RLS, role binding, pending acknowledgement, upload/recovery contract, cookie setting or session lifetime was relaxed. The accepted post/recovery/submit ownership block remains byte-identical.

## SP2: keep the initial hero action above the dock

The R15-style hero now places its action before the explanatory helper text, with a bounded phone gauge and tighter phone spacing. The fixed dock and supported viewport list remain. Tests inspect ordinary viewport captures at scrollY=0, actual rectangles and elementFromPoint; they also perform real button clicks. The obstruction is not masked or worked around by scrolling.

At 390×844 after the ordinary synthetic upload state, the action is y=640.28–694.28 and the dock starts at y=755: a 60.72px gap. With an actually rendered longer recorded update and a two-line request title, the action ends at y=730.53, leaving 24.47px. Its center hits the action in both cases. The five-width geometry file records corresponding 320, 390, 768, 1024 and 1440px results.

## Regression evidence

- `evidence/consolidation/verification.json`: **878 standard cases pass**, 34 steps including six rehearsals; no skips.
- `evidence/internal-workspace/browser/verification.json`: eleven retained internal browser flows.
- `testing-local/sp1-sp2-reviewer-cache.test.mjs`: all five independent cache/server assertions retained, with import paths adapted only. Run separately with node --test.
- `testing-local/sp1-sp2-browser.mjs`: eleven browser cases based on the independent review fixture. The SP-B2 expectation now requires the corrected sign-in screen instead of waiting for the defective old report; the actual new server actor and 403 practice denial assertions remain. Other original assertions remain, with new queued-response, five-width, longer-text and suppressed-notification cases. Source hashes are recorded.
- `tests/session-scope.test.mjs` and `tests/client-navigation.test.mjs`: marker ownership, blocked storage, old responses, unqueued-event synchronous rejection and observed session-change invalidation regressions.
- `evidence/sp1-sp2/browser/`: hit rectangles, initial viewport screenshots, longer-text screenshot and browser verification results. The longer summary is asserted as present in rendered text before measuring it.
- `evidence/sp1-sp2/performance/`: final controlled latency-injection comparison and responsive screenshots. Same synthetic actual composition and injected API50/SQL20/provider35ms conditions as the prior review; no actual hosted timing is claimed. Source hashes bind the measured code, including the new session-scope module.
- `evidence/sp1-sp2/preservation.json`: only portal.mjs and integration.css differ among the 76 prior runtime files; 74 are byte-identical and session-scope.mjs is the sole new runtime file. Every backend file, accepted frozen asset and authority/recovery module is preserved.

All fixtures are disposable local synthetic state. The browser harness's upload, longer-title and update changes affect only its in-memory database. The actually hosted TEST revision-1 snapshot, object mappings and four identity bindings remain unchanged. The previous R15 reference proof and original measurements remain in evidence/sites-performance as historical evidence for 250b73c; use evidence/sp1-sp2 for this successor.

## Remaining gate

This is a producer remediation candidate, not independent acceptance. Parent should bind re-review to the new frozen commit/artifact. After acceptance, hosted build/hash/health, authenticated role isolation, canonical files, upload/review/recovery and real latency remain to be checked through the approved normal in-app session. The prior native saved-password picker denial remains unresolved; no OS or credential-extraction workaround was attempted. No newly deployed or authenticated-hosted result is claimed.

## Final controlled performance result

| Metric | Baseline18c92fc | Remediation candidate |
| --- | ---: | ---: |
| Cold authenticated document | 1418.2ms | 861.9ms |
| Sign-in to populated hero | 1826.3ms | 824.3ms |
| Warm provider p50 | 548.1ms | 23.7ms |
| Warm provider p95 | 551.3ms | 24.8ms |
| Warm payer p50 | 545.4ms | 24.0ms |
| Warm payer p95 | 612.5ms | 28.3ms |

Eight samples per warm screen; remediation candidate has zero navigation data requests and zero loading frames for both screens. These remain controlled synthetic local measurements, not hosted performance.
