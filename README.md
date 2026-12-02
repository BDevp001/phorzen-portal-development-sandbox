# Phorzen local PostgreSQL project

This is the local runnable source tree for the portal. It keeps the shared UI, routes, API, database adapters, and local-only PostgreSQL startup. Historical test suites, browser review harnesses, and old handoff records are excluded from this cleaned copy. The browser never connects to PostgreSQL directly. Hosted authentication, cloud services, and outbound delivery remain disabled.

Synthetic profile email and role are resolved from `public.profiles`; only the local test password/session provider is synthetic. Client/provider, payer, document, activity, support, and staff-workspace records are read from the local PostgreSQL database. The generic shared workflow envelope is still kept in the in-memory local protocol store, so not every command/state transition is PostgreSQL-persisted yet. Uploaded text bytes stay in the local app-data folder; their document metadata is stored in PostgreSQL.

The copy deliberately excludes `.git` history, `node_modules` (install with `npm ci`), generated evidence/output/temp files, and local runtime JSON state. No credentials, real client data, uploads, logs, or screenshots were copied. The empty `data/` folder documents this choice; local client data comes from the synthetic SQL seed instead.

## One-time setup

1. Install Node.js 22 or newer. From this folder run `npm ci` once. `npm run dev` builds the required local domain output automatically before starting the server.
2. In pgAdmin, connect to the local server and `phorzen_portal_local`. Run `database/local-app-role.sql` as `postgres`. Then set a password for role `root` in **Login/Group Roles → root → Definition**.
3. Still connected as `postgres`, run `database/seed-clinic1.sql` to add synthetic client, provider, payer, enrollment, and document data. Run `database/local-clinic1-read-policies.sql` and follow `database/SEEDING.md` for the remaining local policies and fixtures. These scripts refuse to run outside the named local database.
4. Put the `root` password in `%LOCALAPPDATA%\Phorzen\.env` (outside this project):

   ```text
   PHORZEN_DB_HOST=127.0.0.1
   PHORZEN_DB_PORT=5432
   PHORZEN_DB_NAME=phorzen_portal_local
   PHORZEN_DB_USER=root
   PHORZEN_DB_PASSWORD=your-local-root-password
   ```

   You can set `PHORZEN_ENV_FILE` to another external env file. Do not put a password in this project.

## Run

From this folder:

```powershell
npm run dev
```

Open `http://127.0.0.1:58579` (the default stays the same each run). Sign in with an account configured for this project. Press Ctrl+C to stop. If the default port is occupied by an earlier run, stop that run first; startup reports the same fixed port instead of silently switching URLs.

## Database package

Use an existing local portal schema. This source checkout includes synthetic seeds and local policies. Keep any separate schema export outside the checkout. The project uses a local synthetic sign-in and document adapter and does not restore or migrate your database automatically.

All records this project adds are synthetic. Keep local PostgreSQL bound to loopback; do not use this project with hosted or real client data.
