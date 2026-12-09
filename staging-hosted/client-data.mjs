// Hosted client data adapter. Called by the shared API handler and queries
// Supabase REST with the signed-in user's JWT; it owns no browser routes/UI.
import { AdapterError } from "../staging/config.mjs";
import { bounded } from "../staging/bounded.mjs";
import { buildClientDataResponse } from "../staging/client-data-contract.mjs";
import { serviceOrigin } from "./http.mjs";
import { digest } from "../staging/config.mjs";

const fail = (code, status = 503) => {
  throw new AdapterError(code, status);
};
const tables = Object.freeze({
  profile:
    "id,company_name,full_name,email,npi,tax_id,notification_preferences,role",
  providers: "id,full_name,specialty,email,phone",
  enrollments:
    "id,provider_id,insurance_id,plan_id,state_id,status,network_participation,submitted_at,updated_at",
  payers: "id,official_name,type",
  plans: "id,payer_id,name,state_id",
  states: "id,name",
  documents:
    "id,document_name,status,is_required,staff_note,provider_id,file_path,updated_at",
  events:
    "id,client_insurance_id,provider_id,from_status,to_status,network_participation,source,note,created_at",
  notifications: "id,type,title,message,read,created_at",
  email: "id,subject,status,created_at",
  followups:
    "id,client_insurance_id,payer_id,representative_name,outcome,notes,payer_reference_id,created_at",
  support:
    "id,subject,category,description,status,staff_response,last_response_at,created_at,updated_at",
});

/** Reads the same public client tables through Supabase's user-scoped Data API.
 * The caller's signed-in JWT is forwarded so grants and RLS remain authoritative.
 */
export function createSupabaseClientData({
  publishableKey,
  fetchImpl = fetch,
  milliseconds = 2500,
}) {
  if (!/^sb_publishable_[A-Za-z0-9_-]{8,200}$/.test(publishableKey ?? ""))
    fail("PUBLISHABLE_DATA_KEY_REQUIRED");
  async function request(
    table,
    columns,
    filters,
    { token, signal, method = "GET", body: payload, prefer } = {},
  ) {
    const url = new URL(`/rest/v1/${table}`, serviceOrigin);
    url.searchParams.set("select", columns);
    url.searchParams.set("limit", "1000");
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
              ...(payload !== undefined
                ? { "Content-Type": "application/json" }
                : {}),
              ...(prefer ? { Prefer: prefer } : {}),
            },
            ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
            cache: "no-store",
            redirect: "error",
            signal: abort,
          }),
        { signal, milliseconds, code: "CLIENT_DATA_TIMEOUT" },
      );
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      fail("CLIENT_DATA_UNAVAILABLE");
    }
    if (!response.ok) {
      response.body?.cancel().catch(() => {});
      if (response.status === 401 || response.status === 403)
        fail("CLIENT_DATA_ACCESS_DENIED", 403);
      if (response.status === 409) fail("CLIENT_DATA_WRITE_CONFLICT", 409);
      if (response.status === 400) fail("LOCAL_INPUT_INVALID", 400);
      fail("CLIENT_DATA_UNAVAILABLE", 503);
    }
    let value;
    try {
      value = await bounded(
        async (abort) => {
          const reader = response.body?.getReader();
          if (!reader) return [];
          const chunks = [];
          let size = 0;
          try {
            while (true) {
              const part = await reader.read();
              if (part.done) break;
              size += part.value.byteLength;
              if (size > 2_000_000) {
                await reader.cancel();
                fail("CLIENT_DATA_RESPONSE_TOO_LARGE");
              }
              chunks.push(part.value);
            }
            return JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } finally {
            reader.releaseLock();
          }
        },
        { signal, milliseconds, code: "CLIENT_DATA_TIMEOUT" },
      );
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      fail("CLIENT_DATA_RESPONSE_INVALID");
    }
    if (!Array.isArray(value)) fail("CLIENT_DATA_RESPONSE_INVALID");
    return value;
  }
  // RPC keeps provider plus linked rows in one PostgreSQL transaction.
  async function rpc(name, payload, { token, signal } = {}) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_.-]{20,12000}$/.test(token))
      fail("VERIFIED_SESSION_REQUIRED", 401);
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
            body: JSON.stringify(payload),
            cache: "no-store",
            redirect: "error",
            signal: abort,
          }),
        { signal, milliseconds, code: "CLIENT_DATA_TIMEOUT" },
      );
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      fail("CLIENT_DATA_UNAVAILABLE");
    }
    if (!response.ok) {
      response.body?.cancel().catch(() => {});
      fail(
        response.status === 401 || response.status === 403
          ? "CLIENT_DATA_ACCESS_DENIED"
          : response.status === 409
            ? "CLIENT_DATA_WRITE_CONFLICT"
            : response.status === 400
              ? "LOCAL_INPUT_INVALID"
              : "CLIENT_DATA_UNAVAILABLE",
        response.status === 401 || response.status === 403
          ? 403
          : response.status === 409
            ? 409
            : response.status === 400
              ? 400
              : 503,
      );
    }
    let result;
    try {
      result = await bounded((abort) => response.json(), {
        signal,
        milliseconds,
        code: "CLIENT_DATA_TIMEOUT",
      });
    } catch {
      fail("CLIENT_DATA_RESPONSE_INVALID");
    }
    if (!result || typeof result !== "object")
      fail("CLIENT_DATA_RESPONSE_INVALID");
    return result;
  }
  // Use the signed-in user's JWT for private Storage access so bucket policies
  // remain active on hosted runs too.
  async function storage(
    method,
    objectKey,
    { token, signal, body: payload } = {},
  ) {
    if (method === "DELETE") objectKey = "";
    else if (
      typeof objectKey !== "string" ||
      !/^portal-v2-sandbox\/[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_-]{1,100}\/[0-9a-f-]{36}$/i.test(
        objectKey,
      )
    )
      fail("CLIENT_DOCUMENT_PATH_INVALID", 400);
    const encoded =
      method === "DELETE"
        ? ""
        : objectKey.split("/").map(encodeURIComponent).join("/");
    const url = new URL(
      `/storage/v1/object/${method === "GET" ? "authenticated/" : ""}portal-staging-private${encoded ? `/${encoded}` : ""}`,
      serviceOrigin,
    );
    let response;
    try {
      response = await bounded(
        (abort) =>
          fetchImpl(url.href, {
            method,
            headers: {
              apikey: publishableKey,
              Authorization: `Bearer ${token}`,
              ...(payload instanceof Uint8Array
                ? { "Content-Type": "text/plain" }
                : payload !== undefined
                  ? { "Content-Type": "application/json" }
                  : {}),
              ...(method === "POST" ? { "x-upsert": "false" } : {}),
            },
            ...(payload !== undefined
              ? {
                  body:
                    payload instanceof Uint8Array
                      ? payload
                      : JSON.stringify(payload),
                }
              : {}),
            cache: "no-store",
            redirect: "error",
            signal: abort,
          }),
        { signal, milliseconds, code: "CLIENT_STORAGE_TIMEOUT" },
      );
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      fail("CLIENT_STORAGE_UNAVAILABLE");
    }
    if (!response.ok) {
      response.body?.cancel().catch(() => {});
      fail(
        response.status === 401 || response.status === 403
          ? "CLIENT_STORAGE_ACCESS_DENIED"
          : response.status === 409
            ? "CLIENT_STORAGE_CONFLICT"
            : "CLIENT_STORAGE_UNAVAILABLE",
        response.status === 401 || response.status === 403
          ? 403
          : response.status === 409
            ? 409
            : 503,
      );
    }
    if (method === "GET")
      return bounded(
        async (abort) => {
          const reader = response.body?.getReader();
          if (!reader) fail("CLIENT_STORAGE_RESPONSE_INVALID");
          if (
            response.headers.get("content-type")?.split(";")[0] !== "text/plain"
          )
            fail("CLIENT_STORAGE_RESPONSE_INVALID");
          const chunks = [];
          let size = 0;
          try {
            while (true) {
              const part = await reader.read();
              if (part.done) break;
              size += part.value.byteLength;
              if (size > 20000) {
                await reader.cancel();
                fail("CLIENT_STORAGE_RESPONSE_TOO_LARGE");
              }
              chunks.push(part.value);
            }
            const bytes = Buffer.concat(chunks),
              content = bytes.toString("utf8");
            if (
              !Buffer.from(content).equals(bytes) ||
              content !== content.trim() ||
              !content.startsWith("SYNTHETIC")
            )
              fail("CLIENT_STORAGE_RESPONSE_INVALID");
            return new Uint8Array(bytes);
          } finally {
            reader.releaseLock();
          }
        },
        { signal, milliseconds, code: "CLIENT_STORAGE_TIMEOUT" },
      );
    response.body?.cancel().catch(() => {});
    return { stored: true };
  }
  async function storeFile(objectKey, bytes, token, signal) {
    try {
      return await storage("POST", objectKey, { token, signal, body: bytes });
    } catch (error) {
      if (error.code !== "CLIENT_STORAGE_CONFLICT") throw error;
      const prior = await storage("GET", objectKey, { token, signal });
      if (digest(prior) !== digest(bytes)) fail("CLIENT_STORAGE_CONFLICT", 409);
      return { stored: true, replayed: true };
    }
  }
  const rows = (table, columns, filters, ctx) =>
    request(table, columns, filters, ctx);
  async function clientFor(principal, token, signal) {
    if (
      typeof principal?.revalidateSession !== "function" ||
      typeof token !== "string" ||
      !/^[A-Za-z0-9_.-]{20,12000}$/.test(token)
    )
      fail("VERIFIED_SESSION_REQUIRED", 401);
    await principal.revalidateSession();
    const profileRows = await rows(
      "profiles",
      tables.profile,
      { id: `eq.${principal.subject}`, role: "eq.client" },
      { token, signal },
    );
    if (profileRows.length !== 1 || profileRows[0].id !== principal.subject)
      fail("CLIENT_PROFILE_UNAVAILABLE", 403);
    return profileRows[0];
  }
  return {
    kind: "supabase-rls",
    async probe() {
      return { ready: true, code: "CLIENT_DATA_PROVIDER_READY" };
    },
    async read(
      principal,
      { section = "overview", recordId, token, signal } = {},
    ) {
      const allowed = new Set([
        "overview",
        "providers",
        "provider",
        "applications",
        "application",
        "documents",
        "activity",
        "support",
      ]);
      if (!allowed.has(section)) fail("CLIENT_DATA_SECTION_INVALID", 400);
      if (["provider", "application"].includes(section))
        recordId = asUuid(recordId, "id");
      const profile = await clientFor(principal, token, signal),
        clientId = profile.id,
        ctx = { token, signal };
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
        portalCredentials: [],
        codeRequests: [],
      };
      const clientFilter = { client_id: `eq.${clientId}` };
      if (["overview", "providers", "activity"].includes(section)) {
        [
          data.providers,
          data.enrollments,
          data.documents,
          data.statusEvents,
          data.payerFollowups,
        ] = await Promise.all([
          rows("providers", tables.providers, clientFilter, ctx),
          rows("client_insurances", tables.enrollments, clientFilter, ctx),
          rows("documents", tables.documents, clientFilter, ctx),
          rows("insurance_status_events", tables.events, clientFilter, ctx),
          rows("payer_followups", tables.followups, clientFilter, ctx),
        ]);
        if (section === "overview" || section === "activity")
          [data.notifications, data.emailLogs] = await Promise.all([
            rows(
              "notifications",
              "id,type,title,message,read,created_at",
              { user_id: `eq.${clientId}` },
              ctx,
            ),
            rows(
              "email_log",
              tables.email,
              { target_user_id: `eq.${clientId}`, status: "eq.demo_only" },
              ctx,
            ),
          ]);
      } else if (section === "provider") {
        [data.providers, data.enrollments, data.documents] = await Promise.all([
          rows(
            "providers",
            tables.providers,
            { ...clientFilter, id: `eq.${recordId}` },
            ctx,
          ),
          rows(
            "client_insurances",
            tables.enrollments,
            { ...clientFilter, provider_id: `eq.${recordId}` },
            ctx,
          ),
          rows(
            "documents",
            tables.documents,
            { ...clientFilter, provider_id: `eq.${recordId}` },
            ctx,
          ),
        ]);
        const enrollmentIds = data.enrollments.map((row) => row.id);
        if (enrollmentIds.length)
          [data.statusEvents, data.payerFollowups] = await Promise.all([
            rows(
              "insurance_status_events",
              tables.events,
              { ...clientFilter, provider_id: `eq.${recordId}` },
              ctx,
            ),
            rows(
              "payer_followups",
              tables.followups,
              {
                ...clientFilter,
                client_insurance_id: `in.(${enrollmentIds.join(",")})`,
              },
              ctx,
            ),
          ]);
      } else if (section === "applications" || section === "application") {
        data.enrollments = await rows(
          "client_insurances",
          tables.enrollments,
          {
            ...clientFilter,
            ...(section === "application" ? { id: `eq.${recordId}` } : {}),
          },
          ctx,
        );
        const selectedPayerId =
          section === "application" && data.enrollments[0]?.insurance_id;
        if (selectedPayerId) {
          data.directoryEnrollments = await rows(
            "client_insurances",
            tables.enrollments,
            { ...clientFilter, insurance_id: `eq.${selectedPayerId}` },
            ctx,
          );
          const linkedIds = [
            ...new Set(
              data.directoryEnrollments
                .map((row) => row.provider_id)
                .filter(Boolean),
            ),
          ];
          data.directoryProviders = linkedIds.length
            ? await rows(
                "providers",
                "id,full_name",
                {
                  ...clientFilter,
                  id: `in.(${linkedIds.join(",")})`,
                  order: "full_name,id",
                },
                ctx,
              )
            : [];
        }
        const providerIds = [
            ...new Set(
              data.enrollments.map((row) => row.provider_id).filter(Boolean),
            ),
          ],
          enrollmentIds = data.enrollments.map((row) => row.id);
        if (providerIds.length)
          [data.providers, data.documents] = await Promise.all([
            rows(
              "providers",
              tables.providers,
              { ...clientFilter, id: `in.(${providerIds.join(",")})` },
              ctx,
            ),
            rows(
              "documents",
              tables.documents,
              { ...clientFilter, provider_id: `in.(${providerIds.join(",")})` },
              ctx,
            ),
          ]);
        if (enrollmentIds.length)
          [data.statusEvents, data.payerFollowups] = await Promise.all([
            rows(
              "insurance_status_events",
              tables.events,
              {
                ...clientFilter,
                client_insurance_id: `in.(${enrollmentIds.join(",")})`,
              },
              ctx,
            ),
            rows(
              "payer_followups",
              tables.followups,
              {
                ...clientFilter,
                client_insurance_id: `in.(${enrollmentIds.join(",")})`,
              },
              ctx,
            ),
          ]);
      } else if (section === "documents") {
        [data.providers, data.enrollments, data.documents] = await Promise.all([
          rows("providers", tables.providers, clientFilter, ctx),
          rows("client_insurances", tables.enrollments, clientFilter, ctx),
          rows("documents", tables.documents, clientFilter, ctx),
        ]);
      }
      if (["overview", "support"].includes(section))
        data.supportTickets = await rows(
          "support_tickets",
          tables.support,
          clientFilter,
          ctx,
        );
      if (["overview", "providers", "provider"].includes(section)) {
        const requestFilter = {
          ...clientFilter,
          ...(section === "provider" ? { provider_id: `eq.${recordId}` } : {}),
        };
        [data.portalCredentials, data.codeRequests] = await Promise.all([
          rows(
            "information_requests",
            "id,provider_id,field_name,field_type,status,created_at",
            requestFilter,
            ctx,
          ),
          rows(
            "code_requests",
            "id,provider_id,portal_id,requested_by,status,note,created_at,updated_at,resolved_at",
            requestFilter,
            ctx,
          ),
        ]);
        const portalIds = [
            ...new Set(data.codeRequests.map((row) => row.portal_id)),
          ],
          codeRequestIds = data.codeRequests.map((row) => row.id);
        const [portals, attempts] = await Promise.all([
          portalIds.length
            ? rows(
                "portals",
                "id,name,code_length",
                { id: `in.(${portalIds.join(",")})` },
                ctx,
              )
            : [],
          codeRequestIds.length
            ? rows(
                "code_attempts",
                "id,request_id,submitted_at,expires_at,attempt_number,created_at",
                { request_id: `in.(${codeRequestIds.join(",")})` },
                ctx,
              )
            : [],
        ]);
        const portalById = new Map(
            portals.map((portal) => [portal.id, portal]),
          ),
          providerById = new Map(
            data.providers.map((provider) => [provider.id, provider]),
          );
        data.portalCredentials = data.portalCredentials.map((request) => ({
          ...request,
          has_response: ["provided", "received", "approved"].includes(
            String(request.status ?? "").toLowerCase(),
          ),
          provider_name:
            providerById.get(request.provider_id)?.full_name ?? null,
        }));
        data.codeRequests = data.codeRequests.map((request) => {
          const attemptsForRequest = attempts
              .filter((attempt) => attempt.request_id === request.id)
              .sort(
                (left, right) =>
                  new Date(right.created_at) - new Date(left.created_at),
              ),
            latest = attemptsForRequest[0],
            portal = portalById.get(request.portal_id);
          return {
            ...request,
            portal_name: portal?.name ?? "Credentialing portal",
            code_length: portal?.code_length ?? 6,
            provider_name:
              providerById.get(request.provider_id)?.full_name ?? null,
            code_submitted_at: latest?.submitted_at ?? null,
            code_expires_at: latest?.expires_at ?? null,
          };
        });
      }
      const catalogEnrollments = [
        ...data.enrollments,
        ...(data.directoryEnrollments ?? []),
      ];
      const payerIds = [
          ...new Set(
            catalogEnrollments.map((row) => row.insurance_id).filter(Boolean),
          ),
        ],
        planIds = [
          ...new Set(
            catalogEnrollments.map((row) => row.plan_id).filter(Boolean),
          ),
        ],
        stateIds = [
          ...new Set(
            catalogEnrollments.map((row) => row.state_id).filter(Boolean),
          ),
        ];
      [data.payers, data.plans, data.states] = await Promise.all([
        payerIds.length
          ? rows(
              "insurance_payers",
              tables.payers,
              { id: `in.(${payerIds.join(",")})` },
              ctx,
            )
          : [],
        planIds.length
          ? rows(
              "insurance_plans",
              tables.plans,
              { id: `in.(${planIds.join(",")})` },
              ctx,
            )
          : [],
        stateIds.length
          ? rows(
              "states",
              tables.states,
              { id: `in.(${stateIds.join(",")})` },
              ctx,
            )
          : [],
      ]);
      await principal.revalidateSession();
      try {
        return buildClientDataResponse({ profile, ...data });
      } catch (error) {
        if (error?.code === "CLIENT_DATA_RELATION_INVALID") fail(error.code);
        throw error;
      }
    },
    async updateProfile(principal, input, { token, signal } = {}) {
      const profile = await clientFor(principal, token, signal);
      const fullName = asText(input?.fullName, "fullName", 120),
        companyName = asText(input?.companyName, "companyName", 160),
        npi = asText(input?.npi, "npi", 10, { optional: true }),
        taxId = asText(input?.taxId, "taxId", 32, { optional: true }),
        preferences = input?.notificationPreferences;
      if (npi && !/^\d{10}$/.test(npi)) fail("LOCAL_INPUT_INVALID", 400);
      const allowed = new Set([
        "weeklyProgressDigest",
        "marketingUpdates",
        "surveysFeedback",
      ]);
      if (
        preferences !== undefined &&
        (!preferences ||
          typeof preferences !== "object" ||
          Array.isArray(preferences) ||
          Object.entries(preferences).some(
            ([key, value]) => !allowed.has(key) || typeof value !== "boolean",
          ))
      )
        fail("LOCAL_INPUT_INVALID", 400);
      // Keep unrelated preference keys, matching the local JSONB merge.
      const notificationPreferences = {
        ...(profile.notification_preferences ?? {}),
        ...(preferences ?? {}),
      };
      const saved = await request(
        "profiles",
        tables.profile,
        { id: `eq.${profile.id}`, role: "eq.client" },
        {
          token,
          signal,
          method: "PATCH",
          body: {
            full_name: fullName,
            company_name: companyName,
            npi,
            tax_id: taxId,
            notification_preferences: notificationPreferences,
          },
          prefer: "return=representation",
        },
      );
      if (saved.length !== 1) fail("CLIENT_PROFILE_UNAVAILABLE", 403);
      await principal.revalidateSession();
      return {
        ok: true,
        practice: {
          id: saved[0].id,
          name: saved[0].company_name,
          clientName: saved[0].full_name,
          email: saved[0].email,
          npi: saved[0].npi,
          taxId: saved[0].tax_id,
          notificationPreferences: saved[0].notification_preferences ?? {},
        },
      };
    },
    async createProvider(principal, input, { token, signal } = {}) {
      const profile = await clientFor(principal, token, signal),
        providerId = asUuid(input?.providerId, "providerId"),
        fullName = asText(input?.fullName, "fullName", 160),
        specialty = asText(input?.specialty, "specialty", 120),
        npi = asText(input?.npi, "npi", 10, { optional: true }),
        taxId = asText(input?.taxId, "taxId", 32, { optional: true }),
        email = asText(input?.email, "email", 254, { optional: true }),
        phone = asText(input?.phone, "phone", 40, { optional: true }),
        dateOfBirth = asText(input?.dateOfBirth, "dateOfBirth", 10, {
          optional: true,
        }),
        licenseNumber = asText(input?.licenseNumber, "licenseNumber", 80, {
          optional: true,
        });
      if (npi && !/^\d{10}$/.test(npi)) fail("LOCAL_INPUT_INVALID", 400);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        fail("LOCAL_INPUT_INVALID", 400);
      if (dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth))
        fail("LOCAL_INPUT_INVALID", 400);
      if (
        !Array.isArray(input?.licenses) ||
        input.licenses.length < 1 ||
        input.licenses.length > 20 ||
        !Array.isArray(input?.enrollments) ||
        input.enrollments.length > 50
      )
        fail("LOCAL_INPUT_INVALID", 400);
      const result = await rpc(
        "portal_create_client_provider",
        {
          p_input: {
            providerId,
            fullName,
            npi,
            taxId,
            specialty,
            email,
            phone,
            dateOfBirth,
            licenseNumber,
            licenses: input.licenses,
            enrollments: input.enrollments,
          },
        },
        { token, signal },
      );
      if (result.providerId !== providerId)
        fail("CLIENT_DATA_RESPONSE_INVALID");
      await principal.revalidateSession();
      return result;
    },
    async createSupportTicket(principal, input, { token, signal } = {}) {
      const profile = await clientFor(principal, token, signal),
        ticketId = asUuid(input?.ticketId, "ticketId"),
        subject = asText(input?.subject, "subject", 160),
        category = asText(input?.category, "category", 40),
        description = asText(input?.description, "description", 4000);
      if (
        !new Set(["general", "documents", "enrollment", "practice"]).has(
          category,
        )
      )
        fail("LOCAL_INPUT_INVALID", 400);
      const prior = await rows(
        "support_tickets",
        "id,subject,category,description",
        { id: `eq.${ticketId}`, client_id: `eq.${profile.id}` },
        { token, signal },
      );
      if (prior.length) {
        const row = prior[0];
        if (
          row.subject !== subject ||
          row.category !== category ||
          row.description !== description
        )
          fail("CLIENT_DATA_WRITE_CONFLICT", 409);
        await principal.revalidateSession();
        return { ticketId, replayed: true };
      }
      const saved = await request(
        "support_tickets",
        "id",
        {},
        {
          token,
          signal,
          method: "POST",
          body: {
            id: ticketId,
            client_id: profile.id,
            subject,
            category,
            description,
            status: "open",
            priority: "normal",
          },
          prefer: "return=representation",
        },
      );
      if (saved.length !== 1) fail("CLIENT_DATA_WRITE_CONFLICT", 409);
      await principal.revalidateSession();
      return { ticketId, replayed: false };
    },
    async markNotificationRead(principal, value, { token, signal } = {}) {
      const profile = await clientFor(principal, token, signal),
        id = asUuid(value, "notificationId");
      const saved = await request(
        "notifications",
        "id,read",
        { id: `eq.${id}`, user_id: `eq.${profile.id}` },
        {
          token,
          signal,
          method: "PATCH",
          body: { read: true },
          prefer: "return=representation",
        },
      );
      if (saved.length !== 1) fail("LOCAL_RECORD_NOT_FOUND", 404);
      await principal.revalidateSession();
      return { notificationId: id };
    },
    async markAllNotificationsRead(principal, { token, signal } = {}) {
      const profile = await clientFor(principal, token, signal),
        saved = await request(
          "notifications",
          "id",
          { user_id: `eq.${profile.id}`, read: "eq.false" },
          {
            token,
            signal,
            method: "PATCH",
            body: { read: true },
            prefer: "return=representation",
          },
        );
      await principal.revalidateSession();
      return { updated: saved.length };
    },
    async appendSupportComment(
      principal,
      ticketValue,
      input,
      { token, signal } = {},
    ) {
      const profile = await clientFor(principal, token, signal),
        clientId = profile.id,
        ticketId = asUuid(ticketValue, "ticketId"),
        messageId = asUuid(input?.messageId, "messageId"),
        comment = asText(input?.comment, "comment", 2000);
      const marker = `[Client comment id=${messageId} at=`;
      for (let attempt = 0; attempt < 2; attempt++) {
        const found = await rows(
          "support_tickets",
          "id,description,status",
          { id: `eq.${ticketId}`, client_id: `eq.${clientId}` },
          { token, signal },
        );
        if (found.length !== 1) fail("LOCAL_SUPPORT_TICKET_NOT_FOUND", 404);
        const old = found[0].description ?? "";
        if (old.includes(marker)) {
          await principal.revalidateSession();
          return { ticketId, messageId, replayed: true };
        }
        if (
          ["closed", "resolved"].includes(String(found[0].status).toLowerCase())
        )
          fail("SUPPORT_CONVERSATION_CLOSED", 409);
        const description = `${old}\n\n${marker}${new Date().toISOString()}]\n${comment}`;
        const updated = await request(
          "support_tickets",
          "id,description,updated_at",
          {
            id: `eq.${ticketId}`,
            client_id: `eq.${clientId}`,
            description: `eq.${old}`,
          },
          {
            token,
            signal,
            method: "PATCH",
            body: {
              description,
              status: "open",
              updated_at: new Date().toISOString(),
            },
            prefer: "return=representation",
          },
        );
        if (updated.length === 1) {
          await principal.revalidateSession();
          return { ticketId, messageId, replayed: false };
        }
      }
      fail("CLIENT_DATA_WRITE_CONFLICT", 409);
    },
    async uploadDocument(principal, input, { token, signal } = {}) {
      const profile = await clientFor(principal, token, signal),
        clientId = profile.id,
        recordId = asUuid(input?.recordId, "recordId"),
        providerId = asUuid(input?.providerId, "providerId"),
        requirementId = input?.requirementId
          ? asUuid(input.requirementId, "requirementId")
          : null,
        name = asText(input?.name, "name", 160),
        comment = asText(input?.comment, "comment", 1000, { optional: true }),
        content = input?.content;
      if (requirementId && requirementId !== recordId)
        fail("LOCAL_INPUT_INVALID", 400);
      if (
        !/^synthetic-[a-zA-Z0-9_.-]+\.txt$/.test(name) ||
        typeof content !== "string" ||
        !content.startsWith("SYNTHETIC") ||
        content !== content.trim() ||
        Buffer.byteLength(content, "utf8") < 1 ||
        Buffer.byteLength(content, "utf8") > 20000
      )
        fail("LOCAL_DOCUMENT_INVALID", 400);
      const bytes = new TextEncoder().encode(content),
        objectKey = `portal-v2-sandbox/${principal.subject}/${clientId}/${recordId}`,
        filePath = objectKey,
        staffNote = comment
          ? `Client upload note: ${comment}`
          : "Synthetic local upload; no external delivery occurred.";
      const providers = await rows(
        "providers",
        "id",
        { id: `eq.${providerId}`, client_id: `eq.${clientId}` },
        { token, signal },
      );
      if (providers.length !== 1) fail("LOCAL_RELATION_INVALID", 400);
      if (!requirementId) {
        const existing = await rows(
          "documents",
          "id,provider_id,document_name,file_path,status,staff_note",
          { id: `eq.${recordId}`, client_id: `eq.${clientId}` },
          { token, signal },
        );
        if (existing.length) {
          const row = existing[0],
            expected = `portal-v2-sandbox/${principal.subject}/${clientId}/${recordId}`;
          if (
            row.provider_id !== providerId ||
            row.document_name !== name ||
            row.file_path !== expected ||
            row.status !== "Verification Pending" ||
            row.staff_note !== staffNote
          )
            fail("LOCAL_IDEMPOTENCY_CONFLICT", 409);
          const old = await storage("GET", expected, { token, signal });
          if (digest(old) !== digest(new TextEncoder().encode(content)))
            fail("LOCAL_IDEMPOTENCY_CONFLICT", 409);
          await principal.revalidateSession();
          return {
            id: recordId,
            name,
            status: row.status,
            hasFile: true,
            replayed: true,
          };
        }
      }
      let prior = null;
      if (requirementId) {
        const required = await rows(
          "documents",
          "id,provider_id,file_path,status,is_required,staff_note,document_name",
          { id: `eq.${requirementId}`, client_id: `eq.${clientId}` },
          { token, signal },
        );
        if (
          required.length !== 1 ||
          required[0].provider_id !== providerId ||
          required[0].is_required !== true
        )
          fail("LOCAL_RELATION_INVALID", 400);
        prior = required[0];
        if (
          prior.file_path === objectKey &&
          prior.status === "Verification Pending" &&
          prior.staff_note === staffNote
        ) {
          const old = await storage("GET", objectKey, { token, signal });
          if (digest(old) !== digest(new TextEncoder().encode(content)))
            fail("LOCAL_IDEMPOTENCY_CONFLICT", 409);
          await principal.revalidateSession();
          return {
            id: recordId,
            name: prior.document_name,
            status: prior.status,
            hasFile: true,
            replayed: true,
          };
        }
        if (prior.file_path !== null || prior.status !== "Action Required")
          fail("LOCAL_DOCUMENT_NOT_REQUESTED", 409);
      }
      const uploaded = await storeFile(objectKey, bytes, token, signal);
      let created = uploaded.replayed !== true;
      try {
        await principal.revalidateSession();
        let saved;
        if (requirementId)
          saved = await request(
            "documents",
            "id,document_name,status,updated_at",
            {
              id: `eq.${requirementId}`,
              client_id: `eq.${clientId}`,
              provider_id: `eq.${providerId}`,
              status: "eq.Action Required",
              file_path: "is.null",
            },
            {
              token,
              signal,
              method: "PATCH",
              body: {
                file_path: filePath,
                status: "Verification Pending",
                staff_note: staffNote,
                updated_at: new Date().toISOString(),
              },
              prefer: "return=representation",
            },
          );
        else
          saved = await request(
            "documents",
            "id,document_name,status,updated_at",
            {},
            {
              token,
              signal,
              method: "POST",
              body: {
                id: recordId,
                client_id: clientId,
                provider_id: providerId,
                document_name: name,
                file_path: filePath,
                status: "Verification Pending",
                staff_note: staffNote,
                is_required: false,
              },
              prefer: "return=representation",
            },
          );
        if (saved.length !== 1) fail("LOCAL_DOCUMENT_NOT_REQUESTED", 409);
        await principal.revalidateSession();
        return {
          id: saved[0].id,
          name: saved[0].document_name,
          status: saved[0].status,
          hasFile: true,
          replayed: false,
        };
      } catch (error) {
        if (created)
          try {
            await storage("DELETE", "", {
              token,
              signal,
              body: { prefixes: [objectKey] },
            });
          } catch {
            fail("PRIVATE_UPLOAD_CLEANUP_UNCONFIRMED");
          }
        throw error;
      }
    },
    async readDocument(principal, id, { token, signal } = {}) {
      const profile = await clientFor(principal, token, signal),
        documentId = asUuid(id, "id"),
        items = await rows(
          "documents",
          "document_name,file_path",
          { id: `eq.${documentId}`, client_id: `eq.${profile.id}` },
          { token, signal },
        );
      if (
        items.length !== 1 ||
        items[0].file_path !==
          `portal-v2-sandbox/${principal.subject}/${profile.id}/${documentId}`
      )
        fail("LOCAL_RECORD_NOT_FOUND", 404);
      await principal.revalidateSession();
      const bytes = await storage("GET", items[0].file_path, { token, signal });
      await principal.revalidateSession();
      return {
        name: items[0].document_name,
        content: Buffer.from(bytes).toString("utf8"),
      };
    },
  };
}

const asUuid = (v, label) => {
  if (typeof v !== "string" || !/^\w{8}-\w{4}-\w{4}-\w{4}-\w{12}$/i.test(v))
    fail("LOCAL_INPUT_INVALID", 400);
  return v;
};
const asText = (v, label, max, { optional = false } = {}) => {
  if (optional && (v === undefined || v === null || v === "")) return null;
  if (typeof v !== "string" || !v.trim() || v.trim().length > max)
    fail("LOCAL_INPUT_INVALID", 400);
  return v.trim();
};
