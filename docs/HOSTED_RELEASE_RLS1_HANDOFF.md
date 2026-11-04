# RLS1 generated-reference secret-screening remediation

This isolated successor `phorzen-v2-release-secret-remediation`, branch
`release-secret-remediation-20261029`, descends from frozen
499b7e4d2ef1b6f997a5b222795a4feae9240cbe. It is ready for independent re-review,
not accepted or deployed. The owner password privacy hold remains active. No
browser, clipboard, screenshot, cloud call, actual credential or account action
occurred in this remediation. No real credential was found by the original review;
all adversarial markers used here are synthetic noncredentials.

## Correction

- The established package classifier is now exported as containsPackageSecret.
  Source-graph, web, generated-file and final-artifact screening use that same
  classifier. The standalone build checker embeds that exact classifier source;
  it has no independent weaker pattern or attestation-field exception.
- Both review and verification references require bounded, meaningful plain ASCII
  reference text. Existing key/database-URI prefix rejection remains. References
  reject shared-classifier markers, control/escape characters and unsupported
  punctuation. The entire supplied attestation is screened as well, including
  otherwise-unused fields, before artifact creation.
- Release tooling screens generated target/checker/README bytes and serialized
  manifest before writing attestation-derived content. After every insertion, the
  final verifier screens the manifest and every declared final file again.
  Matching hashes and credentialsIncluded=false never skip content checks.
- The standalone checker screens raw and decoded manifest data plus all declared
  file bytes before accepting hashes/activation. It rejects escaping/forbidden/
  symlinked declared paths before reading them. Installed dependency directories
  are not part of the manifest and are not read by this check.
- JSON-escaped recognized manifest markers are caught after decoding. Errors use
  fixed codes and never print matching text. Screening covers the established
  recognized shapes; it is not a claim to identify every possible arbitrary secret.

Only staging/package-artifact.mjs and staging/release-artifact.mjs change among
retained runtime/contract/dependency files. Domain, identity, Auth/session lookup,
private-object/upload broker, UI/acknowledgements, bootstrap and dependency lock
remain unchanged. Checked-in runtime target remains inactive.

## Exact reviewer reproductions

The persistent independent reviewer file was copied byte-for-byte. Its SHA256 is
7ae485cc79bb4ec34afca14bec9ea5293a38a0c4f2565f37e7c3d3ebad42dadf.
The same original test bytes give three failures against frozen 499b7e4 and three
passes after the correction. No original assertion was weakened or substituted.

Inputs are archived unchanged under evidence/rls1/original-reviewer-inputs; the
source guard already excludes evidence, so literal synthetic marker inputs are
not misrepresented as deployable sources. The guard itself was not relaxed.
To rerun, temporarily copy reviewer-release-secrets.mjs from that archive to the
source root, then run and move the identical file back before full source checks:

```sh
node --import ./evidence/rls1/original-reviewer-inputs/independent-no-network.mjs --test --test-timeout=15000 reviewer-release-secrets.mjs
```

The reviewer file imports the source-root staging modules unchanged. Proofs:
original-reviewer-frozen-baseline.txt, original-reviewer-fixed.txt,
unchanged-reviewer-hashes.json and the three independent baseline proof JSONs.
Those proof paths identify explicitly adversarial synthetic fixtures, never a
release artifact to upload.

## Verification

- 725/725 supplied unique tests pass, including the overlapping 288-case staging
  subset and 26 new screening tests. Typecheck/build/source safety/syntax and all
  six retained eight-check migration rehearsals pass. Complete reports are in
  evidence/staging-adapters/verification.json and evidence/navigation/verification.json.
- The original three RLS1 cases pass separately. Five unchanged original HS1 cases
  and two unchanged SUI5 cases also pass separately. The targeted 72-case report
  overlaps supplied tests and these three reviewer cases; counts are not added.
- New tests cover every established marker in both reference fields, rehashed
  target/checker/README content, raw/decoded manifest metadata, unused attestation
  fields, reference grammar and valid reference/package controls. Every bad final
  package must fail specifically with POTENTIAL_SECRET_IN_ARTIFACT in the verifier
  and standalone checker, rather than merely fail a checksum or target mismatch.
- The three already-materialized bad artifacts from the frozen baseline are also
  rejected by the new verifier and by the new standalone checker executed against
  their directories. Their bytes were not changed. See
  materialized-legacy-artifact-rejections.json.
- All 60 preservation checks pass: complete tracked hashes/HEAD/clean status for
  frozen 499b7e4, accepted 27e6536 and 915b4c38; both prior 62-file frozen artifact
  manifests/content/file sets; original/accepted portal baselines; exact reviewer
  input hashes; only the two expected retained packaging files changed; no remote;
  source target inactive. See evidence/rls1/preservation.json.

```sh
node scripts/verify-staging.mjs --full-regression
node --test --test-timeout=15000 tests/staging-release-secret-screen.test.mjs tests/staging-release-artifact.test.mjs tests/staging-package.test.mjs
```

The full run used the normal explicit approval path for synthetic disposable
loopback tests under OS nonlocal-network denial. Reviewer replays used their
unchanged network-denial preload. Neither run used actual hosted services.

## Re-review and deployment boundary

A new immutable protected-validation artifact is prepared from this successor.
Its target remains the explicitly recorded project-2aje7.vercel.app assigned host,
Testing ndwwafbngriretzxavkm and new Vercel prj_IMoiTumiITMhNnhcA0xYaNL1JtkY.
It keeps readyForPortalUse=false and hostedValidationPending=true. No prior source,
artifact or attestation record is overwritten. No real credential, subjects,
passwords, bootstrap state or installed modules are included.

Standard Protection's coverage of the assigned host is an inference from prior
metadata, not an actual endpoint authentication test. The new attestation states
that limitation explicitly. Account/team/review/origin records remain operator
attestations; generic Vercel hostname validation is not remote ownership proof.
Actual protected routing, restricted LOGIN/TLS, Auth/JWKS/session, Storage and full
client/staff/admin workflows remain hosted gates after the privacy handoff and
independent acceptance of this correction. No deployment or cloud change occurs
as part of RLS1 remediation.
