# OWN-R1: shared auth cookie effects and response settlement

This isolated successor to HOLD 1ea7fb588b1e488cd8dd00e05f9cc0da9cfa8e50 closes the delayed logout race. The earlier cold-read ownership and accepted SP2 layout remain. No deployment, cloud mutation, real login, credential/security-setting change or live-portal operation occurred. Independent re-review is still required.

## Cause and complete auth-mutation rule

The prior logout announced only its start. Its UI-owned finally block could not clear a newer view when the old response had already cleared the shared cookie. Treating that response as a stale read was insufficient: private data ownership does not undo a browser-applied Set-Cookie.

The request layer now handles **both** known POST auth endpoints uniformly, classified by request path and normalized method. Each request announces start and exactly one cookie-effect boundary independently of the initiating actor, generation or UI lifetime. That boundary is receipt of response headers, when the browser applies Set-Cookie, or fetch rejection when the outcome is ambiguous. It does not depend on response status or successful JSON parsing.

A logout boundary always clears local presentation/read ownership and announces shared invalidation, including a newer actor's cached view. A stale sign-in boundary does the same. In-memory pending state is cleared on logout, while actor-keyed durable receipt storage is untouched. No HttpOnly cookie is read, copied or manually edited; no session is extended and no access is granted.

**Header effect and body completion are distinct.** A slow or broken body cannot cause another invalidation after a later legitimate sign-in has completed. Its return value is checked against the header settlement's captured scope/epoch/generation. Only a current sign-in envelope can pass its bootstrap and explicit completion marker into the existing read/presentation admission gates. Sign-in and sign-out UI handlers no longer announce cookie effects or run an obsolete cleanup after the common request layer has settled them. Ordinary stale reads keep their existing rule: reject without clearing a newer actor.

Successful, 401/503, malformed-body, body-network and fetch-network outcomes are covered in the actual API extraction. Orders include current UI, replacement before headers and replacement after headers. Query/fragment metadata and fetch's method-case normalization do not bypass classification. The backend handlers, native Auth/session checks, RLS, private files, cache contract, five-minute limit, TLS/CA and permissions remain byte-identical.

## Exact reproduction and related transitions

`testing-local/independent-auth/reviewer-late-logout.mjs` is byte-identical to the independent OWN-R1 assertion, with its original hash retained. `node testing-local/run-independent-auth.mjs` executes it unchanged in a disposable source-link harness. Its historical sourceCommit label is preserved; runner sourceRoot/runtimeSHA256 binds it to this successor. The original serverStatus401 and zero-private-view assertions are unchanged.

`testing-local/auth-settlement-browser.mjs` independently covers ten actual-browser cases:

- Held completed logout responses with success, real provider failure/503, malformed JSON or ambiguous network failure; replacement cache clears and later normal sign-in works.
- Headers delivered while logout JSON remains pending. A subsequent valid sign-in survives both successful and broken completion of that older body.
- Old client logout versus a new staff account, and same-client replacement versus an older logout.
- Sign-in headers followed by a newer valid sign-in, then successful/broken completion of the older body. The newer account and cache remain usable.

Real synthetic handler Set-Cookie headers are preserved. No cookies are inspected or manually changed. The ambiguous aborted-response case records server200 because its clearing header was not delivered; it still fails closed without claiming confirmed clearing. Other held clearing responses prove current server401. Durable old/new actor receipts are read back exactly, never automatically submitted, and provider navigation after the later valid client sign-in has zero data requests/loading frames.

Both unchanged prior cold browser reproductions and the unchanged cold API assertion are retained. The eleven warm/SP2 cases, eleven internal flows, nine additional cold ownership cases and five independent cache/server cases are rerun. This preserves prior accepted fixes while adding the auth-side-effect boundary rather than weakening read ownership or refetching every warm screen.

## Evidence and release gate

Use evidence/auth-settlement for this successor's unchanged logout reproduction, ten auth browser cases, retained suites, preservation and serial controlled timings. Earlier evidence folders remain historical. The full standard verifier report stays at evidence/consolidation/verification.json and current internal browser evidence at evidence/internal-workspace/browser/.

Only portal.mjs changes among the prior 77 runtime files. There are no new runtime files, dependency changes or CSS changes. Existing hosted TEST revision1, all four bindings/accounts, private objects, settings and operational portal remain untouched. All fixtures use disposable synthetic services; every browser/provider request is intercepted or blocked. No native saved-password picker operation or denial bypass was attempted.

Independent acceptance is still required before publication. Actual hosted build/hash/health, normal private role sign-in, scope/file/upload/review/recovery flows and real latency remain unverified through the supported approved in-app session. Local timing results do not establish hosted readiness.

## Final bounded results

**966 standard cases, all 34 verifier steps and six rehearsals pass, with zero skips.** The byte-identical OWN-R1 logout assertion passes with server401, no private view and no data requests after the attempted cached click. Both unchanged cold browser reproductions and their API assertion pass. All 44 browser checks pass: the unchanged logout case, two unchanged cold cases, eleven warm/SP2 cases, eleven internal flows, nine retained cold/error cases and ten new auth header/body cases. Five independent cache/server assertions also pass. All generated browser evidence hashes bind to the final source.

Of 77 prior runtime files, **76 are byte-identical and only web/portal.mjs changes**. The accepted CSS, backend/auth/CA/RLS and durable acknowledgement code are unchanged. No new runtime file or dependency is introduced.

| Serial controlled local measurement | Baseline18c92fc | Candidate |
| --- | ---: | ---: |
| Cold authenticated document | 1362.1ms | 862.1ms |
| Sign-in to populated hero | 1822.7ms | 816.2ms |
| Warm provider p50 | 544.4ms | 23.9ms |
| Warm provider p95 | 548.9ms | 24.5ms |
| Warm payer p50 | 545.5ms | 23.4ms |
| Warm payer p95 | 564.6ms | 25.7ms |

Eight warm samples per screen, with zero candidate data requests and zero loading frames. The comparison ran alone after other browser suites closed. API50ms, SQL20ms and provider35ms remain injected synthetic local delays; these are not hosted latency or production-readiness claims.
