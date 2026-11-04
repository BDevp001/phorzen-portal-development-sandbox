# Phorzen Portal development

Developer snapshot of the portal at source commit `f316cf518413e4c69de2222d92ad76f3ce9f3817` (2026-11-01 support recovery update).

## Start development

Use Node.js 22 or newer. Run these commands from the repository root:

```sh
npm ci
npm run build
npm run dev:internal:synthetic
```

Open the numeric loopback URL printed by the preview. Use `client@synthetic.invalid`, `staff@synthetic.invalid`, `supervisor@synthetic.invalid`, `admin@synthetic.invalid`, or `noah@synthetic.invalid` with the fixture password `synthetic-local-only`. These are local test identities, with memory-only synthetic state. Stop with Ctrl-C.

For the earlier file-backed portal fixture, run `./start-portal.sh` and open `http://127.0.0.1:4796`. This fixture has a local identity picker. Its state stays in ignored `data/`.

## Verify changes

```sh
npm run verify
```

This runs TypeScript checks, builds, source screening, domain and HTTP tests, migration rehearsals, and syntax checks. The TypeScript 5.9.3 compiler is bundled under `tools/` with its license. Tests use synthetic state and numeric loopback listeners. Browser harnesses require a separate compatible browser environment.

## Development boundaries

Use synthetic records and files only. Keep environment files, credentials, uploads, database exports, logs, screenshots, generated evidence, and build output out of Git. Never connect this local fixture to production.

The hosted entrypoint is intentionally inactive (`verifiedRuntimeTarget.enabled` is false). Server-only credentials are absent. Existing target identifiers and release guards are inert source configuration, retained to preserve tested boundaries; they do not authorize connecting to those services. No Vercel project, deployment, automation, cron schedule, or outbound delivery is configured by this repository. Any separate hosted test setup requires its own reviewed configuration.

## Code guide

- `web/`: current portal client and internal workspace UI.
- `src/domain/`: workflow rules and synthetic seed records.
- `server/`: guarded local server and file persistence.
- `staging/`, `staging-hosted/`, `api/`: guarded hosted adapters and inactive entrypoint.
- `testing-local/`, `tests/`: disposable synthetic preview and regression tests.
- `docs/approved/`, `docs/migration/`: retained decisions and synthetic contracts.
- Other `docs/` handoffs describe historical source work; their counts and external evidence references are historical.

This repository starts with a fresh history. Original Git metadata, archived evidence and screenshots, generated output, installed dependencies, and machine-specific instructions were excluded. See `DEVELOPER_SNAPSHOT.md` for the transfer record.
