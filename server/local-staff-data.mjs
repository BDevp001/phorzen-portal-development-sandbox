// Local PostgreSQL adapter for the shared staff/supervisor/admin API contract.
// This is the local counterpart of staging-hosted/staff-data.mjs, not another route.
import { AdapterError } from "../staging/config.mjs";
import { buildStaffWorkspace } from "../staging/staff-data-contract.mjs";
import { randomUUID } from "node:crypto";

const fail = (code, status = 503) => {
  throw new AdapterError(code, status);
};
const failPracticeField = (field) => {
  const error = new AdapterError("PRACTICE_INPUT_INVALID", 400);
  error.field = field;
  throw error;
};
const uuid = (value) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value ?? "",
  );
const appRole = (role) =>
  ({ employee: "staff", supervisor: "supervisor", admin: "admin" })[role] ??
  null;

// Keep the four-step intake's persisted checklist labels in one place.
const intakeDocuments = new Map([
  ["practice-w9", "W-9 or tax ID confirmation"],
  ["practice-registration", "Practice license or business registration"],
  ["practice-insurance", "Practice malpractice insurance certificate"],
  ["provider-license", "Current state professional license"],
  ["provider-cv", "Curriculum vitae or work history"],
  ["provider-education", "Medical or professional school degree"],
  ["provider-training", "Internship, residency, or fellowship certificate"],
  ["provider-board", "Board certification"],
  ["provider-malpractice", "Provider malpractice insurance face sheet"],
  ["provider-dea", "DEA certificate"],
  ["provider-cds", "State controlled-substance certificate"],
  ["provider-hospital", "Hospital privileges or affiliation letter"],
  ["provider-release", "Signed authorization and attestation form"],
]);

// Validate form data once before opening the database transaction.
function normalizePracticeIntake(input) {
  const intake = {
    companyName:
      typeof input.companyName === "string" ? input.companyName.trim() : "",
    contactName:
      typeof input.contactName === "string" ? input.contactName.trim() : "",
    email:
      typeof input.email === "string" ? input.email.trim().toLowerCase() : "",
    staffId: uuid(input.assignedStaffId) ? input.assignedStaffId : null,
    primaryStateId: uuid(input.primaryStateId) ? input.primaryStateId : null,
    taxId: typeof input.taxId === "string" ? input.taxId.trim() : "",
    npi: typeof input.npi === "string" ? input.npi.trim() : "",
    credentialingType:
      input.credentialingType === "group" ? "group" : "individual",
    providers: Array.isArray(input.providers) ? input.providers : [],
    selectedPlans: Array.isArray(input.selectedPlans)
      ? input.selectedPlans
      : [],
    customPlans: Array.isArray(input.customPlans) ? input.customPlans : [],
    documentRequirements: Array.isArray(input.documentRequirements)
      ? input.documentRequirements
      : [],
  };
  if (!intake.companyName || intake.companyName.length > 160)
    failPracticeField("companyName");
  if (!intake.contactName || intake.contactName.length > 120)
    failPracticeField("contactName");
  if (!/^[a-z0-9][a-z0-9._+-]{0,63}@synthetic\.invalid$/.test(intake.email))
    failPracticeField("email");
  if (!intake.staffId) failPracticeField("assignedStaffId");
  if (!intake.primaryStateId) failPracticeField("primaryStateId");
  if (!["individual", "group"].includes(input.credentialingType))
    failPracticeField("credentialingType");
  if (!/^\d{10}$/.test(intake.npi)) failPracticeField("npi");
  if (intake.taxId.length > 32) failPracticeField("taxId");
  if (
    !Array.isArray(input.providers) ||
    !intake.providers.length ||
    intake.providers.length > 50
  )
    failPracticeField("providers");
  if (!Array.isArray(input.selectedPlans) || intake.selectedPlans.length > 1000)
    failPracticeField("selectedPlans");
  if (!Array.isArray(input.customPlans) || intake.customPlans.length > 100)
    failPracticeField("customPlans");
  if (
    !Array.isArray(input.documentRequirements) ||
    !intake.documentRequirements.length ||
    intake.documentRequirements.length > intakeDocuments.size ||
    intake.documentRequirements.some((key) => !intakeDocuments.has(key))
  )
    failPracticeField("documentRequirements");
  const invalidProvider = intake.providers.some(
    (provider) =>
      !provider ||
      typeof provider.fullName !== "string" ||
      !provider.fullName.trim() ||
      provider.fullName.trim().length > 160 ||
      !/^\d{10}$/.test(String(provider.npi ?? "")) ||
      !uuid(provider.specialtyId) ||
      (provider.email &&
        (typeof provider.email !== "string" ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(provider.email))) ||
      !Array.isArray(provider.licenses) ||
      !provider.licenses.length ||
      provider.licenses.length > 20 ||
      provider.licenses.some(
        (license) =>
          !license ||
          !uuid(license.stateId) ||
          !uuid(license.specialtyId) ||
          !uuid(license.licenseId) ||
          !String(license.licenseNumber ?? "").trim() ||
          String(license.licenseNumber).length > 80,
      ),
  );
  if (invalidProvider) fail("PRACTICE_PROVIDER_INPUT_INVALID", 400);
  return intake;
}

// Provider rows and their licenses are inserted together under the new practice ID.
async function insertIntakeProviders(query, practiceId, providers) {
  const ids = [],
    specialtyIds = [
      ...new Set(providers.map((provider) => provider.specialtyId)),
    ];
  const result = await query(
    "SELECT id,name FROM public.specialties WHERE id=ANY($1::uuid[])",
    [specialtyIds],
  );
  if (result.rowCount !== specialtyIds.length)
    fail("PRACTICE_RELATION_INVALID", 400);
  const names = new Map(result.rows.map((row) => [row.id, row.name]));
  for (const provider of providers) {
    const id = randomUUID();
    ids.push(id);
    await query(
      "INSERT INTO public.providers(id,client_id,full_name,npi,specialty,email) VALUES($1,$2,$3,$4,$5,$6)",
      [
        id,
        practiceId,
        provider.fullName.trim(),
        provider.npi,
        names.get(provider.specialtyId),
        provider.email?.trim().toLowerCase() || null,
      ],
    );
    for (const license of provider.licenses) {
      const mapped = await query(
        `SELECT l.abbreviation FROM public.specialty_license_mappings m
        JOIN public.licenses l ON l.id=m.license_id WHERE m.specialty_id=$1 AND m.license_id=$2`,
        [license.specialtyId, license.licenseId],
      );
      if (mapped.rowCount !== 1) fail("PRACTICE_LICENSE_INVALID", 400);
      await query(
        "INSERT INTO public.provider_state_licenses(provider_id,state_id,license_number,license_type,status) VALUES($1,$2,$3,$4,'Active')",
        [
          id,
          license.stateId,
          license.licenseNumber.trim(),
          mapped.rows[0].abbreviation,
        ],
      );
    }
  }
  return ids;
}

// Save the selected payer matrix and custom plans against the matching licensed provider.
async function insertIntakeEnrollments(
  query,
  practiceId,
  providers,
  providerIds,
  selectedPlans,
  customPlans,
) {
  let count = 0;
  for (const selected of new Set(selectedPlans)) {
    const match = String(selected).match(/^(\d+):([0-9a-f-]{36})$/i);
    if (!match || Number(match[1]) >= providerIds.length)
      fail("PRACTICE_PAYER_SELECTION_INVALID", 400);
    const index = Number(match[1]),
      provider = providers[index];
    const result = await query(
      "SELECT payer_id,plan_id,state_id,specialty_id,license_id FROM public.payer_requirements WHERE id=$1",
      [match[2]],
    );
    const plan = result.rows[0];
    if (
      !plan ||
      !provider.licenses.some(
        (license) =>
          license.stateId === plan.state_id &&
          license.specialtyId === plan.specialty_id &&
          license.licenseId === plan.license_id,
      )
    )
      fail("PRACTICE_PAYER_SELECTION_INVALID", 400);
    await query(
      "INSERT INTO public.client_insurances(client_id,insurance_id,plan_id,state_id,provider_id,status) VALUES($1,$2,$3,$4,$5,'Pending')",
      [
        practiceId,
        plan.payer_id,
        plan.plan_id,
        plan.state_id,
        providerIds[index],
      ],
    );
    count++;
  }
  for (const custom of customPlans) {
    const payerName =
      typeof custom?.payerName === "string" ? custom.payerName.trim() : "";
    const planName =
      typeof custom?.planName === "string" ? custom.planName.trim() : "";
    const stateId = uuid(custom?.stateId) ? custom.stateId : null;
    if (
      !payerName ||
      payerName.length > 160 ||
      !planName ||
      planName.length > 160 ||
      !stateId
    )
      fail("PRACTICE_PAYER_SELECTION_INVALID", 400);
    const validState = await query("SELECT id FROM public.states WHERE id=$1", [
      stateId,
    ]);
    if (validState.rowCount !== 1)
      fail("PRACTICE_PAYER_SELECTION_INVALID", 400);
    const providerIdsForState = providers.flatMap((provider, index) =>
      provider.licenses.some((license) => license.stateId === stateId)
        ? [providerIds[index]]
        : [],
    );
    if (!providerIdsForState.length)
      fail("PRACTICE_PAYER_SELECTION_INVALID", 400);
    const payer = await query(
      "INSERT INTO public.insurance_payers(official_name,type) VALUES($1,'commercial') ON CONFLICT (official_name) DO UPDATE SET official_name=EXCLUDED.official_name RETURNING id",
      [payerName],
    );
    const plan = await query(
      "INSERT INTO public.insurance_plans(payer_id,state_id,name,type) VALUES($1,$2,$3,'commercial') ON CONFLICT (payer_id,state_id,name) DO UPDATE SET name=EXCLUDED.name RETURNING id",
      [payer.rows[0].id, stateId, planName],
    );
    for (const providerId of providerIdsForState) {
      await query(
        "INSERT INTO public.client_insurances(client_id,insurance_id,plan_id,state_id,provider_id,status) VALUES($1,$2,$3,$4,$5,'Pending')",
        [practiceId, payer.rows[0].id, plan.rows[0].id, stateId, providerId],
      );
      count++;
    }
  }
  return count;
}

// Practice-level checklist rows have no provider; provider-level rows get one row per provider.
async function insertIntakeDocuments(
  query,
  practiceId,
  providerIds,
  selections,
) {
  for (const key of new Set(selections)) {
    const name = intakeDocuments.get(key);
    if (key.startsWith("practice-")) {
      await query(
        "INSERT INTO public.documents(client_id,document_name,status,is_required) VALUES($1,$2,'Action Required',true)",
        [practiceId, name],
      );
    } else {
      for (const providerId of providerIds)
        await query(
          "INSERT INTO public.documents(client_id,provider_id,document_name,status,is_required) VALUES($1,$2,$3,'Action Required',true)",
          [practiceId, providerId, name],
        );
    }
  }
}

/** Local-only relational reader. The fixture session is verified by the shared auth
 * boundary; staff/supervisor fixture subjects bind to their seeded DB profiles.
 */
export function createLocalStaffData({ database, uploadStore }) {
  if (!database) fail("STAFF_DATA_CONFIGURATION_REQUIRED");
  const identityFor = (principal) =>
    uuid(principal?.subject) ? principal.subject : null;
  async function actorFor(principal) {
    const identity = identityFor(principal);
    if (!identity || typeof principal?.revalidateSession !== "function")
      fail("STAFF_SCOPE_REQUIRED", 403);
    const result = await database.query(
      "SELECT id,full_name,role::text AS role FROM public.profiles WHERE id=$1 AND lower(email) LIKE '%@synthetic.invalid' AND role::text IN ('employee','supervisor','admin')",
      [identity],
    );
    if (result.rowCount !== 1 || !appRole(result.rows[0].role))
      fail("STAFF_PROFILE_UNAVAILABLE", 403);
    return {
      id: result.rows[0].id,
      name: result.rows[0].full_name,
      role: appRole(result.rows[0].role),
    };
  }
  return {
    kind: "local-postgres-staff",
    async handles(principal) {
      const identity = identityFor(principal);
      if (!identity) return false;
      const result = await database.query(
        "SELECT 1 FROM public.profiles WHERE id=$1 AND lower(email) LIKE '%@synthetic.invalid' AND role::text IN ('employee','supervisor','admin')",
        [identity],
      );
      return result.rowCount === 1;
    },
    // Only admins may create portal requests or decide client submissions.
    async createPortalRequest(principal, input = {}) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const actor = await actorFor(principal);
      if (actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);

      const clientId = uuid(input.clientId) ? input.clientId : null;
      const providerId = input.providerId
        ? uuid(input.providerId)
          ? input.providerId
          : null
        : null;
      const portalId = uuid(input.portalId) ? input.portalId : null;
      const kind = input.kind;
      const fieldName =
        typeof input.fieldName === "string" ? input.fieldName.trim() : "";
      const note = typeof input.note === "string" ? input.note.trim() : "";
      if (
        !clientId ||
        !portalId ||
        !["credential", "code"].includes(kind) ||
        note.length > 500
      )
        fail("PORTAL_REQUEST_INPUT_INVALID", 400);
      if (kind === "credential" && (!fieldName || fieldName.length > 100))
        fail("PORTAL_REQUEST_INPUT_INVALID", 400);

      try {
        const request = await database.transaction(async (query) => {
          const client = await query(
            "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client' AND lower(email) LIKE '%@synthetic.invalid' FOR UPDATE",
            [clientId],
          );
          if (client.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
          const portal = await query(
            "SELECT id,name FROM public.portals WHERE id=$1",
            [portalId],
          );
          if (portal.rowCount !== 1) fail("PORTAL_REQUEST_INPUT_INVALID", 400);
          if (providerId) {
            const provider = await query(
              "SELECT id FROM public.providers WHERE id=$1 AND client_id=$2",
              [providerId, clientId],
            );
            if (provider.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
          }

          let saved;
          if (kind === "credential") {
            // The current schema has no portal_id on information_requests, so keep its label explicit.
            saved = await query(
              "INSERT INTO public.information_requests(client_id,employee_id,provider_id,field_name,field_type,status) VALUES($1,$2,$3,$4,$5,'Pending') RETURNING id,status",
              [
                clientId,
                actor.id,
                providerId,
                `${portal.rows[0].name} · ${fieldName}`,
                input.fieldType === "password" ? "password" : "text",
              ],
            );
          } else {
            saved = await query(
              "INSERT INTO public.code_requests(client_id,provider_id,portal_id,requested_by,status,note) VALUES($1,$2,$3,$4,'pending',$5) RETURNING id,status",
              [clientId, providerId, portalId, actor.id, note || null],
            );
          }
          const title =
            kind === "credential"
              ? "Portal information requested"
              : "Verification code requested";
          const message =
            kind === "credential"
              ? `${portal.rows[0].name} · ${fieldName} is needed by your credentialing team.`
              : `${portal.rows[0].name} needs a verification code. Open portal access to respond.`;
          await query(
            "INSERT INTO public.notifications(user_id,type,title,message,link,read) VALUES($1,$2,$3,$4,'#/client/home',false)",
            [
              clientId,
              kind === "credential"
                ? "portal_credential_request"
                : "portal_code_request",
              title,
              message,
            ],
          );
          await query(
            "INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id) VALUES($1,$2,$3,$4,$3)",
            [
              actor.id,
              kind === "credential"
                ? "portal_credential.requested"
                : "portal_code.requested",
              saved.rows[0].id,
              kind === "credential" ? "information_request" : "code_request",
            ],
          );
          await principal.revalidateSession();
          return {
            requestId: saved.rows[0].id,
            status: saved.rows[0].status,
            kind,
          };
        });
        await principal.revalidateSession();
        return request;
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
    async reviewPortalRequest(principal, requestIdValue, input = {}) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const actor = await actorFor(principal);
      if (actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
      const requestId = uuid(requestIdValue) ? requestIdValue : null;
      const kind = input.kind;
      const decision = input.decision;
      const note = typeof input.note === "string" ? input.note.trim() : "";
      if (
        !requestId ||
        !["credential", "code"].includes(kind) ||
        !["approve", "request-correction"].includes(decision) ||
        note.length > 500
      )
        fail("PORTAL_REQUEST_INPUT_INVALID", 400);
      try {
        const result = await database.transaction(async (query) => {
          let saved;
          if (kind === "credential") {
            saved = await query(
              `UPDATE public.information_requests SET status=$2
               WHERE id=$1 AND lower(COALESCE(status,''))='provided'
                 AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=information_requests.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
               RETURNING id,client_id`,
              [
                requestId,
                decision === "approve" ? "Approved" : "Action Required",
              ],
            );
          } else if (decision === "approve") {
            saved = await query(
              `UPDATE public.code_requests r SET status='Verified',resolved_at=now(),updated_at=now()
               WHERE r.id=$1 AND r.resolved_at IS NULL
                 AND EXISTS (SELECT 1 FROM public.code_attempts a WHERE a.request_id=r.id AND a.code_encrypted IS NOT NULL AND a.submitted_at IS NOT NULL)
                 AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=r.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
               RETURNING r.id,r.client_id`,
              [requestId],
            );
          } else {
            saved = await query(
              `UPDATE public.code_requests r SET status='Action Required',resolved_at=NULL,updated_at=now(),note=COALESCE($2,note)
               WHERE r.id=$1 AND r.resolved_at IS NULL
                 AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=r.client_id AND c.role::text='client' AND lower(c.email) LIKE '%@synthetic.invalid')
               RETURNING r.id,r.client_id`,
              [requestId, note || null],
            );
          }
          if (saved.rowCount !== 1) fail("PORTAL_REQUEST_NOT_REVIEWABLE", 409);
          await query(
            "INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id) VALUES($1,$2,$3,$4,$3)",
            [
              actor.id,
              `${kind === "credential" ? "portal_credential" : "portal_code"}.${decision === "approve" ? "approved" : "correction_requested"}`,
              requestId,
              kind === "credential" ? "information_request" : "code_request",
            ],
          );
          await principal.revalidateSession();
          return {
            requestId,
            status:
              decision === "approve"
                ? kind === "credential"
                  ? "Approved"
                  : "Verified"
                : "Action Required",
          };
        });
        await principal.revalidateSession();
        return result;
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
    async readDocument(principal, value) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const documentId = uuid(value) ? value : null;
      if (!documentId) fail("STAFF_DOCUMENT_NOT_FOUND", 404);
      if (!uploadStore) fail("STAFF_DOCUMENT_UNAVAILABLE");
      try {
        const actor = await actorFor(principal);
        const assignments =
          actor.role === "admin"
            ? await database.query(
                "SELECT id AS client_id FROM public.profiles WHERE role::text='client'",
              )
            : await database.query(
                "SELECT client_id FROM public.client_staff_assignments WHERE staff_id=$1",
                [actor.id],
              );
        const clientIds = [
          ...new Set(assignments.rows.map((row) => row.client_id).filter(uuid)),
        ];
        if (!clientIds.length) fail("STAFF_ASSIGNMENT_REQUIRED", 403);
        const found = await database.query(
          `SELECT id,client_id,document_name,file_path FROM public.documents
          WHERE id=$1 AND client_id=ANY($2::uuid[])`,
          [documentId, clientIds],
        );
        if (
          found.rowCount !== 1 ||
          found.rows[0].file_path !== `local-documents/${documentId}.txt`
        )
          fail("STAFF_DOCUMENT_NOT_FOUND", 404);
        const content = await uploadStore.read(documentId);
        if (
          typeof content !== "string" ||
          !content.startsWith("SYNTHETIC") ||
          content !== content.trim() ||
          Buffer.byteLength(content, "utf8") > 20000
        )
          fail("STAFF_DOCUMENT_UNAVAILABLE");
        await principal.revalidateSession();
        return { name: found.rows[0].document_name, content };
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DOCUMENT_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
    async requestDocument(principal, documentId, { practiceId } = {}) {
      if (!uuid(documentId) || !uuid(practiceId))
        fail("LOCAL_INPUT_INVALID", 400);
      await principal.revalidateSession();
      const actor = await actorFor(principal);
      try {
        return await database.transaction(async (query) => {
          const { rows: [document] } = await query(
            `SELECT d.document_name,d.status::text AS status,d.is_required,d.file_path
            FROM public.documents d JOIN public.profiles c ON c.id=d.client_id
            WHERE d.id=$1 AND d.client_id=$2 AND c.role::text='client'
              AND lower(c.email) LIKE '%@synthetic.invalid'
              AND ($3='admin' OR EXISTS (SELECT 1 FROM public.client_staff_assignments a
                WHERE a.client_id=d.client_id AND a.staff_id=$4))
            FOR UPDATE OF d`,
            [documentId, practiceId, actor.role, actor.id],
          );
          if (!document) fail("STAFF_DOCUMENT_NOT_FOUND", 404);
          if (document.status !== "Action Required" || !document.is_required || document.file_path !== null)
            fail("STAFF_DOCUMENT_NOT_REQUESTABLE", 409);
          const link = `#/client/documents?document=${documentId}`;
          const saved = await query(
            `INSERT INTO public.notifications(user_id,type,title,message,link,read)
            SELECT $1,'document_request','Document requested',$3,$2,false
            WHERE NOT EXISTS (SELECT 1 FROM public.notifications
              WHERE user_id=$1 AND type='document_request' AND link=$2)`,
            [practiceId, link, `Please upload ${document.document_name} in Documents.`],
          );
          await principal.revalidateSession();
          return { practiceId, documentId, replayed: saved.rowCount === 0 };
        });
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(error?.code === "42501" ? "STAFF_DATABASE_ACCESS_DENIED" : "STAFF_DATA_UNAVAILABLE", error?.code === "42501" ? 403 : 503);
      }
    },
    async reviewDocument(principal, value, input) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      const documentId = uuid(value) ? value : null,
        reviewId = uuid(input?.reviewId) ? input.reviewId : null;
      if (!documentId || !reviewId || input?.decision !== "approve")
        fail("LOCAL_INPUT_INVALID", 400);
      await principal.revalidateSession();
      try {
        const actor = await actorFor(principal),
          result = await database.transaction(async (query) => {
            const found = await query(
              `SELECT d.id,d.client_id,d.provider_id,d.document_name,d.status::text AS status,d.file_path
              FROM public.documents d
              WHERE d.id=$1 AND (
                ($2 IN ('admin','supervisor') AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=d.client_id AND c.role::text='client'))
                OR ($2='staff' AND EXISTS (SELECT 1 FROM public.client_staff_assignments a WHERE a.client_id=d.client_id AND a.staff_id=$3))
              )`,
              [documentId, actor.role, actor.id],
            );
            if (found.rowCount !== 1) fail("STAFF_DOCUMENT_NOT_FOUND", 404);
            const document = found.rows[0],
              existing = await query(
                "SELECT id FROM public.staff_activity_events WHERE id=$1 AND staff_id=$2 AND client_id=$3 AND source_type='document' AND source_id=$4 AND activity_type='document.reviewed'",
                [reviewId, actor.id, document.client_id, document.id],
              );
            if (existing.rowCount === 1)
              return {
                documentId,
                status: document.status,
                replayed: true,
              };
            if (
              document.status !== "Verification Pending" ||
              !document.file_path
            )
              fail("STAFF_DOCUMENT_NOT_REVIEWABLE", 409);
            const changed = await query(
              "UPDATE public.documents SET status='Approved',updated_at=now() WHERE id=$1 AND client_id=$2 AND status::text='Verification Pending' AND file_path IS NOT NULL RETURNING updated_at",
              [document.id, document.client_id],
            );
            if (changed.rowCount !== 1) {
              const current = await query(
                "SELECT status::text AS status FROM public.documents WHERE id=$1 AND client_id=$2",
                [document.id, document.client_id],
              );
              if (current.rows[0]?.status === "Verification Pending")
                fail("STAFF_DOCUMENT_REVIEW_POLICY_REQUIRED", 503);
              fail("STAFF_DOCUMENT_NOT_REVIEWABLE", 409);
            }
            await query(
              "UPDATE public.work_items SET status='completed',completed_at=COALESCE(completed_at,now()),updated_at=now() WHERE source_type='document' AND source_id=$1 AND client_id=$2 AND lower(COALESCE(status,'')) NOT IN ('completed','complete','done','closed','approved')",
              [document.id, document.client_id],
            );
            await query(
              `INSERT INTO public.staff_activity_events
              (id,staff_id,client_id,provider_id,activity_type,occurred_at,source_type,source_id,verified,metadata)
              VALUES($1,$2,$3,$4,'document.reviewed',now(),'document',$5,true,$6::jsonb)`,
              [
                reviewId,
                actor.id,
                document.client_id,
                document.provider_id,
                document.id,
                JSON.stringify({
                  synthetic: true,
                  decision: "approved",
                  summary: `${document.document_name} approved.`,
                }),
              ],
            );
            await query(
              "INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id) VALUES($1,'document.approved',$2,'document',$2)",
              [actor.id, document.id],
            );
            await principal.revalidateSession();
            return { documentId, status: "Approved", replayed: false };
          });
        await principal.revalidateSession();
        return result;
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : error?.code === "23505"
              ? "STAFF_DATA_WRITE_CONFLICT"
              : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : error?.code === "23505" ? 409 : 503,
        );
      }
    },
    async appendSupportReply(principal, ticketValue, input) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const ticketId = input && uuid(ticketValue) ? ticketValue : null,
        messageId = input && uuid(input.messageId) ? input.messageId : null;
      const message =
        typeof input?.message === "string" ? input.message.trim() : "";
      if (!ticketId || !messageId || !message || message.length > 2000)
        fail("LOCAL_INPUT_INVALID", 400);
      const markerPrefix = `[Staff reply id=${messageId} actor=`;
      try {
        const actor = await actorFor(principal),
          actorId = actor.id,
          marker = `${markerPrefix}${actorId} at=`;
        for (let attempt = 0; attempt < 2; attempt++) {
          const saved = await database.query(
            `UPDATE public.support_tickets AS t
            SET description=COALESCE(description,'') || $3 || $4,
                staff_response=$4,last_response_at=now(),updated_at=now(),status='open'
            WHERE t.id=$1 AND (t.assigned_staff_id=$2 OR ($6='admin' AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=t.client_id AND c.role::text='client'))) AND t.status NOT IN ('closed','resolved')
              AND ($6='admin' OR EXISTS (SELECT 1 FROM public.client_staff_assignments a WHERE a.staff_id=$2 AND a.client_id=t.client_id))
              AND position($5 in COALESCE(t.description,''))=0
            RETURNING t.id`,
            [
              ticketId,
              actorId,
              `\n\n${marker}${new Date().toISOString()}]\n`,
              message,
              marker,
              actor.role,
            ],
          );
          if (saved.rowCount === 1) {
            await principal.revalidateSession();
            return { ticketId, messageId, replayed: false };
          }
          const existing = await database.query(
            `SELECT t.id,t.description,t.status FROM public.support_tickets t
            WHERE t.id=$1 AND (t.assigned_staff_id=$2 OR ($3='admin' AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=t.client_id AND c.role::text='client'))) AND ($3='admin' OR EXISTS
              (SELECT 1 FROM public.client_staff_assignments a WHERE a.staff_id=$2 AND a.client_id=t.client_id))`,
            [ticketId, actorId, actor.role],
          );
          if (existing.rowCount !== 1)
            fail("STAFF_SUPPORT_TICKET_NOT_FOUND", 404);
          if (String(existing.rows[0].description ?? "").includes(marker)) {
            await principal.revalidateSession();
            return { ticketId, messageId, replayed: true };
          }
          if (
            ["closed", "resolved"].includes(
              String(existing.rows[0].status).toLowerCase(),
            )
          )
            fail("SUPPORT_CONVERSATION_CLOSED", 409);
        }
        fail("STAFF_DATA_WRITE_CONFLICT", 409);
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
    async read(principal, { practiceId, page = "dashboard", signal } = {}) {
      if (signal?.aborted) fail("STAFF_DATA_UNAVAILABLE");
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      try {
        const actor = await actorFor(principal);
        // Count providers for each assigned practice so the list stays relational.
        const assignmentResult = ["admin", "supervisor"].includes(actor.role)
          ? await database.query(`SELECT p.id,p.company_name,p.full_name,p.email,
          (SELECT count(*)::int FROM public.providers pr WHERE pr.client_id=p.id) AS provider_count,
          (SELECT count(DISTINCT ci.insurance_id)::int FROM public.client_insurances ci WHERE ci.client_id=p.id) AS payer_count,
          (SELECT string_agg(s.full_name, ', ' ORDER BY lower(s.full_name)) FROM public.client_staff_assignments a JOIN public.profiles s ON s.id=a.staff_id WHERE a.client_id=p.id AND s.role::text='employee') AS owner_name,
          (SELECT a.staff_id FROM public.client_staff_assignments a JOIN public.profiles s ON s.id=a.staff_id WHERE a.client_id=p.id AND s.role::text='employee' ORDER BY lower(s.full_name) LIMIT 1) AS owner_id
          FROM public.profiles p WHERE p.role::text='client' ORDER BY p.company_name`)
          : await database.query(
              `SELECT p.id,p.company_name,p.full_name,p.email,
          (SELECT count(*)::int FROM public.providers pr WHERE pr.client_id=p.id) AS provider_count,
          (SELECT count(DISTINCT ci.insurance_id)::int FROM public.client_insurances ci WHERE ci.client_id=p.id) AS payer_count,
          (SELECT s.full_name FROM public.client_staff_assignments a JOIN public.profiles s ON s.id=a.staff_id WHERE a.client_id=p.id AND a.staff_id=$1 AND s.role::text='employee' LIMIT 1) AS owner_name,
          (SELECT a.staff_id FROM public.client_staff_assignments a JOIN public.profiles s ON s.id=a.staff_id WHERE a.client_id=p.id AND a.staff_id=$1 AND s.role::text='employee' LIMIT 1) AS owner_id
          FROM public.client_staff_assignments a JOIN public.profiles p ON p.id=a.client_id
          WHERE a.staff_id=$1 AND p.role::text='client' ORDER BY p.company_name`,
              [actor.id],
            );
        const choices = assignmentResult.rows.map((row) => ({
          id: row.id,
          name: row.company_name || row.full_name || "Practice",
          providerCount: row.provider_count,
          payerCount: row.payer_count,
          ownerName: row.owner_name || "Unassigned",
          ownerId: row.owner_id,
          contactName: row.full_name,
          email: row.email,
        }));
        if (!choices.length)
          fail(
            actor.role === "admin"
              ? "ADMIN_PRACTICES_UNAVAILABLE"
              : "STAFF_ASSIGNMENT_REQUIRED",
            403,
          );
        // A fresh local session can arrive with a non-database route key. Use the
        // first live authorized assignment until the UI receives the DB choices;
        // actual database IDs must match an assignment exactly.
        const requested = uuid(practiceId) ? practiceId : undefined;
        const practice = requested
          ? choices.find((row) => row.id === requested)
          : choices[0];
        if (!practice) fail("TENANT_SCOPE_DENIED", 403);
        const pageName = page || "dashboard";
        const needProviders = ["practices", "documents"].includes(pageName),
          needWork = [
            "dashboard",
            "actions",
            "documents",
            "submissions",
            "followups",
            "application",
            "reporting",
          ].includes(pageName),
          needDocuments = [
            "dashboard",
            "actions",
            "documents",
            "reporting",
          ].includes(pageName),
          needActivity = pageName === "reporting",
          needTickets = pageName === "support";
        const managementRole = ["supervisor", "admin"].includes(actor.role);
        const managerPages = new Set([
          "performance",
          "lead-queue",
          "insurance-taxonomy",
          "staff-management",
          "task-controls",
          "reminders-audit",
          "two-factor",
          "settings",
        ]);
        if (managerPages.has(pageName) && !managementRole)
          fail("MANAGEMENT_SCOPE_REQUIRED", 403);
        if (
          ["two-factor", "settings"].includes(pageName) &&
          actor.role !== "admin"
        )
          fail("ADMIN_SCOPE_REQUIRED", 403);
        const managementQueries = managementRole
          ? [
              database.query(`WITH scope AS (
            SELECT id FROM public.profiles WHERE role::text='client'
          ), work AS (
            SELECT w.* FROM public.work_items w JOIN scope c ON c.id=w.client_id
          ), enrollments AS (
            SELECT ci.* FROM public.client_insurances ci JOIN scope c ON c.id=ci.client_id
          ), documents AS (
            SELECT d.* FROM public.documents d JOIN scope c ON c.id=d.client_id
          ), tickets AS (
            SELECT t.* FROM public.support_tickets t JOIN scope c ON c.id=t.client_id
          )
          SELECT
            (SELECT count(*)::int FROM work WHERE lower(status::text) NOT IN ('completed','complete','done','closed','approved','rejected','cancelled','resolved')) AS pending,
            (SELECT count(*)::int FROM work WHERE hard_due_date=CURRENT_DATE AND lower(status::text) NOT IN ('completed','complete','done','closed','approved','rejected','cancelled','resolved')) AS due_today,
            (SELECT count(*)::int FROM enrollments WHERE submitted_at IS NOT NULL OR lower(status::text)='submitted') AS submitted,
            (SELECT count(*)::int FROM work WHERE hard_due_date<CURRENT_DATE AND lower(status::text) NOT IN ('completed','complete','done','closed','approved','rejected','cancelled','resolved')) AS overdue,
            (SELECT count(*)::int FROM documents WHERE lower(status::text)='approved') AS documents_approved,
            (SELECT count(*)::int FROM enrollments WHERE lower(status::text) IN ('pending','waiting','in progress')) AS payer_waiting,
            (SELECT count(*)::int FROM enrollments WHERE lower(status::text) IN ('closed','panel closed')) AS panels_closed,
            (SELECT count(*)::int FROM tickets WHERE lower(status) NOT IN ('closed','resolved') AND nullif(trim(staff_response),'') IS NULL) AS support_needs_response`),
              database.query(`WITH scope AS (SELECT id FROM public.profiles WHERE role::text='client'), eligible_staff AS (
            SELECT DISTINCT p.id,p.full_name FROM public.profiles p
            JOIN public.client_staff_assignments a ON a.staff_id=p.id
            JOIN scope c ON c.id=a.client_id
            WHERE p.role::text='employee'
          ), assigned AS (
            SELECT w.assigned_staff_id,w.client_id,w.status,w.hard_due_date
            FROM public.work_items w JOIN scope c ON c.id=w.client_id
            WHERE w.assigned_staff_id IS NOT NULL
          ), open_items AS (
            SELECT * FROM assigned WHERE lower(status::text) NOT IN ('completed','complete','done','closed','approved','rejected','cancelled','resolved')
          )
          SELECT s.id,s.full_name AS name,
            (SELECT count(DISTINCT a.client_id)::int FROM public.client_staff_assignments a WHERE a.staff_id=s.id) AS clients,
            (SELECT count(*)::int FROM assigned a WHERE a.assigned_staff_id=s.id AND lower(a.status::text) IN ('completed','complete','done','closed','approved','rejected','cancelled','resolved')) AS done,
            (SELECT count(*)::int FROM open_items a WHERE a.assigned_staff_id=s.id) AS remaining,
            (SELECT count(*)::int FROM open_items a WHERE a.assigned_staff_id=s.id AND a.hard_due_date=CURRENT_DATE) AS due_today,
            (SELECT count(*)::int FROM open_items a WHERE a.assigned_staff_id=s.id AND a.hard_due_date<CURRENT_DATE) AS overdue
          FROM eligible_staff s ORDER BY lower(s.full_name),s.id`),
            ]
          : [Promise.resolve(null), Promise.resolve(null)];
        // These management views are intentionally read-only. Return database
        // records only for pages that the authenticated role may open.
        let managementSections = null;
        if (managementRole) {
          managementSections = {};
          if (pageName === "performance") {
            const result =
              await database.query(`SELECT p.id,p.full_name AS name,c.task_type,c.min_daily,c.target_daily,c.max_daily,
              (SELECT count(*)::int FROM public.work_items w WHERE w.assigned_staff_id=p.id AND w.task_type=c.task_type AND w.created_at::date=CURRENT_DATE AND lower(w.status::text) NOT IN ('completed','complete','done','closed','approved','rejected','cancelled','resolved')) AS open_today,
              (SELECT count(*)::int FROM public.work_items w WHERE w.assigned_staff_id=p.id AND w.task_type=c.task_type AND w.completed_at::date=CURRENT_DATE) AS done_today
            FROM public.profiles p JOIN public.work_capacity_settings c ON c.staff_id=p.id
            WHERE p.role::text='employee' AND lower(p.email) LIKE '%@synthetic.invalid'
              AND EXISTS (SELECT 1 FROM public.client_staff_assignments a JOIN public.profiles cl ON cl.id=a.client_id WHERE a.staff_id=p.id AND cl.role::text='client')
            ORDER BY lower(p.full_name),c.task_type`);
            managementSections.performance = result.rows;
          } else if (pageName === "lead-queue") {
            const result =
              await database.query(`SELECT l.id,l.lead_name,l.company_name,l.status,l.governing_state,l.created_at,l.converted_at,s.full_name AS assigned_staff
            FROM public.intake_leads l JOIN public.profiles s ON s.id=l.assigned_staff_id
            WHERE s.role::text='employee' AND lower(s.email) LIKE '%@synthetic.invalid'
            ORDER BY l.created_at DESC,l.id LIMIT 200`);
            managementSections.leads = result.rows;
          } else if (pageName === "insurance-taxonomy") {
            const [payers, plans, mappings, states] = await Promise.all([
              database.query(`SELECT p.id,p.official_name,p.type,count(DISTINCT pl.id)::int AS plan_count,count(DISTINCT ci.id)::int AS enrollment_count
              FROM public.insurance_payers p LEFT JOIN public.insurance_plans pl ON pl.payer_id=p.id
              LEFT JOIN public.client_insurances ci ON ci.insurance_id=p.id
              GROUP BY p.id,p.official_name,p.type ORDER BY lower(p.official_name),p.id LIMIT 300`),
              database.query(`SELECT pl.id,pl.name,pl.type,p.official_name AS payer,s.name AS state_name,s.abbreviation AS state_abbreviation
              FROM public.insurance_plans pl JOIN public.insurance_payers p ON p.id=pl.payer_id
              JOIN public.states s ON s.id=pl.state_id ORDER BY lower(p.official_name),lower(pl.name) LIMIT 300`),
              database.query(`SELECT sp.name AS specialty,coalesce(l.name,'Unmapped') AS license,coalesce(l.abbreviation,'') AS abbreviation
              FROM public.specialties sp LEFT JOIN public.specialty_license_mappings m ON m.specialty_id=sp.id
              LEFT JOIN public.licenses l ON l.id=m.license_id ORDER BY lower(sp.name),lower(l.name) LIMIT 300`),
              database.query(
                "SELECT name,abbreviation FROM public.states ORDER BY lower(name) LIMIT 100",
              ),
            ]);
            managementSections.catalog = {
              payers: payers.rows,
              plans: plans.rows,
              mappings: mappings.rows,
              states: states.rows,
            };
          } else if (pageName === "two-factor" && actor.role === "admin") {
            const [
              challenges,
              sessions,
              portalCredentialRows,
              codeRequestRows,
              clientChoices,
              providerChoices,
              portalChoices,
            ] = await Promise.all([
              database.query(`SELECT p.full_name AS staff_name,c.created_at,c.expires_at,c.consumed_at,
                CASE WHEN c.consumed_at IS NOT NULL THEN 'Completed' WHEN c.expires_at<=now() THEN 'Expired' ELSE 'Pending' END AS status
              FROM public.staff_login_2fa_challenges c JOIN public.profiles p ON p.user_id=c.user_id
              WHERE p.role::text IN ('employee','supervisor','admin') AND lower(p.email) LIKE '%@synthetic.invalid'
              ORDER BY c.created_at DESC LIMIT 100`),
              database.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE revoked_at IS NULL AND expires_at>now())::int AS active
              FROM public.staff_login_2fa_sessions s JOIN public.profiles p ON p.user_id=s.user_id
              WHERE p.role::text IN ('employee','supervisor','admin') AND lower(p.email) LIKE '%@synthetic.invalid'`),
              database.query(`SELECT request.id,client.company_name AS practice,provider.full_name AS provider_name,
                request.field_name,request.status,request.created_at,request.field_value_encrypted
              FROM public.information_requests request
              JOIN public.profiles client ON client.id=request.client_id AND client.role::text='client'
              LEFT JOIN public.providers provider ON provider.id=request.provider_id AND provider.client_id=request.client_id
              WHERE lower(client.email) LIKE '%@synthetic.invalid'
              ORDER BY request.created_at DESC LIMIT 100`),
              database.query(`SELECT request.id,client.company_name AS practice,provider.full_name AS provider_name,
                portal.name AS portal_name,request.status,request.note,attempt.code_encrypted,attempt.submitted_at,attempt.expires_at
              FROM public.code_requests request
              JOIN public.profiles client ON client.id=request.client_id AND client.role::text='client'
              JOIN public.portals portal ON portal.id=request.portal_id
              LEFT JOIN public.providers provider ON provider.id=request.provider_id AND provider.client_id=request.client_id
              LEFT JOIN LATERAL (SELECT code_encrypted,submitted_at,expires_at FROM public.code_attempts
                WHERE request_id=request.id AND submitted_at IS NOT NULL ORDER BY created_at DESC LIMIT 1) attempt ON true
              WHERE lower(client.email) LIKE '%@synthetic.invalid' AND request.resolved_at IS NULL
              ORDER BY request.created_at DESC LIMIT 100`),
              database.query(`SELECT id,company_name AS name FROM public.profiles
                WHERE role::text='client' AND lower(email) LIKE '%@synthetic.invalid' ORDER BY lower(company_name),id`),
              database.query(`SELECT id,client_id,full_name AS name FROM public.providers
                ORDER BY lower(full_name),id`),
              database.query(
                "SELECT id,name,code_length FROM public.portals ORDER BY lower(name),id",
              ),
            ]);
            const decryptForLocalReview = async (rows, encryptedColumn) =>
              Promise.all(
                rows.map(async (row) => ({
                  ...row,
                  submitted_value: row[encryptedColumn]
                    ? await database
                        .decryptLocalField(row[encryptedColumn])
                        .catch(() => null)
                    : null,
                  [encryptedColumn]: undefined,
                })),
              );
            managementSections.twoFactor = {
              challenges: challenges.rows,
              sessions: sessions.rows[0],
              portalCredentials: await decryptForLocalReview(
                portalCredentialRows.rows,
                "field_value_encrypted",
              ),
              clientCodeRequests: await decryptForLocalReview(
                codeRequestRows.rows,
                "code_encrypted",
              ),
              clients: clientChoices.rows,
              providers: providerChoices.rows,
              portals: portalChoices.rows,
            };
          } else if (pageName === "staff-management") {
            const result =
              await database.query(`SELECT p.id,p.full_name AS name,count(DISTINCT a.client_id)::int AS practice_count,
              coalesce(array_remove(array_agg(DISTINCT coalesce(c.company_name,c.full_name)) FILTER (WHERE c.id IS NOT NULL),''),'{}') AS practices
            FROM public.profiles p LEFT JOIN public.client_staff_assignments a ON a.staff_id=p.id
            LEFT JOIN public.profiles c ON c.id=a.client_id AND c.role::text='client'
            WHERE p.role::text='employee' AND lower(p.email) LIKE '%@synthetic.invalid'
            GROUP BY p.id,p.full_name ORDER BY lower(p.full_name),p.id`);
            managementSections.staff = result.rows;
          } else if (pageName === "task-controls") {
            const [policies, capacity] = await Promise.all([
              database.query(`SELECT task_type,source_entity,trigger_status,priority,initial_delay_days,repeat_interval_days,sla_days,min_daily_target,target_daily,max_daily,working_days,active
              FROM public.task_policies ORDER BY priority DESC NULLS LAST,task_type LIMIT 300`),
              database.query(`SELECT p.full_name AS staff_name,c.task_type,c.min_daily,c.target_daily,c.max_daily
              FROM public.work_capacity_settings c JOIN public.profiles p ON p.id=c.staff_id
              WHERE p.role::text='employee' AND lower(p.email) LIKE '%@synthetic.invalid'
              ORDER BY lower(p.full_name),c.task_type LIMIT 300`),
            ]);
            managementSections.taskControls = {
              policies: policies.rows,
              capacity: capacity.rows,
            };
          } else if (pageName === "reminders-audit") {
            const [reminders, audit] = await Promise.all([
              database.query(`SELECT r.target_type,r.scheduled_for,r.sequence_number,r.channel,r.status,coalesce(c.company_name,c.full_name,'Practice') AS practice,coalesce(p.name,'Unknown policy') AS policy
              FROM public.reminder_schedules r LEFT JOIN public.reminder_policies p ON p.id=r.policy_id
              LEFT JOIN public.profiles c ON c.id=r.client_id AND c.role::text='client'
              ORDER BY r.scheduled_for DESC LIMIT 200`),
              database.query(`SELECT a.action,a.entity_type,a.created_at,coalesce(p.full_name,'System') AS actor
              FROM public.audit_logs a LEFT JOIN public.profiles p ON p.id=a.user_id OR p.user_id=a.user_id
              ORDER BY a.created_at DESC NULLS LAST LIMIT 100`),
            ]);
            managementSections.reminders = { rows: reminders.rows };
            managementSections.audit = audit.rows;
          } else if (pageName === "settings" && actor.role === "admin") {
            const result = await database.query(
              "SELECT key,updated_at FROM public.system_settings ORDER BY key LIMIT 200",
            );
            managementSections.settings = result.rows;
          }
        }
        const [
          practiceProfile,
          providers,
          documents,
          work,
          activity,
          tickets,
          overviewResult,
          workloadResult,
        ] = await Promise.all([
          database.query(
            "SELECT id,company_name,full_name FROM public.profiles WHERE id=$1 AND role::text='client'",
            [practice.id],
          ),
          needProviders
            ? database.query(
                "SELECT id,full_name,specialty,email,phone FROM public.providers WHERE client_id=$1 ORDER BY full_name",
                [practice.id],
              )
            : Promise.resolve({ rows: [] }),
          needDocuments
            ? database.query(
                "SELECT id,document_name,status::text AS status,is_required,file_path,provider_id,staff_note,updated_at FROM public.documents WHERE client_id=$1 ORDER BY updated_at DESC,id",
                [practice.id],
              )
            : Promise.resolve({ rows: [] }),
          needWork
            ? database.query(
                `SELECT w.id,w.task_type,w.source_type,w.source_id,w.client_insurance_id,w.provider_id,w.status,w.priority,w.generated_reason,w.completed_at,w.updated_at,w.hard_due_date::text AS hard_due_date,
              p.full_name AS provider_name,pay.official_name AS payer_name,s.name AS state_name,ci.status AS enrollment_status,
              assignee.full_name AS assigned_staff_name,
              d.id AS document_id,d.document_name,d.status::text AS document_status,(d.file_path IS NOT NULL) AS document_has_file,d.is_required AS document_required
            FROM public.work_items w
            LEFT JOIN public.profiles assignee ON assignee.id=w.assigned_staff_id AND $3='supervisor'
            LEFT JOIN public.providers p ON p.id=w.provider_id AND p.client_id=w.client_id
            LEFT JOIN public.client_insurances ci ON ci.id=w.client_insurance_id AND ci.client_id=w.client_id
            LEFT JOIN public.insurance_payers pay ON pay.id=ci.insurance_id
            LEFT JOIN public.states s ON s.id=ci.state_id
            LEFT JOIN public.documents d ON w.source_type='document' AND d.id=w.source_id AND d.client_id=w.client_id
            WHERE w.client_id=$1 AND (w.assigned_staff_id=$2 OR ($3 IN ('supervisor','admin') AND EXISTS
              (SELECT 1 FROM public.client_staff_assignments a WHERE a.client_id=w.client_id AND a.staff_id=w.assigned_staff_id)))
            ORDER BY w.priority DESC NULLS LAST,w.created_at DESC,w.id`,
                [practice.id, actor.id, actor.role],
              )
            : Promise.resolve({ rows: [] }),
          needActivity
            ? database.query(
                `SELECT e.id,e.staff_id,e.activity_type,e.occurred_at,e.source_type,e.source_id,e.metadata,
              p.full_name AS provider_name,pay.official_name AS payer_name,recorder.full_name AS staff_name
            FROM public.staff_activity_events e
            LEFT JOIN public.profiles recorder ON recorder.id=e.staff_id AND $3='supervisor'
            LEFT JOIN public.providers p ON p.id=e.provider_id
            LEFT JOIN public.insurance_payers pay ON pay.id=e.insurance_id
            WHERE e.client_id=$1 AND (e.staff_id=$2 OR e.verified IS TRUE OR ($3 IN ('supervisor','admin') AND EXISTS
              (SELECT 1 FROM public.client_staff_assignments a WHERE a.client_id=e.client_id AND a.staff_id=e.staff_id)))
            ORDER BY e.occurred_at DESC NULLS LAST,e.id DESC`,
                [practice.id, actor.id, actor.role],
              )
            : Promise.resolve({ rows: [] }),
          needTickets
            ? database.query(
                `SELECT t.id,t.assigned_staff_id,t.subject,t.category,t.description,t.status,t.priority,t.staff_response,t.last_response_at,t.created_at,t.updated_at
            FROM public.support_tickets t WHERE t.client_id=$1 AND (t.assigned_staff_id=$2 OR ($3 IN ('supervisor','admin') AND EXISTS
              (SELECT 1 FROM public.client_staff_assignments a WHERE a.client_id=t.client_id AND a.staff_id=t.assigned_staff_id)))
            ORDER BY t.updated_at DESC,t.id`,
                [practice.id, actor.id, actor.role],
              )
            : Promise.resolve({ rows: [] }),
          managementQueries[0],
          managementQueries[1],
        ]);
        if (practiceProfile.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
        const normalizeWork = work.rows.map((row) => ({
          id: row.id,
          taskType: row.task_type,
          sourceType: row.source_type,
          sourceId: row.source_id,
          clientInsuranceId: row.client_insurance_id,
          providerId: row.provider_id,
          providerName: row.provider_name,
          ...(pageName === "reporting" && row.assigned_staff_name ? { assignedStaffName: row.assigned_staff_name } : {}),
          payerName: row.payer_name,
          stateName: row.state_name,
          enrollmentStatus: row.enrollment_status,
          status: row.status,
          statusLabel: row.status,
          generatedReason: row.generated_reason,
          hardDueDate: row.hard_due_date,
          completedAt: row.completed_at,
          updatedAt: row.updated_at,
          documentId: row.document_id,
          documentName: row.document_name,
          documentStatus: row.document_status,
          documentHasFile: row.document_has_file === true,
          documentRequired: row.document_required === true,
          blocker:
            row.document_status === "Action Required"
              ? "Required synthetic document is still missing"
              : undefined,
        }));
        const normalizeEvents = activity.rows.map((row) => ({
          id: row.id,
          staffId: row.staff_id,
          ...(row.staff_name ? { actorName: row.staff_name } : {}),
          activityType: row.activity_type,
          occurredAt: row.occurred_at,
          sourceId: row.source_id,
          providerName: row.provider_name,
          payerName: row.payer_name,
          summary:
            row.metadata?.summary ||
            row.activity_type ||
            "Staff activity recorded",
          synthetic: row.metadata?.synthetic === true,
        }));
        const normalizeTickets = tickets.rows.map((row) => ({
          id: row.id,
          assignedStaffId: row.assigned_staff_id,
          subject: row.subject,
          category: row.category,
          status: row.status,
          priority: row.priority,
          description: row.description,
          staffResponse: row.staff_response,
          lastResponseAt: row.last_response_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          clientName: practice.name,
        }));
        await principal.revalidateSession();
        const safeDocuments = documents.rows.map(
          ({
            id,
            document_name,
            status,
            is_required,
            file_path,
            provider_id,
            staff_note,
            updated_at,
          }) => ({
            id,
            document_name,
            status,
            is_required,
            hasFile: !!file_path,
            provider_id,
            staff_note,
            updated_at,
          }),
        );
        const management = managementRole
          ? {
              canReassignPractice: /@synthetic\.invalid$/i.test(practice.email ?? ""),
              summary: overviewResult.rows[0],
              workload: workloadResult.rows.map((row) => ({
                ...row,
                capacityLabel: "Not inferred from completed-work counts",
              })),
              sections: managementSections,
            }
          : null;
        return buildStaffWorkspace({
          actor,
          practice,
          choices,
          workItems: normalizeWork,
          events: normalizeEvents,
          tickets: normalizeTickets,
          providers: providers.rows,
          documents: safeDocuments,
          management,
          local: true,
        });
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
    async readDirectory(principal, { practiceId, intakeOptions = false } = {}) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      try {
        const actor = await actorFor(principal);
        if (!["admin", "supervisor"].includes(actor.role))
          fail("MANAGEMENT_SCOPE_REQUIRED", 403);
        if (!practiceId) {
          if (actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
          await principal.revalidateSession();
          const [staff, states, taxonomy, plans] = await Promise.all([
            database.query(
              "SELECT id,full_name AS name FROM public.profiles WHERE role::text='employee' AND lower(email) LIKE '%@synthetic.invalid' ORDER BY full_name",
            ),
            intakeOptions
              ? database.query(
                  "SELECT id,name,abbreviation FROM public.states ORDER BY lower(name) LIMIT 100",
                )
              : Promise.resolve({ rows: [] }),
            intakeOptions
              ? database.query(`SELECT sp.id AS specialty_id,sp.name AS specialty_name,
                l.id AS license_id,l.name AS license_name,l.abbreviation AS license_abbreviation
                FROM public.specialties sp
                LEFT JOIN public.specialty_license_mappings m ON m.specialty_id=sp.id
                LEFT JOIN public.licenses l ON l.id=m.license_id
                ORDER BY lower(sp.name),lower(l.name) LIMIT 500`)
              : Promise.resolve({ rows: [] }),
            intakeOptions
              ? database.query(`SELECT pr.id AS requirement_id,pr.payer_id,
                p.official_name AS payer_name,pr.plan_id,
                COALESCE(pl.name,p.official_name) AS plan_name,
                pr.state_id,s.name AS state_name,pr.specialty_id,sp.name AS specialty_name,
                pr.license_id,l.name AS license_name,pr.enrollment_type
                FROM public.payer_requirements pr
                JOIN public.insurance_payers p ON p.id=pr.payer_id
                LEFT JOIN public.insurance_plans pl ON pl.id=pr.plan_id
                LEFT JOIN public.states s ON s.id=pr.state_id
                LEFT JOIN public.specialties sp ON sp.id=pr.specialty_id
                LEFT JOIN public.licenses l ON l.id=pr.license_id
                ORDER BY lower(p.official_name),lower(COALESCE(pl.name,p.official_name)) LIMIT 1000`)
              : Promise.resolve({ rows: [] }),
          ]);
          const result = { staff: staff.rows };
          if (intakeOptions) {
            result.states = states.rows;
            result.specialtyLicenses = taxonomy.rows;
            result.payerMatrix = plans.rows;
          }
          return result;
        }
        const practiceResult = await database.query(
          `SELECT p.id,p.company_name,p.full_name,p.email,p.tax_id,p.npi,
          (SELECT a.staff_id FROM public.client_staff_assignments a
            JOIN public.profiles s ON s.id=a.staff_id
            WHERE a.client_id=p.id AND s.role::text='employee'
            ORDER BY lower(s.full_name) LIMIT 1) AS assigned_staff_id
          FROM public.profiles p
          WHERE p.id=$1 AND p.role::text='client'
            AND lower(p.email) LIKE '%@synthetic.invalid'`,
          [practiceId],
        );
        if (practiceResult.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
        await principal.revalidateSession();
        const [staff, providers, licenses, payerEnrollments, documents] =
          await Promise.all([
            database.query(
              "SELECT id,full_name AS name FROM public.profiles WHERE role::text='employee' AND lower(email) LIKE '%@synthetic.invalid' ORDER BY full_name",
            ),
            database.query(
              "SELECT id,full_name,npi,specialty,email,phone FROM public.providers WHERE client_id=$1 ORDER BY lower(full_name),id",
              [practiceId],
            ),
            database.query(
              `SELECT l.provider_id,l.state_id,s.name AS state_name,l.license_type,
              l.license_number,l.status,COALESCE(c.name,l.license_type) AS license_name
              FROM public.provider_state_licenses l
              LEFT JOIN public.states s ON s.id=l.state_id
              LEFT JOIN public.licenses c ON c.abbreviation=l.license_type
              WHERE l.provider_id IN (SELECT id FROM public.providers WHERE client_id=$1)
              ORDER BY lower(s.name),l.license_type`,
              [practiceId],
            ),
            database.query(
              `SELECT ci.id,ci.provider_id,ci.status,ci.state_id,s.name AS state_name,
              p.official_name AS payer_name,COALESCE(pl.name,p.official_name) AS plan_name
              FROM public.client_insurances ci
              JOIN public.insurance_payers p ON p.id=ci.insurance_id
              LEFT JOIN public.insurance_plans pl ON pl.id=ci.plan_id
              LEFT JOIN public.states s ON s.id=ci.state_id
              WHERE ci.client_id=$1 ORDER BY lower(p.official_name),ci.id`,
              [practiceId],
            ),
            database.query(
              `SELECT id,provider_id,document_name,status::text AS status,is_required
              FROM public.documents WHERE client_id=$1 ORDER BY lower(document_name),id`,
              [practiceId],
            ),
          ]);
        const row = practiceResult.rows[0];
        const providerRows = providers.rows.map((provider) => ({
          ...provider,
          licenses: licenses.rows.filter(
            (license) => license.provider_id === provider.id,
          ),
          payers: payerEnrollments.rows.filter(
            (enrollment) => enrollment.provider_id === provider.id,
          ),
          documents: documents.rows.filter(
            (document) => document.provider_id === provider.id,
          ),
        }));
        return {
          practice: {
            id: row.id,
            companyName: row.company_name || row.full_name || "Practice",
            contactName: row.full_name || "",
            email: row.email || "",
            taxId: row.tax_id || "",
            npiType2: row.npi || "",
            assignedStaffId: row.assigned_staff_id || "",
          },
          staff: staff.rows,
          providers: providerRows,
          payerEnrollments: payerEnrollments.rows,
          documents: documents.rows.filter((document) => !document.provider_id),
        };
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
    async createPractice(principal, input = {}) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const intake = normalizePracticeIntake(input);
      try {
        const actor = await actorFor(principal);
        if (actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
        const practiceId = randomUUID();
        let enrollmentCount = 0;

        // Commit the practice and all linked onboarding records as one save.
        await database.transaction(async (query) => {
          const staff = await query(
            "SELECT id FROM public.profiles WHERE id=$1 AND role::text='employee' AND lower(email) LIKE '%@synthetic.invalid'",
            [intake.staffId],
          );
          if (staff.rowCount !== 1) fail("STAFF_DIRECTORY_ENTRY_INVALID", 400);
          const existing = await query(
            "SELECT id FROM public.profiles WHERE lower(email)=$1 LIMIT 1",
            [intake.email],
          );
          if (existing.rowCount) fail("PRACTICE_EMAIL_ALREADY_EXISTS", 409);
          const state = await query(
            "SELECT id FROM public.states WHERE id=$1",
            [intake.primaryStateId],
          );
          if (state.rowCount !== 1) fail("PRACTICE_RELATION_INVALID", 400);

          await query(
            "INSERT INTO public.profiles(id,full_name,company_name,role,email,assigned_staff_id,setup_completed,tax_id,npi) VALUES($1,$2,$3,'client',$4,$5,false,$6,$7)",
            [
              practiceId,
              intake.contactName,
              intake.companyName,
              intake.email,
              intake.staffId,
              intake.taxId || null,
              intake.npi,
            ],
          );
          const providerIds = await insertIntakeProviders(
            query,
            practiceId,
            intake.providers,
          );
          await query(
            "INSERT INTO public.client_staff_assignments(client_id,staff_id,created_by) VALUES($1,$2,$3)",
            [practiceId, intake.staffId, actor.id],
          );
          enrollmentCount = await insertIntakeEnrollments(
            query,
            practiceId,
            intake.providers,
            providerIds,
            intake.selectedPlans,
            intake.customPlans,
          );
          await insertIntakeDocuments(
            query,
            practiceId,
            providerIds,
            intake.documentRequirements,
          );
          await query(
            "INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id) VALUES($1,'practice.created',$2,'practice',$2)",
            [actor.id, practiceId],
          );
          await principal.revalidateSession();
        });
        await principal.revalidateSession();
        return {
          practiceId,
          name: intake.companyName,
          assignedStaffId: intake.staffId,
          providerCount: intake.providers.length,
          enrollmentCount,
        };
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        if (error?.code === "23505") fail("PRACTICE_EMAIL_ALREADY_EXISTS", 409);
        if (error?.code === "23503") fail("PRACTICE_RELATION_INVALID", 400);
        if (error?.code === "42501") fail("STAFF_DATABASE_ACCESS_DENIED", 403);
        fail("STAFF_DATA_UNAVAILABLE", 503);
      }
    },
    // Edit the practice profile and employee link together in one transaction.
    async updatePractice(principal, input = {}) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const practiceId = uuid(input.practiceId) ? input.practiceId : null,
        companyName =
          typeof input.companyName === "string" ? input.companyName.trim() : "",
        contactName =
          typeof input.contactName === "string" ? input.contactName.trim() : "",
        email =
          typeof input.email === "string"
            ? input.email.trim().toLowerCase()
            : "",
        staffId = uuid(input.assignedStaffId) ? input.assignedStaffId : null;
      const taxId = typeof input.taxId === "string" ? input.taxId.trim() : "",
        npiType2 =
          typeof input.npiType2 === "string" ? input.npiType2.trim() : "";
      if (
        !practiceId ||
        !companyName ||
        companyName.length > 160 ||
        !contactName ||
        contactName.length > 120 ||
        !/^[a-z0-9][a-z0-9._+-]{0,63}@synthetic\.invalid$/.test(email) ||
        !staffId ||
        taxId.length > 32 ||
        (npiType2 && !/^\d{10}$/.test(npiType2))
      )
        fail("PRACTICE_INPUT_INVALID", 400);
      try {
        const actor = await actorFor(principal);
        if (actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
        await database.transaction(async (query) => {
          const practice = await query(
            "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client' AND lower(email) LIKE '%@synthetic.invalid' FOR UPDATE",
            [practiceId],
          );
          if (practice.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
          const staff = await query(
            "SELECT id FROM public.profiles WHERE id=$1 AND role::text='employee' AND lower(email) LIKE '%@synthetic.invalid'",
            [staffId],
          );
          if (staff.rowCount !== 1) fail("STAFF_DIRECTORY_ENTRY_INVALID", 400);
          const duplicate = await query(
            "SELECT id FROM public.profiles WHERE lower(email)=$1 AND id<>$2 LIMIT 1",
            [email, practiceId],
          );
          if (duplicate.rowCount) fail("PRACTICE_EMAIL_ALREADY_EXISTS", 409);
          await query(
            "UPDATE public.profiles SET full_name=$2,company_name=$3,email=$4,assigned_staff_id=$5,tax_id=$6,npi=$7 WHERE id=$1",
            [
              practiceId,
              contactName,
              companyName,
              email,
              staffId,
              taxId || null,
              npiType2 || null,
            ],
          );
          await query(
            "DELETE FROM public.client_staff_assignments a USING public.profiles p WHERE a.staff_id=p.id AND a.client_id=$1 AND p.role::text='employee'",
            [practiceId],
          );
          await query(
            "INSERT INTO public.client_staff_assignments(client_id,staff_id,created_by) VALUES($1,$2,$3)",
            [practiceId, staffId, actor.id],
          );
          await query(
            "INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id) VALUES($1,'practice.updated',$2,'practice',$2)",
            [actor.id, practiceId],
          );
          await principal.revalidateSession();
        });
        await principal.revalidateSession();
        return { practiceId, name: companyName, assignedStaffId: staffId };
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        if (error?.code === "23505") fail("PRACTICE_EMAIL_ALREADY_EXISTS", 409);
        if (error?.code === "23503") fail("PRACTICE_RELATION_INVALID", 400);
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
    // Remove one synthetic practice and let its foreign keys cascade linked records.
    async deletePractice(principal, practiceIdValue) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const practiceId = uuid(practiceIdValue) ? practiceIdValue : null;
      if (!practiceId) fail("PRACTICE_INPUT_INVALID", 400);
      try {
        const actor = await actorFor(principal);
        if (actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
        const deleted = await database.transaction(async (query) => {
          const practice = await query(
            "SELECT id,company_name FROM public.profiles WHERE id=$1 AND role::text='client' AND lower(email) LIKE '%@synthetic.invalid' FOR UPDATE",
            [practiceId],
          );
          if (practice.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
          const files = await query(
            "SELECT id FROM public.documents WHERE client_id=$1 AND file_path='local-documents/'||id::text||'.txt' AND id::text LIKE 'b6000000-%'",
            [practiceId],
          );
          const providerRows = await query(
            "SELECT id FROM public.providers WHERE client_id=$1",
            [practiceId],
          );
          const documentRows = await query(
            "SELECT id FROM public.documents WHERE client_id=$1",
            [practiceId],
          );
          const enrollmentRows = await query(
            "SELECT id FROM public.client_insurances WHERE client_id=$1",
            [practiceId],
          );
          await query("DELETE FROM public.email_log WHERE target_user_id=$1", [
            practiceId,
          ]);
          await query(
            `DELETE FROM public.audit_logs WHERE target_id=$1 OR entity_id=$1
            OR target_id=ANY($2::uuid[]) OR entity_id=ANY($2::uuid[])
            OR target_id=ANY($3::uuid[]) OR entity_id=ANY($3::uuid[])
            OR target_id=ANY($4::uuid[]) OR entity_id=ANY($4::uuid[])`,
            [
              practiceId,
              providerRows.rows.map((row) => row.id),
              documentRows.rows.map((row) => row.id),
              enrollmentRows.rows.map((row) => row.id),
            ],
          );
          const profile = await query(
            "DELETE FROM public.profiles WHERE id=$1 AND role::text='client' RETURNING id",
            [practiceId],
          );
          if (profile.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
          await principal.revalidateSession();
          return {
            name: practice.rows[0].company_name,
            fileIds: files.rows.map((row) => row.id),
          };
        });
        await principal.revalidateSession();
        let fileCleanupPending = false;
        if (deleted.fileIds.length) {
          if (!uploadStore) fileCleanupPending = true;
          else
            try {
              for (const fileId of deleted.fileIds)
                await uploadStore.remove(fileId);
            } catch {
              fileCleanupPending = true;
            }
        }
        return {
          practiceId,
          name: deleted.name,
          deletedRecords: true,
          fileCleanupPending,
        };
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        if (error?.code === "23503") fail("PRACTICE_DELETE_CONFLICT", 409);
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
    // Edit a provider only inside the synthetic practice that owns the row.
    async updateProvider(principal, input = {}) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const providerId = uuid(input.providerId) ? input.providerId : null;
      const practiceId = uuid(input.practiceId) ? input.practiceId : null;
      const fullName =
        typeof input.fullName === "string" ? input.fullName.trim() : "";
      const npi = typeof input.npi === "string" ? input.npi.trim() : "";
      const email =
        typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
      if (
        !providerId ||
        !practiceId ||
        !fullName ||
        fullName.length > 160 ||
        !/^\d{10}$/.test(npi) ||
        (email &&
          (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
      )
        fail("PROVIDER_INPUT_INVALID", 400);
      try {
        const actor = await actorFor(principal);
        if (actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
        await database.transaction(async (query) => {
          const practice = await query(
            "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client' AND lower(email) LIKE '%@synthetic.invalid' FOR UPDATE",
            [practiceId],
          );
          if (practice.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
          const result = await query(
            "UPDATE public.providers SET full_name=$3,npi=$4,email=$5 WHERE id=$1 AND client_id=$2 RETURNING id",
            [providerId, practiceId, fullName, npi, email || null],
          );
          if (result.rowCount !== 1) {
            const visible = await query(
              "SELECT id FROM public.providers WHERE id=$1 AND client_id=$2",
              [providerId, practiceId],
            );
            if (visible.rowCount === 1)
              fail("STAFF_DATABASE_ACCESS_DENIED", 403);
            fail("PROVIDER_NOT_FOUND", 404);
          }
          await query(
            "INSERT INTO public.audit_logs(user_id,action,target_id,entity_type,entity_id) VALUES($1,'provider.updated',$2,'provider',$2)",
            [actor.id, providerId],
          );
          await principal.revalidateSession();
        });
        await principal.revalidateSession();
        return { practiceId, providerId };
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        if (error?.code === "42501") fail("STAFF_DATABASE_ACCESS_DENIED", 403);
        fail("STAFF_DATA_UNAVAILABLE", 503);
      }
    },
    // Delete the provider's own enrollments, documents, work, and related history.
    async deleteProvider(principal, providerIdValue, practiceIdValue) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const providerId = uuid(providerIdValue) ? providerIdValue : null;
      const practiceId = uuid(practiceIdValue) ? practiceIdValue : null;
      if (!providerId || !practiceId) fail("PROVIDER_INPUT_INVALID", 400);
      try {
        const actor = await actorFor(principal);
        if (actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
        const removed = await database.transaction(async (query) => {
          const provider = await query(
            `SELECT p.id,p.full_name FROM public.providers p
            JOIN public.profiles c ON c.id=p.client_id
            WHERE p.id=$1 AND p.client_id=$2 AND c.role::text='client'
              AND lower(c.email) LIKE '%@synthetic.invalid' FOR UPDATE OF p,c`,
            [providerId, practiceId],
          );
          if (provider.rowCount !== 1) fail("PROVIDER_NOT_FOUND", 404);
          const files = await query(
            "SELECT id FROM public.documents WHERE client_id=$1 AND provider_id=$2 AND file_path='local-documents/'||id::text||'.txt' AND id::text LIKE 'b6000000-%'",
            [practiceId, providerId],
          );
          const enrollmentRows = await query(
            "SELECT id FROM public.client_insurances WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          const documentRows = await query(
            "SELECT id FROM public.documents WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.audit_logs WHERE target_id=$1 OR entity_id=$1 OR target_id=ANY($2::uuid[]) OR entity_id=ANY($2::uuid[])",
            [
              providerId,
              [
                ...enrollmentRows.rows.map((row) => row.id),
                ...documentRows.rows.map((row) => row.id),
              ],
            ],
          );
          await query(
            "DELETE FROM public.work_items WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.insurance_status_events WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.payer_followups WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.information_requests WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.code_requests WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.milestones WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.staff_activity_events WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.client_insurances WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          await query(
            "DELETE FROM public.documents WHERE client_id=$1 AND provider_id=$2",
            [practiceId, providerId],
          );
          const result = await query(
            "DELETE FROM public.providers WHERE id=$1 AND client_id=$2 RETURNING id",
            [providerId, practiceId],
          );
          if (result.rowCount !== 1) {
            const visible = await query(
              "SELECT id FROM public.providers WHERE id=$1 AND client_id=$2",
              [providerId, practiceId],
            );
            if (visible.rowCount === 1)
              fail("STAFF_DATABASE_ACCESS_DENIED", 403);
            fail("PROVIDER_NOT_FOUND", 404);
          }
          await principal.revalidateSession();
          return {
            name: provider.rows[0].full_name,
            fileIds: files.rows.map((row) => row.id),
          };
        });
        await principal.revalidateSession();
        let fileCleanupPending = false;
        if (removed.fileIds.length) {
          if (!uploadStore) fileCleanupPending = true;
          else
            try {
              for (const fileId of removed.fileIds)
                await uploadStore.remove(fileId);
            } catch {
              fileCleanupPending = true;
            }
        }
        return {
          practiceId,
          providerId,
          name: removed.name,
          fileCleanupPending,
        };
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        if (error?.code === "23503") fail("PROVIDER_DELETE_CONFLICT", 409);
        if (error?.code === "42501") fail("STAFF_DATABASE_ACCESS_DENIED", 403);
        fail("STAFF_DATA_UNAVAILABLE", 503);
      }
    },
    async reassignPractice(principal, { practiceId, newStaffId, reason } = {}) {
      if (
        !identityFor(principal) ||
        typeof principal?.revalidateSession !== "function"
      )
        fail("STAFF_SCOPE_REQUIRED", 403);
      await principal.revalidateSession();
      const practiceKey = uuid(practiceId) ? practiceId : null,
        staffKey = uuid(newStaffId) ? newStaffId : null,
        note = typeof reason === "string" ? reason.trim() : "";
      if (!practiceKey || !staffKey || !note || note.length > 500)
        fail("LOCAL_INPUT_INVALID", 400);
      try {
        const actor = await actorFor(principal);
        if (!["admin", "supervisor"].includes(actor.role))
          fail("MANAGEMENT_SCOPE_REQUIRED", 403);
        const result = await database.transaction(async (query) => {
          const practice = await query(
            "SELECT id FROM public.profiles WHERE id=$1 AND role::text='client' AND lower(email) LIKE '%@synthetic.invalid' FOR UPDATE",
            [practiceKey],
          );
          if (practice.rowCount !== 1) fail("TENANT_SCOPE_DENIED", 403);
          const staff = await query(
            "SELECT id FROM public.profiles WHERE id=$1 AND role::text='employee' AND lower(email) LIKE '%@synthetic.invalid'",
            [staffKey],
          );
          if (staff.rowCount !== 1) fail("STAFF_DIRECTORY_ENTRY_INVALID", 400);
          const old = await query(
            "SELECT a.staff_id FROM public.client_staff_assignments a JOIN public.profiles p ON p.id=a.staff_id WHERE a.client_id=$1 AND p.role::text='employee' FOR UPDATE",
            [practiceKey],
          );
          const deleted = await query(
            "DELETE FROM public.client_staff_assignments a USING public.profiles p WHERE a.staff_id=p.id AND a.client_id=$1 AND p.role::text='employee'",
            [practiceKey],
          );
          await query(
            "INSERT INTO public.client_staff_assignments(client_id,staff_id) VALUES($1,$2) ON CONFLICT(client_id,staff_id) DO NOTHING",
            [practiceKey, staffKey],
          );
          const previousIds = [...new Set(old.rows.map((row) => row.staff_id))];
          let workCount = 0,
            ticketCount = 0;
          if (previousIds.length) {
            const work = await query(
              "UPDATE public.work_items SET assigned_staff_id=$2,updated_at=now() WHERE client_id=$1 AND assigned_staff_id=ANY($3::uuid[]) AND status::text NOT IN ('completed','approved','rejected','cancelled','resolved') RETURNING id",
              [practiceKey, staffKey, previousIds],
            );
            workCount = work.rowCount;
            const tickets = await query(
              "UPDATE public.support_tickets SET assigned_staff_id=$2,updated_at=now() WHERE client_id=$1 AND assigned_staff_id=ANY($3::uuid[]) AND status::text NOT IN ('closed','resolved') RETURNING id",
              [practiceKey, staffKey, previousIds],
            );
            ticketCount = tickets.rowCount;
          }
          await query(
            `INSERT INTO public.staff_activity_events
            (id,staff_id,client_id,activity_type,occurred_at,source_type,source_id,verified,metadata)
            VALUES(gen_random_uuid(),$1,$2,'practice.reassigned',now(),'practice',$2,false,$3::jsonb)`,
            [
              actor.id,
              practiceKey,
              JSON.stringify({
                synthetic: true,
                summary:
                  "Practice responsibility reassigned by an administrator.",
                reason: note,
                previousStaffIds: old.rows.map((row) => row.staff_id),
                newStaffId: staffKey,
              }),
            ],
          );
          await principal.revalidateSession();
          return {
            practiceId: practiceKey,
            staffId: staffKey,
            previousStaff: old.rows.map((row) => row.staff_id),
            assignmentChanges: deleted.rowCount,
            workItemsChanged: workCount,
            ticketsChanged: ticketCount,
          };
        });
        await principal.revalidateSession();
        return result;
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail(
          error?.code === "42501"
            ? "STAFF_DATABASE_ACCESS_DENIED"
            : "STAFF_DATA_UNAVAILABLE",
          error?.code === "42501" ? 403 : 503,
        );
      }
    },
  };
}
