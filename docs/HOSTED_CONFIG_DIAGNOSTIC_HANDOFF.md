# Minimal hosted configuration diagnostic

The latest actual hosted build dpl_CD2sxXkJGu9Ys7Lqt7T1drkwc9qp rejects semantic configuration at scripts/check-artifact.mjs:28. Source viewer shows the same six uploaded keys, but no actual build-time bytes or difference was captured. Formatting-only explanation is insufficient. Exact cause remains unknown; this is a diagnostic successor, not a speculative configuration repair.

Only the mismatch error gains a bounded report: expected/actual canonical SHA256 and up to20 changed field paths, reasons, types and value SHA256 digests. Fixed known configuration key names are readable; unknown names are hashed. No actual or expected values, commands, URLs, environment contents, credentials or source file contents are serialized. Depth, node and array/key traversal are bounded, with a truncation flag. Secret-shaped canonical configuration is rejected before report generation.

Approved expected configuration and all rejection decisions are unchanged. No new keys are allowed. Local CI1 profile binding, canonical/duplicate-key checks, byte integrity elsewhere, protected target/readiness attestation and external-delivery-off boundaries remain intact. Runtime/identity/DB/UI code is unchanged.

768 supplied non-browser tests, typecheck/build/safety and six migration rehearsals pass. Added cases verify path/type/hash accuracy, unknown-name/value redaction, bounding and standalone actual failure without leaking synthetic command text. This producer verification does not represent independent acceptance or a hosted diagnosis.

Minimal next action: have the existing reviewer check diagnostic-only changes; then one upload of the NEW63-file diagnostic package to the same protected sandbox. On failure, return only the complete `Error: ARTIFACT_CONFIGURATION_MISMATCH: vercel.json { ... }` line from the build log. It carries the bounded report, not values. Do not whitelist an added/removed/changed key, remove verification, or retry an old package. The exact evidence will determine the next repair. Actual portal Auth tests remain deferred.
