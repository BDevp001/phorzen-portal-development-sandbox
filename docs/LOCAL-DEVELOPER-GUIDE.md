# Local developer guide

## Start the portal

Install Node.js 22 or newer. Complete the PostgreSQL setup in the project `README.md`, then run this from the `local-postgres-project` folder:

```powershell
npm ci
npm run dev
```

Open `http://127.0.0.1:58579` and sign in with an account configured for this project.

## Request flow

```text
Browser UI (web/)
  -> local Node server (testing-local/start-internal.mjs)
  -> shared API and role/session checks (staging/)
  -> local PostgreSQL adapters (server/local-database.mjs, server/local-staff-data.mjs)
  -> local PostgreSQL on loopback
```

The browser never connects directly to PostgreSQL. Document bytes are stored by the local upload adapter; document and workflow records follow the storage notes in `README.md`.

## Main code locations

- `web/portal.mjs`: browser routing, session flow and API requests.
- `web/portal-model.mjs`, `web/internal-model.mjs`: client and role-aware internal screen models.
- `web/internal-workspace.mjs`, `web/internal-management-pages.mjs`: staff, supervisor and admin screens.
- `server/local-database.mjs`, `server/local-staff-data.mjs`: local PostgreSQL reads and writes.
- `testing-local/start-internal.mjs`, `testing-local/fixture-app.mjs`: synthetic-only local server and its protocol bridge.
- `staging/` and `staging-hosted/`: shared API and guarded hosted adapters; hosted runtime activation stays disabled.
- `database/`: local setup seeds and the reconstructed PostgreSQL schema/reference package.

## Verification and safety

Run `npm run format` to apply the shared two-space Prettier style, or `npm run format:check` to confirm formatting without changing files. Keep comments short and use them to explain important security, scope, and recovery scenarios.

Run `npm run verify` before handing off code changes. This cleaned local copy keeps the runtime fixture needed for synthetic sessions; test suites and browser review harnesses were removed. Keep synthetic data only, preserve role/session/tenant boundaries, and never put credentials or environment files in the project.
