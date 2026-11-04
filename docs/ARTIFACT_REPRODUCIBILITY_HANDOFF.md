# Hosted artifact hash diagnosis

Frozen release 1c93651 failed the hosted build at `ARTIFACT_HASH_MISMATCH`; the old checker prints no path. Exact remote byte difference is not yet known. This isolated successor adds only safe relative filename diagnostics to that existing rejection. It does not repair or accept changed bytes, remove any file from the manifest, change hash algorithms, rehash build-time mutations, disable scanning, or change runtime/auth behavior.

The exact original package passes before and after a successful official-registry install of all 14 integrity-locked dependencies using `npm ci --ignore-scripts --no-audit --no-fund`, Node 24.19.0. Hosted Node 24.22.2 is reported, not locally reproduced. The install does not mutate any of 62 declared hashes.

729 supplied non-browser tests pass, including seven added diagnostics/byte-tamper cases; typecheck/build/safety and all six migration rehearsals pass. Retained socket/browser checks are not newly claimed. Old source and artifact stay frozen.

Next: focused independent review, then upload the NEW diagnostic artifact to the same protected sandbox only once. If the build fails, return the exact `ARTIFACT_HASH_MISMATCH: relative/path` line. Do not remove or rehash that file to make a build pass. Inspect the platform source/build mutation first. Real Auth tests remain deferred; no ready deployment is claimed.
