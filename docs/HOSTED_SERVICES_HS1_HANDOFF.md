# HS1: Auth pool acquisition ownership remediation

This isolated successor `phorzen-v2-hosted-services-hs1`, branch
`hosted-services-hs1-20261029`, descends directly from frozen
`915b4c38d4992a3b28525662c54e00e6dcfdd5dd`. It is ready for independent re-review,
**not accepted or deployed**. No browser, cloud, real database, credential or
security-setting action occurred. Previous checkpoints remain unchanged.

## Fix

`staging-hosted/session-lookup.mjs` no longer schedules `pool.connect()` before
`bounded` accepts the callback. A pre-aborted signal, synchronous cancellation,
or cancellation before the callback/microtask starts cannot acquire a connection.
The acquired handle is recorded before returning it across the bounded/await
handoff. If cancellation wins that handoff, the outer catch destroys the handle;
if acquisition arrives later, its fulfillment continuation destroys it instead.
Both paths share a once-only release guard. Normal ownership still releases after
commit or bounded rollback; query cancellation still discards the connection.

This changes no SQL, session-validation policy, deadlines, Auth pool size,
identity/tenant authority, UI, upload broker, accepted workflows or dependencies.
The default runtime remains explicitly inactive. No JWT-only fallback was added.
The retained session correlation follows the existing official Supabase
documentation, User sessions / How to ensure an access token cannot be used after
a user signs out. No Supabase API or session-policy feature was added here.

## Verification

- **675/675 supplied unique tests**, including the overlapping 238-case staging
  subset, pass. Typecheck, build, source safety and syntax pass; all six retained
  eight-case migration rehearsals pass. `evidence/staging-adapters/verification.json`
  and `evidence/navigation/verification.json` contain the complete reports.
- **14 new acquisition regressions**, included in 675, cover pre-cancellation,
  callback/microtask cancellation, cancellation inside checkout, late fulfillment,
  acquisition deadline, late rejection handling, native Auth nested cancellation
  and its outer deadline, probe cancellation, repeated canceled calls and
  21 microtask offsets each for direct lookup and native Auth. Every completed
  acquisition is released once, and the same one-slot pool serves the next valid
  lookup. The offset loops are cases inside two tests, not 42 additional tests.
- Replaying the exact new test file against a disposable copy of frozen 915b4c38
  yields **nine failures/five passes**; the fixed source passes all 14. This is
  producer-written evidence, **not the unavailable independent HS1 reproductions**.
  `evidence/hs1/frozen-baseline-replay.json` records source and test hashes;
  `frozen-baseline-regressions.txt` records the failures. The 21-test
  new+retained session run is in `session-regressions.txt`.
- The two original SUI5 reviewer tests pass unchanged, separately from 675:
  `evidence/hs1/unchanged-sui5-reviewer.txt`.
- **110/110 preservation checks** pass, including frozen 915b4c38 and the prior
  frozen candidates, original portal and accepted source baselines, 39 frozen R15
  files and 18 reused assets, dependency lock, inactive runtime and no Git remote.
  A comparison of 77 retained runtime/domain/UI/identity/store/acknowledgement/
  dependency/reviewer files finds only `staging-hosted/session-lookup.mjs` changed.
  `evidence/hs1/preservation.json`.

Reproduce with Node24 (use the supported explicit loopback-test approval path
when the execution sandbox restricts local listeners):

```sh
node --test --test-timeout=10000 tests/staging-session-acquisition.test.mjs tests/staging-session-lookup.test.mjs
node scripts/verify-staging.mjs --full-regression
node --test --test-timeout=10000 reviewer-actor-race.mjs
```

The full suite ran with OS denial of nonlocal network and disposable loopback
listeners. All service/database providers remained injected synthetic fixtures.
No browser runner, actual database or Supabase/Vercel connection was used.

## Unchanged reviewer rerun: blocked by missing files

The supplied directory
`/private/var/folders/c9/s3c0290j4fsfb41pdj8nqlzw0000gn/T/phorzen-hosted-services-independent-review-ph2eeulw`
and its `REVIEW.md` are absent. Searches of both temporary roots and local Codex
work directories found no matching directory. Therefore the four original HS1
reviewer reproductions could not be read or rerun unchanged. This is a missing
input, not an approval denial or an uncertain execution result. Re-supply those
original files for the independent rerun against this frozen successor.
`evidence/hs1/reviewer-files-availability.json` records this precisely.

## Release boundary

The new source-upload artifact is credential-free and deliberately inactive,
with `readyForPortalUse=false`, `defaultCompositionConfigured=false` and
`providersInstalled=false`. Its source manifest identifies the frozen successor
commit. It is a review artifact, not a working hosted release. Do not deploy until
HS1 is independently accepted. The outstanding hosted provisioning, metadata,
active-release packaging and actual hosted end-to-end gates in
`HOSTED_SERVICES_HANDOFF.md` remain unchanged; this local fix supplies none of
those approvals or verification results.
