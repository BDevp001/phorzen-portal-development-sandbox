# Developer snapshot transfer record

Source: `f316cf518413e4c69de2222d92ad76f3ce9f3817`. The original source and its Git history remain unchanged.

A new independent history contains the current code, tests, bundled compiler and licensed assets. No original commit objects, remotes, credentials, environment files, persisted application records, generated builds, installed dependencies, archived evidence, logs or screenshots are included. The excluded evidence directory held 366 tracked files, including security-test examples that resemble credentials.

The source working tree was clean; there were no untracked additions. Its only ignored files were generated `build/` output and installed `node_modules/`. History screening covered 48 commits and 871 blobs. Recognized credential-shaped history matches were confined to excluded security-test fixtures; retained password literals are explicitly synthetic fixtures. No real client dataset or operational export was identified.

The README and agent guidance were rewritten for this developer handoff. The local launcher now relies on Node on PATH instead of the owner's machine-specific fallback. The ignore list now excludes generated evidence, Vercel links, local databases, key files, uploads and exports. Runtime and domain code is unchanged. Hosted activation remains false; no cloud configuration or outbound jobs have been activated.

Historical handoffs may reference paths, target identifiers and evidence outside this snapshot. Their old test counts are historical; use a fresh `npm run verify` for current results. Target identifiers are metadata rather than credentials, and existing target rejection/approval checks remain intact.

Three historical comparison tests now read byte-identical baseline text files from `tests/fixtures/baselines/`, with source refs and SHA256 hashes recorded in its manifest, instead of requiring old Git objects. Their assertions are unchanged.

Validation on 2026-11-04: Node v24.22.1; all 1,015 supplied tests passed, zero failures or skips, and all 34 verification steps passed including typecheck, build, source safety, syntax checks and six synthetic migration rehearsals. The earlier restricted file-only run passed all 1,003 selected tests. Retained HTTP cases passed after local loopback execution was permitted. Browser visual review and hosted integration tests were not performed.
