# Clinic 1 synthetic seed

`seed-clinic1.sql` creates synthetic local rows only. It is safe to run again: its fixed IDs make the inserts idempotent. It creates 11 providers, 6 payors, 6 plans, and 61 provider/payor links. Providers 1–6 link to all 6 payors; providers 7–11 link to payors 1–5. The links include sample `Sent`, `Confirmed`, and `In Network` progress, with status history; it also adds three document placeholders (no files), three `demo_only` email-log entries (no email sent), three local notifications, and synthetic payer follow-up/representative records (no real contacts or calls).

The existing schema has no payments table or payer-contacts table. This seed does not invent those tables or payment rows; synthetic representative details are recorded in the existing `payer_followups` table.

## Before running

The script creates a clearly synthetic `Clinic 1` row in `public.profiles` and links its providers and records to that UUID. It does not read or modify `auth.users`, passwords, or the login flow. To permit this local-only profile, it drops the local `profiles.id → auth.users.id` foreign key; the script refuses to run unless the current database is exactly `phorzen_portal_local`. This does not affect hosted databases.

## Run in pgAdmin

1. Connect to database `phorzen_portal_local` using the existing `postgres` admin connection.
2. Open **Tools → Query Tool** for that database.
3. Open `seed-clinic1.sql` in the Query Tool (folder/open icon) and press **F5**.
4. Look for the `Seed complete for synthetic Clinic 1` notice.

Do not run this against a hosted database. The local client preview reads these synthetic providers, payer links, progress, documents, and logs from PostgreSQL. Client document uploads are linked to an existing provider and saved as local synthetic files; client users cannot create providers or payer enrollments.

## Staff and supervisor seed

After `seed-clinic1.sql`, run `seed-clinic1-staff.sql` in the same local database **as `postgres` or the database owner**. It creates synthetic Maya (employee) and Jules (supervisor) profiles, assigns both to the existing Clinic 1 practice, and links their work, activity, and support examples to the already seeded providers, enrollments, and documents. The SQL is idempotent and refuses to run unless the current database is exactly `phorzen_portal_local`; it creates no `auth.users` rows or credentials.

This seed also sets local staff/supervisor RLS policies. For the client portal's provider, payer, and document read access—and the narrowly scoped required-document upload permissions—run `local-clinic1-read-policies.sql` in pgAdmin while connected to **`phorzen_portal_local` as `postgres`**. The file checks the database name and refuses to run elsewhere. Without its document UPDATE policy, the app can read a required placeholder but PostgreSQL filters the upload transition, which used to surface as `LOCAL_RELATION_INVALID`. After running the applicable SQL files, start or refresh the local preview; there is no need to rerun the clinic seed when Clinic 1 already exists.

The adapter reads authorized clinics, providers, documents, work items, activity events, and tickets from PostgreSQL on each request; it follows later record changes and maps linked providers/payers for reporting.

## Admin data path

After the clinic and staff SQL above, run `seed-clinic1-admin.sql` in `phorzen_portal_local` as `postgres` (or the database owner). It creates the synthetic Robin `admin` profile with `admin@synthetic.invalid`, resolves its UUID dynamically from that stable email, and does not create login credentials or an `auth.users` row. It also lets the local app insert only synthetic client practice profiles. Admin intentionally has no `client_staff_assignments` row: the admin workspace lists all synthetic client profiles, while providers, payers, documents, work, and employee assignments remain linked through the existing clinic IDs. Re-run this idempotent script after updating it to refresh the local admin policy.

Admin Configuration reassignment is a local relational transaction: it changes employee practice assignment, moves unfinished work and open support tickets, and writes a synthetic activity event with the reason. It preserves supervisor assignments and completed work/history. Hosted uses the signed-in JWT and an invoker RPC in `supabase/migrations/20261202141000_admin_reassign_practice.sql`; that file is for owner review/application to a hosted project only and has not been run. Existing hosted RLS must allow the admin to read authorized profiles and the scoped reassignment updates. The RPC remains subject to RLS and fails closed if those policies do not permit the operation.
