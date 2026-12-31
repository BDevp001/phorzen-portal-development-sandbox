import { AdapterError } from "../staging/config.mjs";
import { bounded } from "../staging/bounded.mjs";
import { buildStaffWorkspace } from "../staging/staff-data-contract.mjs";
import { serviceOrigin } from "./http.mjs";

const fail = (code, status = 503) => {
  throw new AdapterError(code, status);
};
const uuid = (value) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value ?? "",
  );
const inFilter = (values) =>
  `in.(${values.map((value) => `"${value}"`).join(",")})`;

/** Hosted relational staff adapter. Supabase receives the signed-in JWT on every
 * query, so table grants and tenant RLS policies remain the authorization boundary.
 */
export function createSupabaseStaffData({
  publishableKey,
  objects,
  fetchImpl = fetch,
  milliseconds = 2500,
}) {
  if (!/^sb_publishable_[A-Za-z0-9_-]{8,200}$/.test(publishableKey ?? ""))
    fail("PUBLISHABLE_DATA_KEY_REQUIRED");
  const actors = new WeakMap();
  async function rows(
    table,
    columns,
    filters,
    { token, signal, method = "GET", body, prefer } = {},
  ) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_.-]{20,12000}$/.test(token))
      fail("SESSION_REQUIRED", 401);
    const pageSize = 1000,
      all = [];
    for (let offset = 0; ; offset += pageSize) {
      const url = new URL(`/rest/v1/${table}`, serviceOrigin);
      url.searchParams.set("select", columns);
      url.searchParams.set("limit", String(pageSize));
      url.searchParams.set("offset", String(offset));
      for (const [key, value] of Object.entries(filters))
        url.searchParams.set(key, value);
      let response;
      try {
        response = await bounded(
          (abort) =>
            fetchImpl(url.href, {
              method,
              headers: {
                apikey: publishableKey,
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
                ...(body !== undefined
                  ? { "Content-Type": "application/json" }
                  : {}),
                ...(prefer ? { Prefer: prefer } : {}),
              },
              ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
              cache: "no-store",
              redirect: "error",
              signal: abort,
            }),
          { signal, milliseconds, code: "STAFF_DATA_TIMEOUT" },
        );
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail("STAFF_DATA_UNAVAILABLE");
      }
      if (!response.ok) {
        response.body?.cancel().catch(() => {});
        if (response.status === 401 || response.status === 403)
          fail("STAFF_DATA_ACCESS_DENIED", 403);
        fail("STAFF_DATA_UNAVAILABLE");
      }
      let data;
      try {
        data = await bounded((abort) => response.json(), {
          signal,
          milliseconds,
          code: "STAFF_DATA_TIMEOUT",
        });
      } catch {
        fail("STAFF_DATA_RESPONSE_INVALID");
      }
      if (!Array.isArray(data)) fail("STAFF_DATA_RESPONSE_INVALID");
      all.push(...data);
      if (method !== "GET" || data.length < pageSize) return all;
      if (offset >= 99000) fail("STAFF_DATA_RESPONSE_TOO_LARGE");
    }
  }
  async function actorFor(principal, token, signal) {
    if (!uuid(principal?.subject)) return null;
    const profiles = await rows(
      "profiles",
      "id,full_name,role,user_id",
      {
        user_id: `eq.${principal.subject}`,
        role: "in.(employee,supervisor,admin)",
      },
      { token, signal },
    );
    if (profiles.length !== 1) return null;
    const profile = profiles[0];
    if (
      profile.user_id !== principal.subject ||
      !["employee", "supervisor", "admin"].includes(profile.role)
    )
      fail("STAFF_SCOPE_REQUIRED", 403);
    const actor = {
      id: profile.id,
      name: profile.full_name || "Staff",
      role: profile.role === "employee" ? "staff" : profile.role,
    };
    actors.set(principal, actor);
    return actor;
  }
  // Keep multi-row writes inside Postgres while the caller's JWT and RLS apply.
  async function rpc(name, args, { token, signal } = {}) {
    const url = new URL(`/rest/v1/rpc/${name}`, serviceOrigin);
    let response;
    try {
      response = await bounded(
        (abort) =>
          fetchImpl(url.href, {
            method: "POST",
            headers: {
              apikey: publishableKey,
              Authorization: `Bearer ${token}`,
              Accept: "application/json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify(args),
            cache: "no-store",
            redirect: "error",
            signal: abort,
          }),
        { signal, milliseconds, code: "STAFF_DATA_TIMEOUT" },
      );
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      fail("STAFF_DATA_UNAVAILABLE");
    }
    if (!response.ok) {
      let detail = "";
      let sqlState = "";
      try {
        const payload = await response.json();
        detail = String(payload?.message ?? "");
        sqlState = String(payload?.code ?? "");
      } catch {}
      if (response.status === 401 || response.status === 403)
        fail("STAFF_DATABASE_ACCESS_DENIED", 403);
      if (detail.includes("PROVIDER_NOT_FOUND") || detail.includes("STAFF_DOCUMENT_NOT_FOUND"))
        fail(detail.includes("PROVIDER_NOT_FOUND") ? "PROVIDER_NOT_FOUND" : "STAFF_DOCUMENT_NOT_FOUND", 404);
      if (detail.includes("STAFF_DOCUMENT_NOT_REVIEWABLE"))
        fail("STAFF_DOCUMENT_NOT_REVIEWABLE", 409);
      if (detail.includes("STAFF_DOCUMENT_NOT_REQUESTABLE"))
        fail("STAFF_DOCUMENT_NOT_REQUESTABLE", 409);
      if (detail.includes("TENANT_SCOPE_DENIED"))
        fail("TENANT_SCOPE_DENIED", 403);
      if (detail.includes("STAFF_SCOPE_REQUIRED") || detail.includes("ADMIN_SCOPE_REQUIRED"))
        fail(detail.includes("ADMIN_SCOPE_REQUIRED") ? "ADMIN_SCOPE_REQUIRED" : "STAFF_SCOPE_REQUIRED", 403);
      if (detail.includes("PRACTICE_EMAIL_ALREADY_EXISTS"))
        fail("PRACTICE_EMAIL_ALREADY_EXISTS", 409);
      if (response.status === 400 || response.status === 422)
        fail(detail.includes("RELATION") ? "PRACTICE_RELATION_INVALID" : "PRACTICE_INPUT_INVALID", 400);
      if (response.status === 409 || sqlState === "23505") fail("STAFF_DATA_WRITE_CONFLICT", 409);
      if (response.status === 404) fail("TENANT_SCOPE_DENIED", 404);
      fail("STAFF_DATA_UNAVAILABLE");
    }
    try {
      return await bounded((abort) => response.json(), {
        signal,
        milliseconds,
        code: "STAFF_DATA_TIMEOUT",
      });
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      fail("STAFF_DATA_RESPONSE_INVALID");
    }
  }
  async function reassignRpc(principal, input, { token, signal } = {}) {
    await principal.revalidateSession();
    const actor =
      actors.get(principal) || (await actorFor(principal, token, signal));
    if (!actor || actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
    const practiceId = input?.practiceId,
      newStaffId = input?.newStaffId,
      reason = typeof input?.reason === "string" ? input.reason.trim() : "";
    if (
      !uuid(practiceId) ||
      !uuid(newStaffId) ||
      !reason ||
      reason.length > 500
    )
      fail("LOCAL_INPUT_INVALID", 400);
    const url = new URL("/rest/v1/rpc/admin_reassign_practice", serviceOrigin);
    let response;
    try {
      response = await bounded(
        (abort) =>
          fetchImpl(url.href, {
            method: "POST",
            headers: {
              apikey: publishableKey,
              Authorization: `Bearer ${token}`,
              Accept: "application/json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              p_practice_id: practiceId,
              p_new_staff_id: newStaffId,
              p_reason: reason,
            }),
            cache: "no-store",
            redirect: "error",
            signal: abort,
          }),
        { signal, milliseconds, code: "STAFF_DATA_TIMEOUT" },
      );
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      fail("STAFF_DATA_UNAVAILABLE");
    }
    if (!response.ok) {
      response.body?.cancel().catch(() => {});
      if (response.status === 401 || response.status === 403)
        fail("STAFF_DATA_ACCESS_DENIED", 403);
      fail("STAFF_DATA_UNAVAILABLE");
    }
    let result;
    try {
      result = await bounded((abort) => response.json(), {
        signal,
        milliseconds,
        code: "STAFF_DATA_TIMEOUT",
      });
    } catch {
      fail("STAFF_DATA_RESPONSE_INVALID");
    }
    if (!result || result.ok !== true || result.practiceId !== practiceId)
      fail("STAFF_DATA_RESPONSE_INVALID");
    await principal.revalidateSession();
    return result;
  }
  return {
    kind: "supabase-relational-staff",
    async handles(principal, { token, signal } = {}) {
      return !!(await actorFor(principal, token, signal));
    },
    async readDocument(principal, value, { token, signal } = {}) {
      await principal.revalidateSession();
      const actor =
          actors.get(principal) || (await actorFor(principal, token, signal)),
        documentId = uuid(value) ? value : null;
      if (!actor) fail("STAFF_SCOPE_REQUIRED", 403);
      if (!documentId) fail("STAFF_DOCUMENT_NOT_FOUND", 404);
      if (!objects || typeof objects.read !== "function")
        fail("STAFF_DOCUMENT_UNAVAILABLE");
      const assignments =
        actor.role === "admin"
          ? await rows(
              "profiles",
              "id",
              { role: "eq.client" },
              { token, signal },
            )
          : await rows(
              "client_staff_assignments",
              "client_id,staff_id",
              { staff_id: `eq.${actor.id}` },
              { token, signal },
            );
      const ids = [
        ...new Set(
          assignments
            .filter((row) =>
              actor.role === "admin"
                ? uuid(row.id)
                : row.staff_id === actor.id && uuid(row.client_id),
            )
            .map((row) => (actor.role === "admin" ? row.id : row.client_id)),
        ),
      ];
      if (!ids.length) fail("STAFF_ASSIGNMENT_REQUIRED", 403);
      const found = await rows(
        "documents",
        "id,client_id,document_name,file_path",
        { id: `eq.${documentId}`, client_id: inFilter(ids) },
        { token, signal },
      );
      const row = found[0],
        expectedPath =
          row &&
          new RegExp(
            `^portal-v2-sandbox/[A-Za-z0-9_-]{1,100}/${row.client_id}/${documentId}$`,
          ).test(row.file_path ?? "");
      if (found.length !== 1 || !ids.includes(row.client_id) || !expectedPath)
        fail("STAFF_DOCUMENT_NOT_FOUND", 404);
      await principal.revalidateSession();
      let bytes;
      try {
        bytes = await objects.read({
          bucket: "portal-staging-private",
          objectKey: row.file_path,
          signal,
        });
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        fail("STAFF_DOCUMENT_UNAVAILABLE");
      }
      const content = Buffer.from(bytes).toString("utf8");
      if (
        !Buffer.from(content, "utf8").equals(Buffer.from(bytes)) ||
        !content.startsWith("SYNTHETIC") ||
        content !== content.trim() ||
        Buffer.byteLength(content, "utf8") > 20000
      )
        fail("STAFF_DOCUMENT_UNAVAILABLE");
      await principal.revalidateSession();
      return { name: row.document_name, content };
    },
    async requestDocument(principal, documentId, { practiceId } = {}, { token, signal } = {}) {
      if (!uuid(documentId) || !uuid(practiceId))
        fail("LOCAL_INPUT_INVALID", 400);
      await principal.revalidateSession();
      const result = await rpc("portal_staff_request_document", {
        p_document_id: documentId,
        p_practice_id: practiceId,
      }, { token, signal });
      if (result?.documentId !== documentId || result.practiceId !== practiceId || typeof result.replayed !== "boolean")
        fail("STAFF_DATA_RESPONSE_INVALID");
      await principal.revalidateSession();
      return result;
    },
    async reviewDocument(principal, value, input, { token, signal } = {}) {
      await principal.revalidateSession();
      const actor =
          actors.get(principal) || (await actorFor(principal, token, signal)),
        documentId = value,
        reviewId = input?.reviewId;
      if (
        !actor ||
        !uuid(documentId) ||
        !uuid(reviewId) ||
        input?.decision !== "approve"
      )
        fail("LOCAL_INPUT_INVALID", 400);
      const result = await rpc(
        "portal_staff_review_document",
        { p_document_id: documentId, p_review_id: reviewId },
        { token, signal },
      );
      if (!result || result.ok !== true || result.documentId !== documentId)
        fail("STAFF_DATA_RESPONSE_INVALID");
      await principal.revalidateSession();
      return result;
    },
    async appendSupportReply(
      principal,
      ticketValue,
      input,
      { token, signal } = {},
    ) {
      await principal.revalidateSession();
      const actor =
          actors.get(principal) || (await actorFor(principal, token, signal)),
        ticketId = ticketValue,
        messageId = input?.messageId,
        message =
          typeof input?.message === "string" ? input.message.trim() : "";
      if (
        !actor ||
        !uuid(ticketId) ||
        !uuid(messageId) ||
        !message ||
        message.length > 2000
      )
        fail("LOCAL_INPUT_INVALID", 400);
      const assignments =
        actor.role === "admin"
          ? await rows(
              "profiles",
              "id",
              { role: "eq.client" },
              { token, signal },
            )
          : await rows(
              "client_staff_assignments",
              "client_id,staff_id",
              { staff_id: `eq.${actor.id}` },
              { token, signal },
            );
      const targetIds = [
        ...new Set(
          assignments
            .filter((row) =>
              actor.role === "admin"
                ? uuid(row.id)
                : row.staff_id === actor.id && uuid(row.client_id),
            )
            .map((row) => (actor.role === "admin" ? row.id : row.client_id)),
        ),
      ];
      if (!targetIds.length) fail("STAFF_ASSIGNMENT_REQUIRED", 403);
      const found = await rows(
        "support_tickets",
        "id,client_id,assigned_staff_id,description,status",
        {
          id: `eq.${ticketId}`,
          ...(actor.role === "admin"
            ? {}
            : { assigned_staff_id: `eq.${actor.id}` }),
          client_id: inFilter(targetIds),
        },
        { token, signal },
      );
      if (
        found.length !== 1 ||
        (actor.role !== "admin" && found[0].assigned_staff_id !== actor.id) ||
        !targetIds.includes(found[0].client_id)
      )
        fail("STAFF_SUPPORT_TICKET_NOT_FOUND", 404);
      const marker = `[Staff reply id=${messageId} actor=${actor.id} at=`;
      if (String(found[0].description ?? "").includes(marker)) {
        await principal.revalidateSession();
        return { ticketId, messageId, replayed: true };
      }
      if (
        ["closed", "resolved"].includes(String(found[0].status).toLowerCase())
      )
        fail("SUPPORT_CONVERSATION_CLOSED", 409);
      const now = new Date().toISOString(),
        description = `${found[0].description ?? ""}\n\n${marker}${now}]\n${message}`;
      const saved = await rows(
        "support_tickets",
        "id",
        {
          id: `eq.${ticketId}`,
          client_id: `eq.${found[0].client_id}`,
          ...(actor.role === "admin"
            ? {}
            : { assigned_staff_id: `eq.${actor.id}` }),
          description: `eq.${found[0].description ?? ""}`,
          status: "not.in.(closed,resolved)",
        },
        {
          token,
          signal,
          method: "PATCH",
          body: {
            description,
            staff_response: message,
            last_response_at: now,
            updated_at: now,
            status: "open",
          },
          prefer: "return=representation",
        },
      );
      if (saved.length !== 1) fail("STAFF_DATA_WRITE_CONFLICT", 409);
      await principal.revalidateSession();
      return { ticketId, messageId, replayed: false };
    },
    async createPractice(principal, input = {}, { token, signal } = {}) {
      await principal.revalidateSession();
      const actor =
        actors.get(principal) || (await actorFor(principal, token, signal));
      if (!actor || actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
      // Hosted practice creation must provision the matching Supabase Auth user.
      fail("HOSTED_AUTH_PROVISIONING_REQUIRED", 409);
    },
    async updatePractice(principal, input = {}, { token, signal } = {}) {
      await principal.revalidateSession();
      const actor =
        actors.get(principal) || (await actorFor(principal, token, signal));
      if (!actor || actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
      const practiceId = input?.practiceId;
      if (!uuid(practiceId)) fail("PRACTICE_INPUT_INVALID", 400);
      const result = await rpc(
        "portal_admin_update_practice",
        { p_input: input },
        { token, signal },
      );
      if (!result || result.ok !== true || result.practiceId !== practiceId)
        fail("STAFF_DATA_RESPONSE_INVALID");
      await principal.revalidateSession();
      return result;
    },
    async deletePractice(principal, practiceId, { token, signal } = {}) {
      await principal.revalidateSession();
      const actor =
        actors.get(principal) || (await actorFor(principal, token, signal));
      if (!actor || actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
      if (!uuid(practiceId)) fail("PRACTICE_INPUT_INVALID", 400);
      // Supabase Auth owns the linked auth.users row; deleting only the profile
      // would leave a broken login, so this requires an Auth-admin workflow.
      fail("HOSTED_AUTH_USER_DELETE_REQUIRED", 409);
    },
    async updateProvider(principal, input = {}, { token, signal } = {}) {
      await principal.revalidateSession();
      const actor =
        actors.get(principal) || (await actorFor(principal, token, signal));
      if (!actor || actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
      const practiceId = input?.practiceId,
        providerId = input?.providerId,
        fullName =
          typeof input?.fullName === "string" ? input.fullName.trim() : "",
        npi = typeof input?.npi === "string" ? input.npi.trim() : "",
        email =
          typeof input?.email === "string"
            ? input.email.trim().toLowerCase()
            : "";
      if (
        !uuid(practiceId) ||
        !uuid(providerId) ||
        !fullName ||
        fullName.length > 160 ||
        !/^\d{10}$/.test(npi) ||
        (email &&
          (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
      )
        fail("PROVIDER_INPUT_INVALID", 400);
      const saved = await rows(
        "providers",
        "id,client_id",
        { id: `eq.${providerId}`, client_id: `eq.${practiceId}` },
        {
          token,
          signal,
          method: "PATCH",
          body: { full_name: fullName, npi, email: email || null },
          prefer: "return=representation",
        },
      );
      if (saved.length !== 1) fail("PROVIDER_NOT_FOUND", 404);
      await principal.revalidateSession();
      return { practiceId, providerId };
    },
    async deleteProvider(principal, providerId, practiceId, { token, signal } = {}) {
      await principal.revalidateSession();
      const actor =
        actors.get(principal) || (await actorFor(principal, token, signal));
      if (!actor || actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
      if (!uuid(providerId) || !uuid(practiceId)) fail("PROVIDER_INPUT_INVALID", 400);
      const files = await rows(
        "documents",
        "id,file_path",
        { client_id: `eq.${practiceId}`, provider_id: `eq.${providerId}` },
        { token, signal },
      );
      const result = await rpc(
        "portal_admin_delete_provider",
        { p_provider_id: providerId, p_practice_id: practiceId },
        { token, signal },
      );
      if (!result || result.ok !== true || result.providerId !== providerId)
        fail("PROVIDER_NOT_FOUND", 404);
      await principal.revalidateSession();
      let fileCleanupPending = false;
      for (const file of files) {
        if (!file.file_path) continue;
        if (
          !/^portal-v2-sandbox\/[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_-]{1,100}\/[0-9a-f-]{36}$/i.test(
            file.file_path,
          ) ||
          !objects ||
          typeof objects.remove !== "function"
        ) {
          fileCleanupPending = true;
          continue;
        }
        try {
          await objects.remove({
            bucket: "portal-staging-private",
            objectKey: file.file_path,
            signal,
          });
        } catch {
          fileCleanupPending = true;
        }
      }
      return { ...result, fileCleanupPending };
    },
    async read(
      principal,
      { practiceId, page = "dashboard", token, signal } = {},
    ) {
      await principal.revalidateSession();
      const actor =
        actors.get(principal) || (await actorFor(principal, token, signal));
      if (!actor) fail("STAFF_SCOPE_REQUIRED", 403);
      const assignments =
        actor.role === "admin"
          ? await rows(
              "profiles",
              "id",
              { role: "eq.client" },
              { token, signal },
            )
          : await rows(
              "client_staff_assignments",
              "client_id,staff_id",
              { staff_id: `eq.${actor.id}` },
              { token, signal },
            );
      const ids = [
        ...new Set(
          assignments
            .filter((row) =>
              actor.role === "admin"
                ? uuid(row.id)
                : row.staff_id === actor.id && uuid(row.client_id),
            )
            .map((row) => (actor.role === "admin" ? row.id : row.client_id)),
        ),
      ];
      if (!ids.length) fail("STAFF_ASSIGNMENT_REQUIRED", 403);
      const choicesRaw = await rows(
        "profiles",
        "id,company_name,full_name,role",
        { id: inFilter(ids), role: "eq.client" },
        { token, signal },
      );
      // Count providers only inside the practices assigned to this staff member.
      const [providerCounts, enrollmentRows] = await Promise.all([
        rows(
          "providers",
          "client_id",
          { client_id: inFilter(ids) },
          { token, signal },
        ),
        rows(
          "client_insurances",
          "client_id,insurance_id",
          { client_id: inFilter(ids) },
          { token, signal },
        ),
      ]);
      const counts = new Map();
      for (const row of providerCounts)
        if (ids.includes(row.client_id))
          counts.set(row.client_id, (counts.get(row.client_id) || 0) + 1);
      const payerCounts = new Map();
      for (const row of enrollmentRows)
        if (ids.includes(row.client_id) && uuid(row.insurance_id)) {
          const payers = payerCounts.get(row.client_id) || new Set();
          payers.add(row.insurance_id);
          payerCounts.set(row.client_id, payers);
        }
      const choices = choicesRaw.map((row) => ({
        id: row.id,
        name: row.company_name || row.full_name || "Practice",
        providerCount: counts.get(row.id) || 0,
        payerCount: payerCounts.get(row.id)?.size || 0,
      }));
      const target = practiceId || choices[0]?.id;
      if (!uuid(target) || !ids.includes(target))
        fail("TENANT_SCOPE_DENIED", 403);
      const practice = choices.find((row) => row.id === target);
      if (!practice) fail("TENANT_SCOPE_DENIED", 403);
      // Supervisors see the RLS-authorized team records for their assigned clinic;
      // ordinary staff remain restricted to their own assigned rows.
      const teamFilter = ["supervisor", "admin"].includes(actor.role)
        ? { client_id: `eq.${target}` }
        : { client_id: `eq.${target}`, assigned_staff_id: `eq.${actor.id}` };
      const activityFilter = ["supervisor", "admin"].includes(actor.role)
        ? { client_id: `eq.${target}` }
        : { client_id: `eq.${target}`, staff_id: `eq.${actor.id}` };
      const needProviders = ["practices", "documents"].includes(page),
        needWork = [
          "dashboard",
          "actions",
          "documents",
          "submissions",
          "followups",
          "application",
          "reporting",
        ].includes(page),
        needDocuments = [
          "dashboard",
          "actions",
          "documents",
          "reporting",
        ].includes(page),
        needActivity = page === "reporting",
        needTickets = page === "support";
      const [providers, documents, workRows, eventRows, ticketRows] =
        await Promise.all([
          needProviders
            ? rows(
                "providers",
                "id,full_name,specialty,email,phone",
                { client_id: `eq.${target}` },
                { token, signal },
              )
            : [],
          needDocuments
            ? rows(
                "documents",
                "id,document_name,status,is_required,file_path,provider_id,staff_note,updated_at",
                { client_id: `eq.${target}` },
                { token, signal },
              )
            : [],
          needWork
            ? rows(
                "work_items",
                "id,task_type,source_type,source_id,client_id,provider_id,client_insurance_id,assigned_staff_id,status,priority,generated_reason,completed_at,updated_at,hard_due_date",
                teamFilter,
                { token, signal },
              )
            : [],
          needActivity
            ? rows(
                "staff_activity_events",
                "id,staff_id,client_id,provider_id,insurance_id,activity_type,occurred_at,source_type,source_id,verified,metadata",
                activityFilter,
                { token, signal },
              )
            : [],
          needTickets
            ? rows(
                "support_tickets",
                "id,assigned_staff_id,subject,category,description,status,priority,staff_response,last_response_at,created_at,updated_at",
                teamFilter,
                { token, signal },
              )
            : [],
        ]);
      const enrollmentIds = [
          ...new Set(
            workRows.map((row) => row.client_insurance_id).filter(uuid),
          ),
        ],
        providerIds = [
          ...new Set(
            [
              ...workRows.map((row) => row.provider_id),
              ...eventRows.map((row) => row.provider_id),
            ].filter(uuid),
          ),
        ],
        documentIds = [
          ...new Set(
            workRows
              .filter((row) => row.source_type === "document")
              .map((row) => row.source_id)
              .filter(uuid),
          ),
        ];
      const [enrollments, providerLookups, documentLookups] = await Promise.all(
        [
          enrollmentIds.length
            ? rows(
                "client_insurances",
                "id,provider_id,insurance_id,plan_id,state_id,status",
                { id: inFilter(enrollmentIds), client_id: `eq.${target}` },
                { token, signal },
              )
            : [],
          providerIds.length
            ? rows(
                "providers",
                "id,full_name",
                { id: inFilter(providerIds), client_id: `eq.${target}` },
                { token, signal },
              )
            : [],
          documentIds.length
            ? rows(
                "documents",
                "id,document_name,status,file_path,is_required",
                { id: inFilter(documentIds), client_id: `eq.${target}` },
                { token, signal },
              )
            : [],
        ],
      );
      const payerIds = [
          ...new Set(
            [
              ...enrollments.map((row) => row.insurance_id),
              ...eventRows.map((row) => row.insurance_id),
            ].filter(uuid),
          ),
        ],
        stateIds = [
          ...new Set(enrollments.map((row) => row.state_id).filter(uuid)),
        ];
      const [payers, states] = await Promise.all([
        payerIds.length
          ? rows(
              "insurance_payers",
              "id,official_name",
              { id: inFilter(payerIds) },
              { token, signal },
            )
          : [],
        stateIds.length
          ? rows(
              "states",
              "id,name",
              { id: inFilter(stateIds) },
              { token, signal },
            )
          : [],
      ]);
      const byId = (items) => new Map(items.map((item) => [item.id, item])),
        enrollmentMap = byId(enrollments),
        providerMap = byId([
          ...new Map(
            [...providers, ...providerLookups].map((item) => [item.id, item]),
          ).values(),
        ]),
        documentMap = byId(documentLookups),
        payerMap = byId(payers),
        stateMap = byId(states);
      const workItems = workRows.map((row) => {
        const enrollment = enrollmentMap.get(row.client_insurance_id),
          document = documentMap.get(
            row.source_type === "document" ? row.source_id : null,
          );
        return {
          id: row.id,
          taskType: row.task_type,
          sourceType: row.source_type,
          sourceId: row.source_id,
          clientInsuranceId: row.client_insurance_id,
          providerId: row.provider_id,
          providerName: providerMap.get(row.provider_id)?.full_name,
          payerName: payerMap.get(enrollment?.insurance_id)?.official_name,
          stateName: stateMap.get(enrollment?.state_id)?.name,
          enrollmentStatus: enrollment?.status,
          status: row.status,
          statusLabel: row.status,
          generatedReason: row.generated_reason,
          hardDueDate: row.hard_due_date,
          completedAt: row.completed_at,
          updatedAt: row.updated_at,
          documentId: document?.id,
          documentName: document?.document_name,
          documentStatus: document?.status,
          documentHasFile: !!document?.file_path,
          documentRequired: document?.is_required === true,
          blocker:
            document?.status === "Action Required"
              ? "Required document is still missing"
              : undefined,
        };
      });
      const events = eventRows.map((row) => ({
        id: row.id,
        staffId: row.staff_id,
        activityType: row.activity_type,
        occurredAt: row.occurred_at,
        sourceId: row.source_id,
        providerName: providerMap.get(row.provider_id)?.full_name,
        payerName: payerMap.get(row.insurance_id)?.official_name,
        summary:
          row.metadata?.summary ||
          row.activity_type ||
          "Staff activity recorded",
        synthetic: row.metadata?.synthetic === true,
      }));
      const tickets = ticketRows.map((row) => ({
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
      const safeDocuments = documents.map(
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
      return buildStaffWorkspace({
        actor,
        practice,
        choices,
        workItems,
        events,
        tickets,
        providers,
        documents: safeDocuments,
        local: false,
      });
    },
    async readDirectory(principal, { practiceId, token, signal } = {}) {
      if (typeof principal?.revalidateSession !== "function")
        fail("SESSION_REQUIRED", 401);
      await principal.revalidateSession();
      const actor =
        actors.get(principal) || (await actorFor(principal, token, signal));
      if (!actor || actor.role !== "admin") fail("ADMIN_SCOPE_REQUIRED", 403);
      const practices = await rows(
        "profiles",
        "id",
        { role: "eq.client" },
        { token, signal },
      );
      if (!uuid(practiceId) || !practices.some((row) => row.id === practiceId))
        fail("TENANT_SCOPE_DENIED", 403);
      const staff = await rows(
        "profiles",
        "id,full_name",
        { role: "eq.employee" },
        { token, signal },
      );
      await principal.revalidateSession();
      return {
        staff: staff
          .filter((row) => uuid(row.id))
          .map((row) => ({ id: row.id, name: row.full_name || "Staff" })),
      };
    },
    async reassignPractice(principal, input, context = {}) {
      return reassignRpc(principal, input, context);
    },
  };
}
