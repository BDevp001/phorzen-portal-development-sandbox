// Single API route dispatcher shared by hosted Vercel and the synthetic local
// preview. Keep route names/validation here; provider-specific data access lives
// behind the clientData/staffData adapters supplied at composition time.
import { AdapterError } from "./config.mjs";
import { unconfiguredHealth } from "./health.mjs";
import { accessToken } from "./sessions.mjs";

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};
const json = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, ...extra },
  });
function documentResponse(file, { inlineImages = false } = {}) {
  const mime = file.contentType ?? "text/plain";
  const extension = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/jpeg": "jpg",
    "text/plain": "txt",
  }[mime];
  if (!extension) throw new AdapterError("PRIVATE_OBJECT_TYPE_MISMATCH");
  const filename = file.name.replace(/[^a-zA-Z0-9 ._-]/g, "_");
  const name =
    mime === "text/plain" ||
    filename.toLowerCase().endsWith("." + extension) ||
    (extension === "jpg" && filename.toLowerCase().endsWith(".jpeg"))
      ? filename
      : filename + "." + extension;
  return new Response(file.content, {
    headers: {
      ...headers,
      "Content-Type":
        mime === "text/plain" ? "text/plain; charset=utf-8" : mime,
      "Content-Disposition":
        (inlineImages || mime === "text/plain" || mime === "application/pdf"
          ? "inline"
          : "attachment") +
        '; filename="' +
        name +
        '"',
    },
  });
}
async function body(request, limit = 40000) {
  if (request.headers.get("content-type") !== "application/json")
    throw new AdapterError("JSON_REQUIRED", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new AdapterError("INVALID_JSON", 400);
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const r = await reader.read();
      if (r.done) break;
      bytes += r.value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new AdapterError("COMMAND_TOO_LARGE", 413);
      }
      chunks.push(r.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AdapterError("INVALID_JSON", 400);
  }
}
export const unavailable = () =>
  json(503, { ...unconfiguredHealth(), confirmed: false });

/** Fetch-compatible Vercel Node handler. No listener, timers, synthetic auth,
 * schema creation or external delivery is installed at import/startup.
 */
export function createHandler({
  config,
  identity,
  store,
  storage,
  sessions,
  health,
  uploadBroker,
  clientData,
  staffData,
}) {
  return async (request) => {
    try {
      const url = new URL(request.url);
      if (url.origin !== config.origin)
        throw new AdapterError("ORIGIN_MISMATCH", 403);
      if (
        ["POST", "PUT", "PATCH", "DELETE"].includes(request.method) &&
        request.headers.get("origin") !== config.origin
      )
        throw new AdapterError("ORIGIN_MISMATCH", 403);
      if (request.method === "GET" && url.pathname === "/api/health") {
        const h = health ? await health() : unconfiguredHealth();
        return json(h.ready ? 200 : 503, h);
      }
      if (request.method === "POST" && url.pathname === "/api/auth/sign-in") {
        if (!sessions) throw new AdapterError("AUTH_SIGN_IN_UNCONFIGURED");
        const result = await sessions.signIn(request, await body(request));
        return json(200, result.body, { "Set-Cookie": result.cookie });
      }
      if (request.method === "POST" && url.pathname === "/api/auth/sign-out") {
        if (!sessions) throw new AdapterError("AUTH_SIGN_OUT_UNCONFIGURED");
        const result = await sessions.signOut(request);
        return json(result.status ?? 200, result.body, {
          "Set-Cookie": result.cookie,
        });
      }
      const principal = await identity(request);
      // Actor identity is derived from the verified session, never from caller input.
      if (url.searchParams.has("actorId"))
        throw new AdapterError("CALLER_IDENTITY_DISABLED", 403);
      const clientDocument = url.pathname.match(
        /^\/api\/client-data\/documents\/([0-9a-f-]{36})$/i,
      );
      if (request.method === "GET" && clientDocument) {
        if (!clientData || typeof clientData.readDocument !== "function")
          throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        const file = await clientData.readDocument(
          principal,
          clientDocument[1],
          { token: accessToken(request), signal: request.signal },
        );
        return documentResponse(file, { inlineImages: true });
      }
      const clientSupport = url.pathname.match(
        /^\/api\/client-data\/support\/([0-9a-f-]{36})$/i,
      );
      const clientPortalCredential = url.pathname.match(
        /^\/api\/client-data\/information-requests\/([0-9a-f-]{36})$/i,
      );
      const clientCodeAttempt = url.pathname.match(
        /^\/api\/client-data\/code-requests\/([0-9a-f-]{36})\/attempts$/i,
      );
      const clientNotification = url.pathname.match(
        /^\/api\/client-data\/notifications\/([0-9a-f-]{36})\/read$/i,
      );
      if (
        request.method === "POST" &&
        url.pathname === "/api/client-data/providers"
      ) {
        if (!clientData || typeof clientData.createProvider !== "function")
          throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        const ctx = { token: accessToken(request), signal: request.signal };
        return json(201, {
          ok: true,
          ...(await clientData.createProvider(
            principal,
            await body(request),
            ctx,
          )),
        });
      }
      if (
        request.method === "POST" &&
        (clientPortalCredential || clientCodeAttempt)
      ) {
        const method = clientPortalCredential
            ? "submitPortalCredential"
            : "submitCodeAttempt",
          handler = clientData?.[method];
        if (typeof handler !== "function")
          throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        const saved = await handler(
          principal,
          (clientPortalCredential ?? clientCodeAttempt)[1],
          await body(request),
          { token: accessToken(request), signal: request.signal },
        );
        return json(200, saved);
      }
      if (
        request.method === "POST" &&
        url.pathname === "/api/client-data/support"
      ) {
        if (!clientData || typeof clientData.createSupportTicket !== "function")
          throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        const ctx = { token: accessToken(request), signal: request.signal };
        return json(201, {
          ok: true,
          ...(await clientData.createSupportTicket(
            principal,
            await body(request),
            ctx,
          )),
        });
      }
      if (
        request.method === "POST" &&
        url.pathname === "/api/client-data/notifications/read-all"
      ) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !clientData ||
          typeof clientData.markAllNotificationsRead !== "function"
        )
          throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        return json(200, {
          ok: true,
          ...(await clientData.markAllNotificationsRead(principal, ctx)),
        });
      }
      if (request.method === "POST" && clientNotification) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !clientData ||
          typeof clientData.markNotificationRead !== "function"
        )
          throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        return json(200, {
          ok: true,
          ...(await clientData.markNotificationRead(
            principal,
            clientNotification[1],
            ctx,
          )),
        });
      }
      if (
        request.method === "POST" &&
        (url.pathname === "/api/client-data/documents" || clientSupport)
      ) {
        if (!clientData) throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        const uploadLimit =
          !clientSupport && clientData.documentSizeLimit
            ? Math.ceil(clientData.documentSizeLimit / 3) * 4 + 4096
            : undefined;
        const input = await body(request, uploadLimit),
          ctx = { token: accessToken(request), signal: request.signal };
        const saved = clientSupport
          ? await clientData.appendSupportComment(
              principal,
              clientSupport[1],
              input,
              ctx,
            )
          : await clientData.uploadDocument(principal, input, ctx);
        return json(clientSupport ? 200 : 201, { ok: true, ...saved });
      }
      const staffSupport = url.pathname.match(
        /^\/api\/staff-data\/support\/([0-9a-f-]{36})$/i,
      );
      const staffDocument = url.pathname.match(
        /^\/api\/staff-data\/documents\/([0-9a-f-]{36})$/i,
      );
      if (request.method === "POST" && staffDocument) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.reviewDocument !== "function"
        )
          throw new AdapterError("STAFF_SCOPE_REQUIRED", 403);
        return json(200, {
          ok: true,
          ...(await staffData.reviewDocument(
            principal,
            staffDocument[1],
            await body(request),
            ctx,
          )),
        });
      }
      if (request.method === "GET" && staffDocument) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.readDocument !== "function"
        )
          throw new AdapterError("STAFF_SCOPE_REQUIRED", 403);
        const file = await staffData.readDocument(
          principal,
          staffDocument[1],
          ctx,
        );
        return documentResponse(file);
      }
      if (request.method === "POST" && staffSupport) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.appendSupportReply !== "function"
        )
          throw new AdapterError("STAFF_SCOPE_REQUIRED", 403);
        return json(200, {
          ok: true,
          ...(await staffData.appendSupportReply(
            principal,
            staffSupport[1],
            await body(request),
            ctx,
          )),
        });
      }
      if (
        request.method === "POST" &&
        url.pathname === "/api/staff-data/practices"
      ) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.createPractice !== "function"
        )
          throw new AdapterError("ADMIN_SCOPE_REQUIRED", 403);
        return json(201, {
          ok: true,
          ...(await staffData.createPractice(
            principal,
            await body(request),
            ctx,
          )),
        });
      }
      const practiceEdit = url.pathname.match(
        /^\/api\/staff-data\/practices\/([0-9a-f-]{36})$/i,
      );
      if (request.method === "PUT" && practiceEdit) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.updatePractice !== "function"
        )
          throw new AdapterError("ADMIN_SCOPE_REQUIRED", 403);
        const input = await body(request);
        return json(200, {
          ok: true,
          ...(await staffData.updatePractice(
            principal,
            { ...(input ?? {}), practiceId: practiceEdit[1] },
            ctx,
          )),
        });
      }
      if (request.method === "DELETE" && practiceEdit) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.deletePractice !== "function"
        )
          throw new AdapterError("ADMIN_SCOPE_REQUIRED", 403);
        return json(200, {
          ok: true,
          ...(await staffData.deletePractice(principal, practiceEdit[1], ctx)),
        });
      }
      const providerEdit = url.pathname.match(
        /^\/api\/staff-data\/providers\/([0-9a-f-]{36})$/i,
      );
      if (request.method === "PUT" && providerEdit) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.updateProvider !== "function"
        )
          throw new AdapterError("ADMIN_SCOPE_REQUIRED", 403);
        return json(200, {
          ok: true,
          ...(await staffData.updateProvider(
            principal,
            { ...((await body(request)) ?? {}), providerId: providerEdit[1] },
            ctx,
          )),
        });
      }
      if (request.method === "DELETE" && providerEdit) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.deleteProvider !== "function"
        )
          throw new AdapterError("ADMIN_SCOPE_REQUIRED", 403);
        const practiceId = url.searchParams.get("practiceId");
        return json(200, {
          ok: true,
          ...(await staffData.deleteProvider(
            principal,
            providerEdit[1],
            practiceId,
            ctx,
          )),
        });
      }
      if (
        request.method === "POST" &&
        url.pathname === "/api/staff-data/reassign"
      ) {
        const ctx = { token: accessToken(request), signal: request.signal };
        if (
          !staffData ||
          typeof staffData.handles !== "function" ||
          !(await staffData.handles(principal, ctx)) ||
          typeof staffData.reassignPractice !== "function"
        )
          throw new AdapterError("MANAGEMENT_SCOPE_REQUIRED", 403);
        return json(200, {
          ok: true,
          ...(await staffData.reassignPractice(
            principal,
            await body(request),
            ctx,
          )),
        });
      }
      if (
        request.method === "POST" &&
        url.pathname === "/api/staff-data/portal-requests"
      ) {
        if (!staffData || typeof staffData.createPortalRequest !== "function")
          throw new AdapterError("ADMIN_SCOPE_REQUIRED", 403);
        return json(201, {
          ok: true,
          ...(await staffData.createPortalRequest(
            principal,
            await body(request),
            {
              token: accessToken(request),
              signal: request.signal,
            },
          )),
        });
      }
      const portalRequest = url.pathname.match(
        /^\/api\/staff-data\/portal-requests\/([0-9a-f-]{36})$/i,
      );
      if (request.method === "PUT" && portalRequest) {
        if (!staffData || typeof staffData.reviewPortalRequest !== "function")
          throw new AdapterError("ADMIN_SCOPE_REQUIRED", 403);
        return json(200, {
          ok: true,
          ...(await staffData.reviewPortalRequest(
            principal,
            portalRequest[1],
            await body(request),
            { token: accessToken(request), signal: request.signal },
          )),
        });
      }
      if (
        request.method === "GET" &&
        url.pathname === "/api/staff-directory" &&
        staffData &&
        typeof staffData.handles === "function" &&
        (await staffData.handles(principal, {
          token: accessToken(request),
          signal: request.signal,
        }))
      ) {
        if (typeof staffData.readDirectory !== "function")
          throw new AdapterError("MANAGEMENT_SCOPE_REQUIRED", 403);
        return json(
          200,
          await staffData.readDirectory(principal, {
            practiceId: url.searchParams.get("practiceId") ?? undefined,
            intakeOptions: url.searchParams.get("intake") === "1",
            token: accessToken(request),
            signal: request.signal,
          }),
        );
      }
      if (request.method === "GET" && url.pathname === "/api/client-data") {
        if (!clientData || typeof clientData.read !== "function")
          throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        const section = url.searchParams.get("section") ?? "overview";
        const recordId = url.searchParams.get("id") ?? undefined;
        return json(
          200,
          await clientData.read(principal, {
            section,
            recordId,
            token: accessToken(request),
            signal: request.signal,
          }),
        );
      }
      if (
        request.method === "PUT" &&
        url.pathname === "/api/client-data/profile"
      ) {
        if (!clientData || typeof clientData.updateProfile !== "function")
          throw new AdapterError("CLIENT_DATA_UNAVAILABLE");
        const saved = await clientData.updateProfile(
          principal,
          await body(request),
          { token: accessToken(request), signal: request.signal },
        );
        return json(200, saved);
      }
      if (
        request.method === "PUT" &&
        /^\/api\/storage\/upload\/[0-9a-f-]{36}$/i.test(url.pathname)
      ) {
        if (!uploadBroker || url.search)
          throw new AdapterError("UPLOAD_BROKER_UNAVAILABLE", 404);
        return json(
          200,
          await uploadBroker.receive(principal, request, {
            intentId: url.pathname.split("/").at(-1),
          }),
        );
      }
      if (
        request.method === "GET" &&
        url.pathname === "/api/storage/download"
      ) {
        if (!storage) throw new AdapterError("UNKNOWN_ROUTE", 404);
        const object = await storage.download(principal, {
          versionId: url.searchParams.get("versionId"),
        });
        return new Response(object.bytes, {
          headers: {
            ...headers,
            "Content-Type": object.contentType,
            "Content-Disposition": `attachment; filename="${object.fileName}"`,
          },
        });
      }
      if (request.method === "GET") {
        const route = {
          "/api/bootstrap": "bootstrap",
          "/api/session": "session",
          "/api/workspace": "workspace",
          "/api/view": "view",
          "/api/document-interactions": "feedback",
          "/api/recovery": "recovery",
          "/api/action": "action",
          "/api/staff-directory": "directory",
        }[url.pathname];
        if (!route) throw new AdapterError("UNKNOWN_ROUTE", 404);
        const practiceId = url.searchParams.get("practiceId") ?? undefined;
        // Explicit synthetic practice IDs belong to the snapshot store. It
        // still checks the signed session and the practice binding.
        const syntheticPractice =
          config.mode === "staging" &&
          practiceId !== undefined &&
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            practiceId,
          );
        if (
          route === "workspace" &&
          !syntheticPractice &&
          staffData &&
          typeof staffData.handles === "function" &&
          (await staffData.handles(principal, {
            token: accessToken(request),
            signal: request.signal,
          }))
        ) {
          return json(
            200,
            await staffData.read(principal, {
              practiceId,
              page: url.searchParams.get("page") ?? "dashboard",
              screen: url.searchParams.get("screen") ?? undefined,
              token: accessToken(request),
              signal: request.signal,
            }),
          );
        }
        return json(
          200,
          await store.read(principal, {
            kind: route,
            token: accessToken(request),
            signal: request.signal,
            practiceId,
            screen: url.searchParams.get("screen") ?? undefined,
            key: url.searchParams.get("key") ?? undefined,
            after: url.searchParams.get("after") ?? undefined,
            limit: url.searchParams.has("limit")
              ? Number(url.searchParams.get("limit"))
              : undefined,
            threadId: url.searchParams.get("threadId") ?? undefined,
            linkId: url.searchParams.get("linkId") ?? undefined,
          }),
        );
      }
      if (request.method === "POST") {
        if (
          ![
            "/api/command",
            "/api/storage/intents",
            "/api/storage/verify",
            "/api/storage/finalize",
            "/api/storage/abandon",
          ].includes(url.pathname)
        )
          throw new AdapterError("UNKNOWN_ROUTE", 404);
        const input = await body(request);
        if (url.pathname === "/api/command")
          return json(200, await store.command(principal, input));
        if (!storage) throw new AdapterError("PRIVATE_STORAGE_UNCONFIGURED");
        return json(
          200,
          await (url.pathname === "/api/storage/intents"
            ? storage.prepare(principal, input)
            : url.pathname === "/api/storage/finalize"
              ? storage.finalize(principal, input ?? {})
              : url.pathname === "/api/storage/abandon"
                ? storage.abandon(principal, input ?? {})
                : storage.verify(principal, input ?? {})),
        );
      }
      throw new AdapterError("METHOD_NOT_ALLOWED", 405);
    } catch (error) {
      if (error?.name === "DomainError")
        return json(
          ["FORBIDDEN", "UNAUTHORIZED"].includes(error.code) ? 403 : 400,
          { ok: false, code: error.code, confirmed: false },
        );
      if (error instanceof AdapterError)
        return json(error.status, {
          ok: false,
          code: error.code,
          ...(typeof error.field === "string" ? { field: error.field } : {}),
          confirmed: false,
        });
      return json(503, {
        ok: false,
        code: "STAGING_OPERATION_NOT_CONFIRMED",
        confirmed: false,
      });
    }
  };
}
