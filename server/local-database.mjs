// Local PostgreSQL connection pool and local client-data queries. The internal
// preview injects this adapter into the shared handler; hosted requests use
// staging-hosted adapters instead. Connection target is hard-limited to loopback.
import { Pool } from "pg";
import { createHash, randomUUID } from "node:crypto";
import { AdapterError } from "../staging/config.mjs";
import { buildClientDataResponse } from "../staging/client-data-contract.mjs";
import { createLocalFieldCrypto } from "./local-field-crypto.mjs";

const invalid = () => {
  throw new Error("LOCAL_DATABASE_CONFIGURATION_INVALID");
};
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asText = (v, label, max, { optional = false } = {}) => {
  if (optional && (v === undefined || v === null || v === "")) return null;
  if (typeof v !== "string" || !v.trim() || v.trim().length > max)
    throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
      code: "LOCAL_INPUT_INVALID",
      field: label,
    });
  return v.trim();
};
const asUuid = (v, label) => {
  if (typeof v !== "string" || !uuidPattern.test(v))
    throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
      code: "LOCAL_INPUT_INVALID",
      field: label,
    });
  return v;
};
const asSyntheticUuid = (v, label, prefix) => {
  const id = asUuid(v, label);
  if (!id.startsWith(`${prefix}-`))
    throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
      code: "LOCAL_INPUT_INVALID",
      field: label,
    });
  return id;
};
const localUuid = (prefix) => `${prefix}-${randomUUID().slice(9)}`;

/** Local-only PostgreSQL pool; hosted code keeps its separate pinned/TLS provider. */
export function createLocalDatabase(env = process.env) {
  const fieldCrypto = createLocalFieldCrypto(env);
  const host = env.PHORZEN_DB_HOST ?? "127.0.0.1";
  const port = Number(env.PHORZEN_DB_PORT ?? 5432);
  const database = env.PHORZEN_DB_NAME ?? "phorzen_portal_local";
  const user = env.PHORZEN_DB_USER ?? "root";
  const password = env.PHORZEN_DB_PASSWORD;
  // Accept only the named loopback database, so local config cannot target a hosted server.
  if (
    host !== "127.0.0.1" ||
    port !== 5432 ||
    database !== "phorzen_portal_local" ||
    user !== "root" ||
    typeof password !== "string" ||
    !password
  )
    invalid();
  const pool = new Pool({
    host,
    port,
    database,
    user,
    password,
    max: 3,
    connectionTimeoutMillis: 2000,
    idleTimeoutMillis: 10000,
    query_timeout: 5000,
    allowExitOnIdle: true,
  });
  pool.on("error", () => {}); // Keep driver errors private; callers receive only fixed local diagnostics.
  return {
    async verify() {
      const result = await pool.query(
        "SELECT current_database() AS database, current_user AS role, (SELECT count(*)::int FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE') AS public_tables",
      );
      if (
        result.rows.length !== 1 ||
        result.rows[0].database !== database ||
        result.rows[0].role !== user
      )
        invalid();
      return {
        connected: true,
        database,
        role: user,
        publicTables: result.rows[0].public_tables,
      };
    },
    query: (text, values) => pool.query(text, values),
    decryptLocalField: (value) => fieldCrypto.decrypt(value),
    async listSyntheticProfiles() {
      const result = await pool.query(
        "SELECT id,full_name,company_name,email,role::text AS role FROM public.profiles WHERE lower(email) LIKE '%@synthetic.invalid' AND role::text IN ('client','employee','supervisor','admin') ORDER BY role,lower(email)",
      );
      return result.rows;
    },
    async transaction(operation) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await operation((text, values) =>
          client.query(text, values),
        );
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {}
        throw error;
      } finally {
        client.release();
      }
    },
    async readSyntheticClientSection({
      section = "overview",
      recordId,
      clientId,
    } = {}) {
      const clinicId = asUuid(clientId, "clientId");
      const sections = new Set([
        "overview",
        "providers",
        "provider",
        "applications",
        "application",
        "documents",
        "activity",
        "support",
      ]);
      if (!sections.has(section))
        throw Object.assign(Error("CLIENT_DATA_SECTION_INVALID"), {
          code: "CLIENT_DATA_SECTION_INVALID",
        });
      if (["provider", "application"].includes(section))
        recordId = asUuid(recordId, "id");
      const profile = await pool.query(
        "SELECT id,company_name,full_name,email,npi,tax_id,notification_preferences,role FROM public.profiles WHERE id=$1 AND role::text='client'",
        [clinicId],
      );
      if (profile.rowCount !== 1)
        throw Object.assign(Error("LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE"), {
          code: "LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE",
        });
      const read = (sql, values = [clinicId]) =>
        pool.query(sql, values).then((result) => result.rows);
      // Reuse the authenticated profile ID in every client-data query to keep tenant scope.
      const data = {
        providers: [],
        enrollments: [],
        documents: [],
        statusEvents: [],
        notifications: [],
        emailLogs: [],
        payerFollowups: [],
        supportTickets: [],
        payers: [],
        plans: [],
        states: [],
        specialties: [],
        catalogStates: [],
        licenses: [],
        payerCatalog: [],
        planCatalog: [],
        portalCredentials: [],
        codeRequests: [],
      };
      // Keep the bell badge and its list identical on every client screen.
      data.notifications = await read(
        "SELECT id,type,title,message,read,created_at FROM public.notifications WHERE user_id=$1 ORDER BY created_at DESC",
      );
      if (["overview", "providers", "provider"].includes(section)) {
        const providerFilter =
          section === "provider" ? " AND request.provider_id=$2" : "";
        [data.portalCredentials, data.codeRequests] = await Promise.all([
          read(
            `SELECT request.id,request.provider_id,request.field_name,request.field_type,request.status,request.created_at,
                    (request.field_value_encrypted IS NOT NULL) AS has_response,provider.full_name AS provider_name
             FROM public.information_requests request
             LEFT JOIN public.providers provider ON provider.id=request.provider_id AND provider.client_id=request.client_id
             WHERE request.client_id=$1
               AND lower(COALESCE(request.status,'')) IN ('pending','action required','requested')
               ${providerFilter} ORDER BY request.created_at DESC`,
            section === "provider" ? [clinicId, recordId] : [clinicId],
          ),
          read(
            `SELECT request.id,request.provider_id,request.portal_id,request.status,request.note,request.created_at,request.updated_at,request.resolved_at,
                    portal.name AS portal_name,portal.code_length,provider.full_name AS provider_name,
                    attempt.submitted_at AS code_submitted_at,attempt.expires_at AS code_expires_at
             FROM public.code_requests request
             JOIN public.portals portal ON portal.id=request.portal_id
             LEFT JOIN public.providers provider ON provider.id=request.provider_id AND provider.client_id=request.client_id
             LEFT JOIN LATERAL (SELECT submitted_at,expires_at FROM public.code_attempts WHERE request_id=request.id ORDER BY created_at DESC LIMIT 1) attempt ON true
             WHERE request.client_id=$1
               AND lower(COALESCE(request.status,'')) NOT IN ('provided','submitted','approved','verified','completed','resolved','cancelled','rejected')
               ${providerFilter} ORDER BY request.created_at DESC`,
            section === "provider" ? [clinicId, recordId] : [clinicId],
          ),
        ]);
      }
      const providersSql =
        "SELECT id,full_name,specialty,email,phone FROM public.providers WHERE client_id=$1";
      const enrollmentsSql =
        "SELECT id,provider_id,insurance_id,plan_id,state_id,status::text AS status,network_participation,submitted_at,updated_at FROM public.client_insurances WHERE client_id=$1";
      if (["overview", "providers", "activity"].includes(section)) {
        [
          data.providers,
          data.enrollments,
          data.documents,
          data.statusEvents,
          data.payerFollowups,
        ] = await Promise.all([
          read(providersSql),
          read(enrollmentsSql),
          read(
            "SELECT id,document_name,status::text AS status,is_required,staff_note,provider_id,file_path,updated_at FROM public.documents WHERE client_id=$1 ORDER BY document_name",
          ),
          read(
            "SELECT id,client_insurance_id,provider_id,from_status,to_status,network_participation,source,note,created_at FROM public.insurance_status_events WHERE client_id=$1 ORDER BY created_at DESC",
          ),
          read(
            "SELECT id,client_insurance_id,payer_id,representative_name,outcome,notes,payer_reference_id,created_at FROM public.payer_followups WHERE client_id=$1 ORDER BY created_at DESC",
          ),
        ]);
        if (section === "overview" || section === "activity")
          data.emailLogs = await read(
            "SELECT id,subject,status,created_at FROM public.email_log WHERE target_user_id=$1 AND status='demo_only' ORDER BY created_at DESC",
          );
      } else if (section === "provider") {
        data.providers = await read(
          "SELECT id,full_name,npi,tax_id,specialty,email,phone,dob,license_number FROM public.providers WHERE client_id=$1 AND id=$2 ORDER BY full_name",
          [clinicId, recordId],
        );
        data.enrollments = await read(
          `${enrollmentsSql} AND provider_id=$2 ORDER BY insurance_id`,
          [clinicId, recordId],
        );
        [
          data.documents,
          data.statusEvents,
          data.payerFollowups,
          data.providerLicenses,
        ] = await Promise.all([
          read(
            "SELECT id,document_name,status::text AS status,is_required,staff_note,provider_id,file_path,updated_at FROM public.documents WHERE client_id=$1 AND provider_id=$2 ORDER BY document_name",
            [clinicId, recordId],
          ),
          read(
            "SELECT id,client_insurance_id,provider_id,from_status,to_status,network_participation,source,note,created_at FROM public.insurance_status_events WHERE client_id=$1 AND provider_id=$2 ORDER BY created_at DESC",
            [clinicId, recordId],
          ),
          read(
            "SELECT id,client_insurance_id,payer_id,representative_name,outcome,notes,payer_reference_id,created_at FROM public.payer_followups WHERE client_id=$1 AND client_insurance_id IN (SELECT id FROM public.client_insurances WHERE client_id=$1 AND provider_id=$2) ORDER BY created_at DESC",
            [clinicId, recordId],
          ),
          read(
            "SELECT l.id,l.state_id,s.name AS state_name,s.abbreviation,l.license_number,l.license_type,l.license_expiry,l.status FROM public.provider_state_licenses l LEFT JOIN public.states s ON s.id=l.state_id WHERE l.provider_id=$1 ORDER BY s.name,l.license_type",
            [recordId],
          ),
        ]);
        if (data.providers[0])
          data.providers[0].licenses = data.providerLicenses;
      }
      if (section === "providers") {
        // Shared catalog queries have no tenant parameter; pass an empty list.
        [
          data.specialties,
          data.catalogStates,
          data.licenses,
          data.payerCatalog,
          data.planCatalog,
        ] = await Promise.all([
          read("SELECT id,name FROM public.specialties ORDER BY name", []),
          read(
            "SELECT id,name,abbreviation FROM public.states ORDER BY name",
            [],
          ),
          read(
            "SELECT id,name,abbreviation FROM public.licenses ORDER BY name",
            [],
          ),
          read(
            "SELECT id,official_name,type FROM public.insurance_payers ORDER BY official_name",
            [],
          ),
          read(
            "SELECT id,payer_id,name,state_id FROM public.insurance_plans ORDER BY name",
            [],
          ),
        ]);
      } else if (section === "applications" || section === "application") {
        data.enrollments =
          section === "application"
            ? await read(`${enrollmentsSql} AND id=$2`, [clinicId, recordId])
            : await read(enrollmentsSql);
        const selectedPayerId =
          section === "application" && data.enrollments[0]?.insurance_id;
        if (selectedPayerId) {
          data.directoryEnrollments = await read(
            `${enrollmentsSql} AND insurance_id=$2`,
            [clinicId, selectedPayerId],
          );
          const linkedIds = [
            ...new Set(
              data.directoryEnrollments
                .map((row) => row.provider_id)
                .filter(Boolean),
            ),
          ];
          data.directoryProviders = linkedIds.length
            ? await read(
                "SELECT id,full_name FROM public.providers WHERE client_id=$1 AND id=ANY($2::uuid[]) ORDER BY full_name,id",
                [clinicId, linkedIds],
              )
            : [];
        }
        const appIds = data.enrollments.map((row) => row.id),
          providerIds = [
            ...new Set(data.enrollments.map((row) => row.provider_id)),
          ];
        if (providerIds.length) {
          data.providers = await read(
            "SELECT id,full_name,specialty,email,phone FROM public.providers WHERE client_id=$1 AND id=ANY($2::uuid[]) ORDER BY full_name",
            [clinicId, providerIds],
          );
          data.documents = await read(
            "SELECT id,document_name,status::text AS status,is_required,staff_note,provider_id,file_path,updated_at FROM public.documents WHERE client_id=$1 AND provider_id=ANY($2::uuid[]) ORDER BY document_name",
            [clinicId, providerIds],
          );
        }
        if (appIds.length) {
          data.statusEvents = await read(
            "SELECT id,client_insurance_id,provider_id,from_status,to_status,network_participation,source,note,created_at FROM public.insurance_status_events WHERE client_id=$1 AND client_insurance_id=ANY($2::uuid[]) ORDER BY created_at DESC",
            [clinicId, appIds],
          );
          data.payerFollowups = await read(
            "SELECT id,client_insurance_id,payer_id,representative_name,outcome,notes,payer_reference_id,created_at FROM public.payer_followups WHERE client_id=$1 AND client_insurance_id=ANY($2::uuid[]) ORDER BY created_at DESC",
            [clinicId, appIds],
          );
        }
      } else if (section === "documents") {
        [data.providers, data.enrollments, data.documents] = await Promise.all([
          read(providersSql),
          read(enrollmentsSql),
          read(
            "SELECT id,document_name,status::text AS status,is_required,staff_note,provider_id,file_path,updated_at FROM public.documents WHERE client_id=$1 ORDER BY updated_at DESC,id",
          ),
        ]);
      }
      if (["overview", "support"].includes(section)) {
        data.supportTickets = await read(
          "SELECT id,subject,category,description,status,staff_response,last_response_at,created_at,updated_at FROM public.support_tickets WHERE client_id=$1 ORDER BY updated_at DESC",
        );
      }
      const enrollments = [
        ...data.enrollments,
        ...(data.directoryEnrollments ?? []),
      ];
      const ids = (column) => [
        ...new Set(enrollments.map((row) => row[column]).filter(Boolean)),
      ];
      const payerIds = ids("insurance_id"),
        planIds = ids("plan_id"),
        stateIds = ids("state_id");
      [data.payers, data.plans, data.states] = await Promise.all([
        payerIds.length
          ? read(
              "SELECT id,official_name,type FROM public.insurance_payers WHERE id=ANY($1::uuid[])",
              [payerIds],
            )
          : [],
        planIds.length
          ? read(
              "SELECT id,payer_id,name,state_id FROM public.insurance_plans WHERE id=ANY($1::uuid[])",
              [planIds],
            )
          : [],
        stateIds.length
          ? read("SELECT id,name FROM public.states WHERE id=ANY($1::uuid[])", [
              stateIds,
            ])
          : [],
      ]);
      return buildClientDataResponse({
        profile: profile.rows[0],
        ...data,
        statesForCatalog: data.catalogStates,
      });
    },
    async submitSyntheticPortalCredential({
      requestId,
      value,
      clientId,
      beforeCommit,
    } = {}) {
      const clinicId = asUuid(clientId, "clientId"),
        id = asUuid(requestId, "requestId"),
        submittedValue = asText(value, "value", 2000);
      // Local mode accepts fictional values only, never a real portal password.
      if (!/^SYNTHETIC-[A-Za-z0-9._-]+$/.test(submittedValue))
        throw Object.assign(Error("LOCAL_SYNTHETIC_VALUE_REQUIRED"), {
          code: "LOCAL_SYNTHETIC_VALUE_REQUIRED",
        });
      const encrypted = await fieldCrypto.encrypt(submittedValue);
      return this.transaction(async (query) => {
        const saved = await query(
          `UPDATE public.information_requests
           SET field_value_encrypted=$1,status='Provided'
           WHERE id=$2 AND client_id=$3
             AND lower(COALESCE(status,'')) NOT IN ('approved','resolved')
           RETURNING id`,
          [encrypted, id, clinicId],
        );
        if (saved.rowCount !== 1)
          throw Object.assign(Error("LOCAL_PORTAL_REQUEST_NOT_FOUND"), {
            code: "LOCAL_PORTAL_REQUEST_NOT_FOUND",
          });
        await beforeCommit?.();
        return { requestId: id, status: "Provided" };
      });
    },
    async submitSyntheticCodeAttempt({
      requestId,
      code,
      clientId,
      beforeCommit,
    } = {}) {
      const clinicId = asUuid(clientId, "clientId"),
        id = asUuid(requestId, "requestId"),
        submittedCode = asText(code, "code", 6);
      // A fixed demo code exercises the workflow without using a real OTP.
      if (submittedCode !== "000000")
        throw Object.assign(Error("LOCAL_SYNTHETIC_CODE_REQUIRED"), {
          code: "LOCAL_SYNTHETIC_CODE_REQUIRED",
        });
      const encrypted = await fieldCrypto.encrypt(submittedCode),
        tokenHash = createHash("sha256").update(randomUUID()).digest("hex");
      return this.transaction(async (query) => {
        const request = await query(
          `SELECT id FROM public.code_requests
           WHERE id=$1 AND client_id=$2 AND resolved_at IS NULL FOR UPDATE`,
          [id, clinicId],
        );
        if (request.rowCount !== 1)
          throw Object.assign(Error("LOCAL_CODE_REQUEST_NOT_FOUND"), {
            code: "LOCAL_CODE_REQUEST_NOT_FOUND",
          });
        const attempt = await query(
          "SELECT COALESCE(MAX(attempt_number),0)::int+1 AS next_attempt FROM public.code_attempts WHERE request_id=$1",
          [id],
        );
        await query(
          `INSERT INTO public.code_attempts(request_id,token_hash,code_encrypted,submitted_at,expires_at,attempt_number)
           VALUES($1,$2,$3,now(),now()+interval '10 minutes',$4)`,
          [id, tokenHash, encrypted, attempt.rows[0].next_attempt],
        );
        await query(
          "UPDATE public.code_requests SET status='Provided',updated_at=now() WHERE id=$1 AND client_id=$2",
          [id, clinicId],
        );
        await beforeCommit?.();
        return { requestId: id, submitted: true };
      });
    },
    async uploadSyntheticDocument(
      input,
      store,
      { clientId, beforeCommit } = {},
    ) {
      const clinicId = asUuid(clientId, "clientId");
      const documentId = asSyntheticUuid(
          input?.recordId,
          "recordId",
          "b6000000",
        ),
        requirementId = input?.requirementId
          ? asSyntheticUuid(input.requirementId, "requirementId", "b6000000")
          : null,
        name = asText(input?.name, "name", 160),
        providerId = asUuid(input?.providerId, "providerId"),
        replaceExisting = input?.replace === true || input?.replace === "true",
        comment = asText(input?.comment, "comment", 1000, { optional: true }),
        content = input?.content;
      if (requirementId && requirementId !== documentId)
        throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
          code: "LOCAL_INPUT_INVALID",
        });
      if (replaceExisting && !requirementId)
        throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
          code: "LOCAL_INPUT_INVALID",
        });
      if (
        !/^synthetic-[a-zA-Z0-9_.-]+\.txt$/.test(name) ||
        typeof content !== "string" ||
        !content.startsWith("SYNTHETIC") ||
        content !== content.trim() ||
        Buffer.byteLength(content, "utf8") < 1 ||
        Buffer.byteLength(content, "utf8") > 20000
      )
        throw Object.assign(Error("LOCAL_DOCUMENT_INVALID"), {
          code: "LOCAL_DOCUMENT_INVALID",
        });
      const id = documentId,
        filePath = `local-documents/${documentId}.txt`,
        client = await pool.connect();
      let stored = false;
      let replacedFile = false;
      let previousContent = null;
      try {
        await client.query("BEGIN");
        const profile = await client.query(
          "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client'",
          [clinicId],
        );
        if (profile.rowCount !== 1)
          throw Object.assign(Error("LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE"), {
            code: "LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE",
          });
        // Keep this as a normal scoped read: provider rows are read-only for the client role,
        // so an explicit row lock would also require an UPDATE policy and hide valid providers.
        const provider = await client.query(
          "SELECT id FROM public.providers WHERE id=$1 AND client_id=$2",
          [providerId, clinicId],
        );
        if (provider.rowCount !== 1)
          throw Object.assign(Error("LOCAL_RELATION_INVALID"), {
            code: "LOCAL_RELATION_INVALID",
          });
        const staffNote = comment
          ? `Client upload note: ${comment}`
          : "Synthetic local upload; no external delivery occurred.";
        if (requirementId) {
          // The earlier relation check is advisory. Keep the actual state transition
          // atomic in the conditional UPDATE below; SELECT FOR UPDATE is filtered by
          // PostgreSQL RLS when the local UPDATE policy is absent and looks like a
          // missing document even though the client can read it.
          const required = await client.query(
            "SELECT id,provider_id,file_path,status::text AS status,is_required,staff_note FROM public.documents WHERE id=$1 AND client_id=$2",
            [requirementId, clinicId],
          );
          if (
            !required.rowCount ||
            required.rows[0].provider_id !== providerId ||
            !required.rows[0].is_required
          )
            throw Object.assign(Error("LOCAL_RELATION_INVALID"), {
              code: "LOCAL_RELATION_INVALID",
            });
          const row = required.rows[0];
          if (replaceExisting) {
            if (
              !row.is_required ||
              row.file_path !== filePath ||
              !["Approved", "Verification Pending"].includes(row.status)
            )
              throw Object.assign(Error("LOCAL_DOCUMENT_NOT_REPLACEABLE"), {
                code: "LOCAL_DOCUMENT_NOT_REPLACEABLE",
              });
            previousContent = await store.read(id);
            if (
              row.status === "Verification Pending" &&
              row.staff_note === staffNote &&
              previousContent === content
            ) {
              if (beforeCommit && !(await beforeCommit()))
                throw Object.assign(Error("SESSION_CHANGED"), {
                  code: "SESSION_CHANGED",
                });
              await client.query("COMMIT");
              return {
                id,
                name: row.document_name,
                status: row.status,
                hasFile: true,
                replayed: true,
                replaced: true,
              };
            }
            await store.replace(id, content);
            replacedFile = true;
            const updated = await client.query(
              "UPDATE public.documents SET status='Verification Pending',staff_note=$3,updated_at=now() WHERE id=$1 AND client_id=$2 AND provider_id=$4 AND is_required=true AND file_path=$5 AND status::text IN ('Approved','Verification Pending') RETURNING id,document_name,status::text AS status",
              [id, clinicId, staffNote, providerId, filePath],
            );
            if (!updated.rowCount)
              throw Object.assign(Error("LOCAL_DOCUMENT_NOT_REPLACEABLE"), {
                code: "LOCAL_DOCUMENT_NOT_REPLACEABLE",
              });
            if (beforeCommit && !(await beforeCommit()))
              throw Object.assign(Error("SESSION_CHANGED"), {
                code: "SESSION_CHANGED",
              });
            await client.query("COMMIT");
            replacedFile = false;
            return {
              id,
              name: updated.rows[0].document_name,
              status: updated.rows[0].status,
              hasFile: true,
              replayed: false,
              replaced: true,
            };
          }
          if (
            row.file_path === filePath &&
            row.status === "Verification Pending" &&
            row.staff_note === staffNote
          ) {
            stored = await store.write(id, content);
            if (stored)
              throw Object.assign(Error("LOCAL_IDEMPOTENCY_CONFLICT"), {
                code: "LOCAL_IDEMPOTENCY_CONFLICT",
              });
            if (beforeCommit && !(await beforeCommit()))
              throw Object.assign(Error("SESSION_CHANGED"), {
                code: "SESSION_CHANGED",
              });
            await client.query("COMMIT");
            return {
              id,
              name: row.document_name,
              status: row.status,
              hasFile: true,
              replayed: true,
            };
          }
          if (row.file_path !== null || row.status !== "Action Required")
            throw Object.assign(Error("LOCAL_DOCUMENT_NOT_REQUESTED"), {
              code: "LOCAL_DOCUMENT_NOT_REQUESTED",
            });
          stored = await store.write(id, content);
          const updated = await client.query(
            "UPDATE public.documents SET file_path=$3,status='Verification Pending',staff_note=$4,updated_at=now() WHERE id=$1 AND client_id=$2 AND provider_id=$5 AND is_required=true AND status::text='Action Required' AND file_path IS NULL RETURNING id,document_name,status::text AS status",
            [id, clinicId, filePath, staffNote, providerId],
          );
          if (!updated.rowCount)
            throw Object.assign(Error("LOCAL_DOCUMENT_NOT_REQUESTED"), {
              code: "LOCAL_DOCUMENT_NOT_REQUESTED",
            });
          if (beforeCommit && !(await beforeCommit()))
            throw Object.assign(Error("SESSION_CHANGED"), {
              code: "SESSION_CHANGED",
            });
          await client.query("COMMIT");
          return {
            id,
            name: updated.rows[0].document_name,
            status: updated.rows[0].status,
            hasFile: true,
            replayed: false,
          };
        }
        stored = await store.write(id, content);
        const inserted = await client.query(
          "INSERT INTO public.documents(id,client_id,provider_id,document_name,file_path,status,staff_note,is_required) VALUES($1,$2,$3,$4,$5,'Verification Pending',$6,false) ON CONFLICT(id) DO NOTHING RETURNING id",
          [id, clinicId, providerId, name, filePath, staffNote],
        );
        if (!inserted.rowCount) {
          const prior = await client.query(
            "SELECT id FROM public.documents WHERE id=$1 AND client_id=$2 AND provider_id=$3 AND document_name=$4 AND file_path=$5 AND staff_note=$6 AND status::text='Verification Pending'",
            [id, clinicId, providerId, name, filePath, staffNote],
          );
          if (!prior.rowCount)
            throw Object.assign(Error("LOCAL_IDEMPOTENCY_CONFLICT"), {
              code: "LOCAL_IDEMPOTENCY_CONFLICT",
            });
        }
        if (beforeCommit && !(await beforeCommit()))
          throw Object.assign(Error("SESSION_CHANGED"), {
            code: "SESSION_CHANGED",
          });
        await client.query("COMMIT");
        return { id, name, status: "Verification Pending", hasFile: true };
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {}
        if (replacedFile && previousContent !== null) {
          try {
            await store.replace(id, previousContent);
          } catch {
            throw Object.assign(Error("PRIVATE_UPLOAD_CLEANUP_UNCONFIRMED"), {
              code: "PRIVATE_UPLOAD_CLEANUP_UNCONFIRMED",
            });
          }
        }
        if (stored) await store.remove(id);
        throw error;
      } finally {
        client.release();
      }
    },
    async appendSyntheticSupportComment(
      ticketValue,
      input,
      { clientId, beforeCommit } = {},
    ) {
      const clinicId = asUuid(clientId, "clientId");
      const ticketId = asUuid(ticketValue, "ticketId"),
        messageId = asUuid(input?.messageId, "messageId"),
        comment = asText(input?.comment, "comment", 2000);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const profile = await client.query(
          "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client'",
          [clinicId],
        );
        if (profile.rowCount !== 1)
          throw Object.assign(Error("LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE"), {
            code: "LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE",
          });
        const ticket = await client.query(
          "SELECT id,description FROM public.support_tickets WHERE id=$1 AND client_id=$2 FOR UPDATE",
          [ticketId, clinicId],
        );
        if (!ticket.rowCount)
          throw Object.assign(Error("LOCAL_SUPPORT_TICKET_NOT_FOUND"), {
            code: "LOCAL_SUPPORT_TICKET_NOT_FOUND",
          });
        const marker = `[Client comment id=${messageId} at=`;
        if (ticket.rows[0].description.includes(marker)) {
          if (beforeCommit && !(await beforeCommit()))
            throw Object.assign(Error("SESSION_CHANGED"), {
              code: "SESSION_CHANGED",
            });
          await client.query("COMMIT");
          return { ticketId, messageId, replayed: true };
        }
        const saved = await client.query(
          "UPDATE public.support_tickets SET description=description||E'\\n\\n' || $3 || to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') || ']' || E'\\n' || $4,updated_at=now(),status='open' WHERE id=$1 AND client_id=$2 RETURNING id",
          [ticketId, clinicId, marker, comment],
        );
        if (!saved.rowCount)
          throw Object.assign(Error("LOCAL_SUPPORT_TICKET_NOT_FOUND"), {
            code: "LOCAL_SUPPORT_TICKET_NOT_FOUND",
          });
        if (beforeCommit && !(await beforeCommit()))
          throw Object.assign(Error("SESSION_CHANGED"), {
            code: "SESSION_CHANGED",
          });
        await client.query("COMMIT");
        return { ticketId, messageId, replayed: false };
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {}
        throw error;
      } finally {
        client.release();
      }
    },
    async createSyntheticProvider(input, { clientId, beforeCommit } = {}) {
      const clinicId = asUuid(clientId, "clientId"),
        providerId = asUuid(input?.providerId, "providerId"),
        fullName = asText(input?.fullName, "fullName", 160),
        specialty = asText(input?.specialty, "specialty", 120),
        npi = asText(input?.npi, "npi", 10, { optional: true }),
        taxId = asText(input?.taxId, "taxId", 32, { optional: true }),
        email = asText(input?.email, "email", 254, { optional: true }),
        phone = asText(input?.phone, "phone", 40, { optional: true }),
        dob = asText(input?.dateOfBirth, "dateOfBirth", 10, { optional: true }),
        licenseNumber = asText(input?.licenseNumber, "licenseNumber", 80, {
          optional: true,
        }),
        licenses = input?.licenses,
        enrollments = input?.enrollments;
      if (npi && !/^\d{10}$/.test(npi))
        throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
          code: "LOCAL_INPUT_INVALID",
        });
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
          code: "LOCAL_INPUT_INVALID",
        });
      if (dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob))
        throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
          code: "LOCAL_INPUT_INVALID",
        });
      if (!Array.isArray(licenses) || licenses.length > 20)
        throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
          code: "LOCAL_INPUT_INVALID",
        });
      if (!Array.isArray(enrollments) || enrollments.length > 50)
        throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
          code: "LOCAL_INPUT_INVALID",
        });
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Insert the provider and licenses together so the portal never shows a partial record.
        const profile = await client.query(
          "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client'",
          [clinicId],
        );
        if (!profile.rowCount)
          throw Object.assign(Error("LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE"), {
            code: "LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE",
          });
        const specialtyRow = await client.query(
          "SELECT name FROM public.specialties WHERE lower(name)=lower($1)",
          [specialty],
        );
        if (!specialtyRow.rowCount)
          throw Object.assign(Error("LOCAL_RELATION_INVALID"), {
            code: "LOCAL_RELATION_INVALID",
          });
        const existing = await client.query(
          "SELECT id,full_name,npi,tax_id,specialty,email,phone,dob::text AS dob,license_number FROM public.providers WHERE id=$1 AND client_id=$2",
          [providerId, clinicId],
        );
        if (existing.rowCount) {
          const row = existing.rows[0],
            sameProfile =
              row.full_name === fullName &&
              row.npi === npi &&
              row.tax_id === taxId &&
              row.specialty === specialtyRow.rows[0].name &&
              row.email === email &&
              row.phone === phone &&
              row.dob === dob &&
              row.license_number === licenseNumber,
            savedLicenses = await client.query(
              "SELECT state_id,license_type,license_number,license_expiry::text AS expiry FROM public.provider_state_licenses WHERE provider_id=$1",
              [providerId],
            ),
            savedEnrollments = await client.query(
              "SELECT insurance_id,plan_id,state_id FROM public.client_insurances WHERE client_id=$1 AND provider_id=$2",
              [clinicId, providerId],
            ),
            expectedLicenses = licenses
              .map(
                (item) =>
                  `${item.stateId}|${item.licenseType}|${item.licenseNumber}|${item.expiryDate ?? ""}`,
              )
              .sort(),
            actualLicenses = savedLicenses.rows
              .map(
                (item) =>
                  `${item.state_id}|${item.license_type}|${item.license_number}|${item.expiry ?? ""}`,
              )
              .sort(),
            expectedEnrollments = enrollments
              .map((item) => `${item.payerId}|${item.planId}|${item.stateId}`)
              .sort(),
            actualEnrollments = savedEnrollments.rows
              .map(
                (item) =>
                  `${item.insurance_id}|${item.plan_id}|${item.state_id}`,
              )
              .sort();
          if (
            !sameProfile ||
            JSON.stringify(expectedLicenses) !==
              JSON.stringify(actualLicenses) ||
            JSON.stringify(expectedEnrollments) !==
              JSON.stringify(actualEnrollments)
          )
            throw Object.assign(Error("LOCAL_IDEMPOTENCY_CONFLICT"), {
              code: "LOCAL_IDEMPOTENCY_CONFLICT",
            });
          if (beforeCommit && !(await beforeCommit()))
            throw Object.assign(Error("SESSION_CHANGED"), {
              code: "SESSION_CHANGED",
            });
          await client.query("COMMIT");
          return { providerId, replayed: true };
        }
        await client.query(
          "INSERT INTO public.providers(id,client_id,full_name,npi,tax_id,specialty,email,phone,dob,license_number) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [
            providerId,
            clinicId,
            fullName,
            npi,
            taxId,
            specialtyRow.rows[0].name,
            email,
            phone,
            dob,
            licenseNumber,
          ],
        );
        for (const item of licenses) {
          const stateId = asUuid(item?.stateId, "stateId"),
            type = asText(item?.licenseType, "licenseType", 120),
            number = asText(item?.licenseNumber, "licenseNumber", 80),
            expiry = asText(item?.expiryDate, "expiryDate", 10, {
              optional: true,
            });
          if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry))
            throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
              code: "LOCAL_INPUT_INVALID",
            });
          const relation = await client.query(
            "SELECT 1 FROM public.states WHERE id=$1",
            [stateId],
          );
          if (!relation.rowCount)
            throw Object.assign(Error("LOCAL_RELATION_INVALID"), {
              code: "LOCAL_RELATION_INVALID",
            });
          const licenseTypeExists = await client.query(
            "SELECT 1 FROM public.licenses WHERE lower(name)=lower($1)",
            [type],
          );
          if (!licenseTypeExists.rowCount)
            throw Object.assign(Error("LOCAL_RELATION_INVALID"), {
              code: "LOCAL_RELATION_INVALID",
            });
          await client.query(
            "INSERT INTO public.provider_state_licenses(provider_id,state_id,license_number,license_type,license_expiry,status) VALUES($1,$2,$3,$4,$5,'Active')",
            [providerId, stateId, number, type, expiry],
          );
        }
        for (const enrollment of enrollments) {
          const payerId = asUuid(enrollment?.payerId, "payerId"),
            planId = asUuid(enrollment?.planId, "planId"),
            stateId = asUuid(enrollment?.stateId, "stateId");
          const plan = await client.query(
            "SELECT 1 FROM public.insurance_plans WHERE id=$1 AND payer_id=$2 AND state_id=$3",
            [planId, payerId, stateId],
          );
          if (!plan.rowCount)
            throw Object.assign(Error("LOCAL_RELATION_INVALID"), {
              code: "LOCAL_RELATION_INVALID",
            });
          const alreadyLinked = await client.query(
            "SELECT 1 FROM public.client_insurances WHERE client_id=$1 AND provider_id=$2 AND insurance_id=$3 AND plan_id=$4",
            [clinicId, providerId, payerId, planId],
          );
          if (!alreadyLinked.rowCount)
            await client.query(
              "INSERT INTO public.client_insurances(client_id,provider_id,insurance_id,plan_id,state_id,status) VALUES($1,$2,$3,$4,$5,'Pending')",
              [clinicId, providerId, payerId, planId, stateId],
            );
        }
        if (beforeCommit && !(await beforeCommit()))
          throw Object.assign(Error("SESSION_CHANGED"), {
            code: "SESSION_CHANGED",
          });
        await client.query("COMMIT");
        return { providerId };
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {}
        throw error;
      } finally {
        client.release();
      }
    },
    async createSyntheticSupportTicket(input, { clientId, beforeCommit } = {}) {
      const clinicId = asUuid(clientId, "clientId"),
        ticketId = asUuid(input?.ticketId, "ticketId"),
        subject = asText(input?.subject, "subject", 160),
        category = asText(input?.category, "category", 40),
        description = asText(input?.description, "description", 4000),
        categories = new Set([
          "general",
          "documents",
          "enrollment",
          "practice",
        ]);
      if (!categories.has(category))
        throw Object.assign(Error("LOCAL_INPUT_INVALID"), {
          code: "LOCAL_INPUT_INVALID",
        });
      return this.transaction(async (query) => {
        const profile = await query(
          "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client'",
          [clinicId],
        );
        if (!profile.rowCount)
          throw Object.assign(Error("LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE"), {
            code: "LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE",
          });
        const prior = await query(
          "SELECT subject,category,description FROM public.support_tickets WHERE id=$1 AND client_id=$2",
          [ticketId, clinicId],
        );
        if (prior.rowCount) {
          const row = prior.rows[0];
          if (
            row.subject !== subject ||
            row.category !== category ||
            row.description !== description
          )
            throw Object.assign(Error("LOCAL_IDEMPOTENCY_CONFLICT"), {
              code: "LOCAL_IDEMPOTENCY_CONFLICT",
            });
          if (beforeCommit && !(await beforeCommit()))
            throw Object.assign(Error("SESSION_CHANGED"), {
              code: "SESSION_CHANGED",
            });
          return { ticketId, replayed: true };
        }
        await query(
          "INSERT INTO public.support_tickets(id,client_id,subject,category,description,status,priority) VALUES($1,$2,$3,$4,$5,'open','normal')",
          [ticketId, clinicId, subject, category, description],
        );
        if (beforeCommit && !(await beforeCommit()))
          throw Object.assign(Error("SESSION_CHANGED"), {
            code: "SESSION_CHANGED",
          });
        return { ticketId, replayed: false };
      });
    },
    async markSyntheticNotificationRead(
      notificationId,
      { clientId, beforeCommit } = {},
    ) {
      const clinicId = asUuid(clientId, "clientId"),
        id = asUuid(notificationId, "notificationId");
      return this.transaction(async (query) => {
        const result = await query(
          "UPDATE public.notifications SET read=true WHERE id=$1 AND user_id=$2 RETURNING id",
          [id, clinicId],
        );
        if (!result.rowCount)
          throw Object.assign(Error("LOCAL_RECORD_NOT_FOUND"), {
            code: "LOCAL_RECORD_NOT_FOUND",
          });
        if (beforeCommit && !(await beforeCommit()))
          throw Object.assign(Error("SESSION_CHANGED"), {
            code: "SESSION_CHANGED",
          });
        return { notificationId: id };
      });
    },
    async markAllSyntheticNotificationsRead({ clientId, beforeCommit } = {}) {
      const clinicId = asUuid(clientId, "clientId");
      return this.transaction(async (query) => {
        const result = await query(
          "UPDATE public.notifications SET read=true WHERE user_id=$1 AND read=false",
          [clinicId],
        );
        if (beforeCommit && !(await beforeCommit()))
          throw Object.assign(Error("SESSION_CHANGED"), {
            code: "SESSION_CHANGED",
          });
        return { updated: result.rowCount };
      });
    },
    async readSyntheticDocument(id, store, { clientId } = {}) {
      const clinicId = asUuid(clientId, "clientId");
      const documentId = asUuid(id, "id");
      const result = await pool.query(
        "SELECT document_name,file_path FROM public.documents WHERE id=$1 AND client_id=$2",
        [documentId, clinicId],
      );
      if (
        !result.rowCount ||
        result.rows[0].file_path !== `local-documents/${documentId}.txt`
      )
        throw Object.assign(Error("LOCAL_RECORD_NOT_FOUND"), {
          code: "LOCAL_RECORD_NOT_FOUND",
        });
      return {
        name: result.rows[0].document_name,
        content: await store.read(documentId),
      };
    },
    close: () => pool.end(),
  };
}

/** Local implementation of the same client-data API contract used by hosted.
 * Session ownership is checked by the shared handler; this adapter adds the
 * local synthetic-client scope and maps the shared route onto PostgreSQL.
 */
export function createLocalClientData({ database, uploadStore }) {
  const fail = (code, status) => {
    throw new AdapterError(code, status);
  };
  const scope = async (principal) => {
    if (
      !database ||
      !uuidPattern.test(principal?.subject ?? "") ||
      typeof principal?.revalidateSession !== "function"
    )
      fail("CLIENT_SCOPE_REQUIRED", 403);
    const profile = await database.query(
      "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client' AND lower(email) LIKE '%@synthetic.invalid'",
      [principal.subject],
    );
    if (profile.rowCount !== 1) fail("CLIENT_SCOPE_REQUIRED", 403);
    await principal.revalidateSession();
  };
  const beforeCommit = async (principal) => {
    await principal.revalidateSession();
    return true;
  };
  const mapped = async (operation) => {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      const codes = {
        LOCAL_INPUT_INVALID: 400,
        CLIENT_DATA_SECTION_INVALID: 400,
        LOCAL_DOCUMENT_INVALID: 400,
        LOCAL_RELATION_INVALID: 400,
        LOCAL_IDEMPOTENCY_CONFLICT: 409,
        LOCAL_DOCUMENT_NOT_REQUESTED: 409,
        LOCAL_DOCUMENT_NOT_REPLACEABLE: 409,
        LOCAL_RECORD_NOT_FOUND: 404,
        LOCAL_SUPPORT_TICKET_NOT_FOUND: 404,
        LOCAL_PORTAL_REQUEST_NOT_FOUND: 404,
        LOCAL_CODE_REQUEST_NOT_FOUND: 404,
        LOCAL_SYNTHETIC_VALUE_REQUIRED: 400,
        LOCAL_SYNTHETIC_CODE_REQUIRED: 400,
        LOCAL_RELATION_INVALID: 400,
        SESSION_CHANGED: 401,
        LOCAL_UPLOAD_STORE_UNAVAILABLE: 503,
        PRIVATE_UPLOAD_CLEANUP_UNCONFIRMED: 503,
        LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE: 403,
      };
      if (error?.code === "42501") fail("LOCAL_DATABASE_WRITE_DENIED", 403);
      if (codes[error?.code]) fail(error.code, codes[error.code]);
      fail("CLIENT_DATA_UNAVAILABLE", 503);
    }
  };
  return {
    kind: "local-postgres",
    async probe() {
      try {
        const result = await database.verify();
        return {
          ready: result.connected === true,
          code: result.connected
            ? "CLIENT_DATA_PROVIDER_READY"
            : "CLIENT_DATA_UNAVAILABLE",
        };
      } catch {
        return { ready: false, code: "CLIENT_DATA_UNAVAILABLE" };
      }
    },
    async read(principal, { section = "overview", recordId } = {}) {
      await scope(principal);
      const result = await mapped(() =>
        database.readSyntheticClientSection({
          section,
          recordId,
          clientId: principal.subject,
        }),
      );
      await principal.revalidateSession();
      return result;
    },
    async submitPortalCredential(principal, requestId, input) {
      await scope(principal);
      const result = await mapped(() =>
        database.submitSyntheticPortalCredential({
          requestId,
          value: input?.value,
          clientId: principal.subject,
          beforeCommit: () => beforeCommit(principal),
        }),
      );
      await principal.revalidateSession();
      return { ok: true, ...result };
    },
    async submitCodeAttempt(principal, requestId, input) {
      await scope(principal);
      const result = await mapped(() =>
        database.submitSyntheticCodeAttempt({
          requestId,
          code: input?.code,
          clientId: principal.subject,
          beforeCommit: () => beforeCommit(principal),
        }),
      );
      await principal.revalidateSession();
      return { ok: true, ...result };
    },
    async updateProfile(principal, input, { preferencesOnly = false } = {}) {
      await scope(principal);
      const fullName = preferencesOnly
          ? null
          : asText(input?.fullName, "fullName", 120),
        companyName = preferencesOnly
          ? null
          : asText(input?.companyName, "companyName", 160),
        npi = preferencesOnly
          ? null
          : asText(input?.npi, "npi", 10, { optional: true }),
        taxId = preferencesOnly
          ? null
          : asText(input?.taxId, "taxId", 32, { optional: true }),
        notificationPreferences = input?.notificationPreferences;
      if (npi && !/^\d{10}$/.test(npi)) fail("LOCAL_INPUT_INVALID", 400);
      if (preferencesOnly || notificationPreferences !== undefined) {
        const allowedPreferences = new Set([
          "weeklyProgressDigest",
          "marketingUpdates",
          "surveysFeedback",
        ]);
        if (
          !notificationPreferences ||
          typeof notificationPreferences !== "object" ||
          Array.isArray(notificationPreferences) ||
          Object.entries(notificationPreferences).some(
            ([key, value]) =>
              !allowedPreferences.has(key) || typeof value !== "boolean",
          )
        )
          fail("LOCAL_INPUT_INVALID", 400);
      }
      const saved = await mapped(() =>
        database.transaction(async (query) => {
          const updated = await query(
            `UPDATE public.profiles
             SET notification_preferences=COALESCE(notification_preferences,'{}'::jsonb)||$1::jsonb
                 ${preferencesOnly ? "" : ", full_name=$3,company_name=$4,npi=$5,tax_id=$6"}
             WHERE id=$2 AND role::text='client'
               AND lower(email) LIKE '%@synthetic.invalid'
             RETURNING id,company_name,full_name,email,npi,tax_id,notification_preferences,role::text AS role`,
            [
              JSON.stringify(notificationPreferences ?? {}),
              principal.subject,
              ...(preferencesOnly ? [] : [fullName, companyName, npi, taxId]),
            ],
          );
          if (updated.rowCount !== 1) fail("CLIENT_PROFILE_UNAVAILABLE", 403);
          await principal.revalidateSession();
          return updated.rows[0];
        }),
      );
      await principal.revalidateSession();
      return {
        ok: true,
        practice: {
          id: saved.id,
          name: saved.company_name,
          clientName: saved.full_name,
          email: saved.email,
          npi: saved.npi,
          taxId: saved.tax_id,
          notificationPreferences: saved.notification_preferences ?? {},
        },
      };
    },
    async uploadDocument(principal, input) {
      await scope(principal);
      if (!uploadStore) fail("LOCAL_UPLOAD_STORE_UNAVAILABLE", 503);
      const result = await mapped(() =>
        database.uploadSyntheticDocument(input, uploadStore, {
          clientId: principal.subject,
          beforeCommit: () => beforeCommit(principal),
        }),
      );
      await principal.revalidateSession();
      return result;
    },
    async appendSupportComment(principal, ticketId, input) {
      await scope(principal);
      const result = await mapped(() =>
        database.appendSyntheticSupportComment(ticketId, input, {
          clientId: principal.subject,
          beforeCommit: () => beforeCommit(principal),
        }),
      );
      await principal.revalidateSession();
      return result;
    },
    async createProvider(principal, input) {
      await scope(principal);
      const result = await mapped(() =>
        database.createSyntheticProvider(input, {
          clientId: principal.subject,
          beforeCommit: () => beforeCommit(principal),
        }),
      );
      await principal.revalidateSession();
      return result;
    },
    async createSupportTicket(principal, input) {
      await scope(principal);
      const result = await mapped(() =>
        database.createSyntheticSupportTicket(input, {
          clientId: principal.subject,
          beforeCommit: () => beforeCommit(principal),
        }),
      );
      await principal.revalidateSession();
      return result;
    },
    async markNotificationRead(principal, id) {
      await scope(principal);
      const result = await mapped(() =>
        database.markSyntheticNotificationRead(id, {
          clientId: principal.subject,
          beforeCommit: () => beforeCommit(principal),
        }),
      );
      await principal.revalidateSession();
      return result;
    },
    async markAllNotificationsRead(principal) {
      await scope(principal);
      const result = await mapped(() =>
        database.markAllSyntheticNotificationsRead({
          clientId: principal.subject,
          beforeCommit: () => beforeCommit(principal),
        }),
      );
      await principal.revalidateSession();
      return result;
    },
    async readDocument(principal, id) {
      await scope(principal);
      if (!uploadStore) fail("LOCAL_UPLOAD_STORE_UNAVAILABLE", 503);
      const result = await mapped(() =>
        database.readSyntheticDocument(id, uploadStore, {
          clientId: principal.subject,
        }),
      );
      await principal.revalidateSession();
      return { name: result.name, content: result.content };
    },
  };
}
