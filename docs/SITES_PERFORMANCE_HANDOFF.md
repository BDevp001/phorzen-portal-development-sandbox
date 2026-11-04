# R15 presentation and client navigation candidate

The recovered reference is **Phorzen Portal · Interactive Demo**, Sites version 15, project `appgprj_6ae1c54d5c88819185482ee00f8111fe`, source commit `8199ee610d999b79a4f897bdbd0aa97762e98ae6`. Its 39 frozen export hashes match the retained source. See `evidence/sites-performance/reference.json`. The inspected reference images are R15 phone, desktop, report and approved-state captures. This successor starts at the accepted deployed `18c92fc86e9b2078c05b092aac3b7db5b49aa140`; its operational domain logic is retained, rather than copying the Site's mock business logic or role selector.

## Final implementation

- The hero follows the open R15 gauge, recorded-update line, three independent outcomes and adjacent next action. On mobile these remain one composition. Rich provider cards restore the preparation bar, separate milestones, current need and dated recorded update. Provider drilldown uses the full enrollment-report layout, scoped next actions and recorded-work timeline. Payer cards retain separate outcomes. The existing provider/payer initial gutter is shared, touch scrolling remains native and focused carousels support arrows/Home/End.
- One authenticated bootstrap returns a client's already-authorized common workspace and four screen/action profiles in the existing transaction. It equals the existing individual screen reads. Successful sign-in returns that bootstrap, removing the duplicate session/workspace reads. Internal roles receive no client preload and retain the established operations workspace.
- Client snapshots are frozen, memory-only, scoped to actor/practice/session epoch and expire no later than the existing signed-session interval. No access token is returned to JavaScript, no protected data enters local storage or HTTP cache, and private document bytes remain separately authorized on demand. Only existing client actions are preloaded. Server-side identity, JWKS validation, current Auth-session checks, repeatable-read transaction and independent post-lock revalidation remain mandatory.
- Warm provider/payer navigation renders synchronously from that authorized snapshot. After ten seconds, navigation displays the snapshot immediately while one coalesced bootstrap revalidates. Focus also revalidates. Transient failures produce a visible warning and retry; 401/403 background denials clear private presentation data. An expired cache does not render. Logout clears immediately and broadcasts only a local invalidation signal to same-origin tabs. Old-session or pre-write late responses cannot install into a new context.
- Confirmed writes/recovery and manual refresh discard the old presentation snapshot and fetch authoritative state. Pending operation ownership, exact acknowledgement, durable retry keys, upload integrity and response-loss recovery remain unchanged. A background refresh does not replace open dialogs or pending actions. The date formatter is reused, and independent health probes run concurrently without being cached.

## Evidence and measurement

Run the standard `node scripts/verify.mjs --consolidation` with Node 22 or later. `evidence/consolidation/verification.json` records the complete result. The unchanged eleven internal browser flows are recorded in `evidence/internal-workspace/browser/verification.json`.

`testing-local/client-performance.mjs` runs baseline and candidate against the actual hosted composition with synthetic providers/protocol database, using a read-only copy of the already-approved revision-1 demo fixture. Every browser request is intercepted. It injects 50 ms API overhead, 20 ms per SQL query and 35 ms per provider HTTP request. This is a controlled local comparison, **not measured hosted latency**. Raw results, cold loads, individual warm samples, loading-frame counts, request counts, stale-cache case, five-width bounds and screenshots are in `evidence/sites-performance/`.

Final bounded result: **868 tests pass, 34 verifier steps including six rehearsals pass**, plus all eleven existing internal browser flows. The added cache/navigation suite contains 27 cases. No tests were skipped. The 68 unchanged runtime comparisons and all 18 frozen presentation assets are recorded in `preservation.json`.

| Controlled local measurement | Deployed baseline | Candidate |
| --- | ---: | ---: |
| Cold authenticated document | 1366.0 ms | 861.7 ms |
| Sign-in to populated hero | 1840.8 ms | 814.3 ms |
| Warm provider p50 | 545.1 ms | 23.2 ms |
| Warm provider p95 | 559.2 ms | 32.8 ms |
| Warm payer p50 | 545.8 ms | 23.5 ms |
| Warm payer p95 | 567.8 ms | 29.2 ms |

Eight warm samples per screen; candidate total navigation requests = 0 and loading frames = 0 for both screens. Stale-provider paint was 20.4 ms while one background bootstrap ran. These values remain a local latency-injection comparison, not a hosted-performance promise.

The cold authenticated test starts on a new document and includes health/bootstrap, while warm clicks reuse the initial authorized snapshot. No visible skeleton or spinner occurs in warm samples, including the stale-while-revalidating sample. SQL/request counters are measured up to first populated paint, with feedback requests allowed independently; they are not billing or whole-session totals.

The browser checks cover widths 320, 390, 768, 1024 and 1440; shared initial gutter, bounded page width, nonoverlapping gauge/action, provider clicks, keyboard scrolling, populated UHC detail and DEMO reference, private canonical document retrieval and logout/Back isolation. The four test Auth identities, UUID bindings, hosted snapshot revision 1 and private objects are not changed by this work. The local synthetic flow tests may mutate only their own in-memory fixtures.

## Remaining gate

This is a frozen review candidate, not a new deployment or owner design acceptance. Parent coordinates independent review before any publication. The currently hosted release remains 18c92fc. Actual authenticated in-app hosted performance, provider/payer clicks, role isolation and uploads still need verification after deployment through the approved normal session. The saved-password picker remains unavailable through the supported browser controls; native app access returned an explicit safety denial. No alternative OS/credential extraction route was attempted. The precise owner step remains privately selecting the existing saved client credential in the existing in-app sandbox tab and signing in. No password should be sent in chat. No live operational portal, credentials, trust/protection settings or public audience was changed. A live-portal performance comparison was not run because a verified accessible operational target/session was not established.
