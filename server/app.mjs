import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FileStore } from "./store.mjs";
import { DomainError } from "../build/domain/model.js";
import { syntheticLifecycleSeed } from "../build/domain/lifecycle-seed.js";
import { syntheticOperationsSeed } from "../build/domain/operations-seed.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
]);
function json(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}
export function createApp({
  statePath,
  clock,
  slice = "foundation",
  database,
} = {}) {
  if (
    ![
      "foundation",
      "lifecycle",
      "operations",
      "journeys",
      "portal",
      "document-feedback",
    ].includes(slice)
  )
    throw new Error("Unknown local slice.");
  statePath ??= resolve(
    root,
    "data",
    slice === "document-feedback"
      ? "document-feedback-state.json"
      : slice === "portal"
        ? "portal-state.json"
        : slice === "journeys"
          ? "journeys-state.json"
          : slice === "operations"
            ? "operations-state.json"
            : slice === "lifecycle"
              ? "lifecycle-state.json"
              : "local-state.json",
  );
  const store = new FileStore(
    statePath,
    clock,
    slice !== "foundation"
      ? {
          seed: [
            "operations",
            "journeys",
            "portal",
            "document-feedback",
          ].includes(slice)
            ? syntheticOperationsSeed
            : syntheticLifecycleSeed,
          failureSinkPath: `${statePath}.audit-failures.json`,
        }
      : {},
  );
  function currentView(actorId, practiceId) {
    const projection = store.view(actorId, practiceId);
    return slice !== "foundation" && projection.actor.role === "admin"
      ? {
          ...projection,
          localRecovery: { auditBlocked: store.auditBlocked === true },
        }
      : projection;
  }
  const server = createServer(async (req, res) => {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=()",
    );
    try {
      const host = req.headers.host;
      const port = server.address()?.port;
      if (host !== `127.0.0.1:${port}`) {
        json(res, 403, { ok: false, error: "Loopback host required." });
        return;
      }
      const origin = `http://127.0.0.1:${port}`;
      const url = new URL(req.url, origin);
      if (req.method === "GET" && url.pathname === "/api/database-status") {
        if (!database) {
          json(res, 503, { ok: false, code: "LOCAL_DATABASE_UNAVAILABLE" });
          return;
        }
        const status = await database.verify();
        json(res, 200, status);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/session") {
        json(res, 200, {
          identities: store.state.identities
            .filter((i) => i.role !== "system")
            .map(({ id, name, role }) => ({ id, name, role })),
          actorId: "client-avery",
          mode: "synthetic-local-only",
          slice,
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/view") {
        json(
          res,
          200,
          currentView(
            url.searchParams.get("actorId") ?? "",
            url.searchParams.get("practiceId") ?? undefined,
          ),
        );
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/workspace") {
        if (!["journeys", "portal"].includes(slice)) {
          json(res, 400, {
            ok: false,
            code: "COMMAND_DISABLED",
            error:
              "Presentation contracts require the isolated journeys slice.",
          });
          return;
        }
        const workspace = store.workspace(
          url.searchParams.get("actorId") ?? "",
          {
            ...(url.searchParams.has("practiceId")
              ? { practiceId: url.searchParams.get("practiceId") }
              : {}),
            ...(url.searchParams.has("screen")
              ? { screen: url.searchParams.get("screen") }
              : {}),
          },
        );
        json(res, 200, {
          ...workspace,
          ...(slice === "portal"
            ? {
                documentFeedback: {
                  available: true,
                  contractVersion: 1,
                  delivery: "none",
                },
              }
            : {}),
        });
        return;
      }
      if (
        req.method === "GET" &&
        url.pathname === "/api/document-interactions"
      ) {
        if (!["portal", "document-feedback"].includes(slice)) {
          json(res, 400, {
            ok: false,
            code: "COMMAND_DISABLED",
            error:
              "Feedback contracts require the isolated local portal or feedback slice.",
          });
          return;
        }
        json(
          res,
          200,
          store.documentInteractions(url.searchParams.get("actorId") ?? "", {
            ...(url.searchParams.has("practiceId")
              ? { practiceId: url.searchParams.get("practiceId") }
              : {}),
            ...(url.searchParams.has("after")
              ? { after: url.searchParams.get("after") }
              : {}),
            ...(url.searchParams.has("limit")
              ? { limit: Number(url.searchParams.get("limit")) }
              : {}),
          }),
        );
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/recovery") {
        const actorId = url.searchParams.get("actorId") ?? "",
          key = url.searchParams.get("key") ?? "";
        const recovered = store.recover(actorId, key);
        json(res, 200, {
          ...recovered,
          ...(["journeys", "portal"].includes(slice)
            ? { operation: { version: 1, actorId, key } }
            : {}),
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/action") {
        if (
          !["operations", "journeys", "portal", "document-feedback"].includes(
            slice,
          )
        ) {
          json(res, 400, {
            ok: false,
            code: "COMMAND_DISABLED",
            error:
              "Action links require a supported local operations workspace.",
          });
          return;
        }
        json(
          res,
          200,
          store.resolveAction(
            url.searchParams.get("actorId") ?? "",
            url.searchParams.get("threadId") ?? "",
            url.searchParams.get("linkId") ?? "",
          ),
        );
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/command") {
        if (req.headers.origin !== origin) {
          json(res, 403, {
            ok: false,
            error: "Same-origin local command required.",
          });
          return;
        }
        if (req.headers["content-type"] !== "application/json") {
          json(res, 415, { ok: false, error: "JSON commands only." });
          return;
        }
        let body = "";
        let tooLarge = false;
        for await (const chunk of req) {
          body += chunk.toString();
          if (Buffer.byteLength(body) > 40000) {
            tooLarge = true;
            break;
          }
        }
        if (tooLarge) {
          json(res, 413, {
            ok: false,
            error: "Synthetic command exceeds local limit.",
          });
          return;
        }
        let input;
        try {
          input = JSON.parse(body);
        } catch {
          json(res, 400, { ok: false, error: "Invalid JSON." });
          return;
        }
        if (
          slice === "foundation" &&
          typeof input?.type === "string" &&
          (input.type.startsWith("payer.") ||
            input.type === "local.retry-activation")
        ) {
          json(res, 400, {
            ok: false,
            code: "COMMAND_DISABLED",
            error:
              "Payer lifecycle commands require the separate local lifecycle slice.",
          });
          return;
        }
        if (
          !["operations", "journeys", "portal", "document-feedback"].includes(
            slice,
          ) &&
          typeof input?.type === "string" &&
          (input.type === "support.link-action" ||
            input.type === "maintenance.set" ||
            input.type.startsWith("renewal."))
        ) {
          json(res, 400, {
            ok: false,
            code: "COMMAND_DISABLED",
            error: "This command requires the separate local operations slice.",
          });
          return;
        }
        const outcome = store.command(input);
        // Read projection cannot roll back a committed command. Result includes receipt.
        let projection;
        try {
          projection = currentView(
            input.actorId,
            outcome.result.practiceId ?? input.practiceId,
          );
        } catch {}
        json(res, 200, {
          ok: true,
          ...outcome,
          ...(["journeys", "portal"].includes(slice)
            ? {
                operation: {
                  version: 1,
                  actorId: input.actorId,
                  key: input.key,
                },
              }
            : {}),
          ...(projection ? { view: projection } : {}),
        });
        return;
      }
      if (
        req.method === "GET" &&
        slice === "document-feedback" &&
        url.pathname === "/"
      ) {
        json(res, 200, {
          mode: "synthetic-local-only",
          scope: "document-interactions-contract",
          uiIntegrated: false,
          endpoint: "/api/document-interactions",
        });
        return;
      }
      if (
        req.method === "GET" &&
        slice !== "document-feedback" &&
        assets.has(url.pathname)
      ) {
        const [file, type] = assets.get(url.pathname);
        res.writeHead(200, { "Content-Type": type });
        res.end(
          readFileSync(
            resolve(
              root,
              ["journeys", "portal"].includes(slice)
                ? "public-journeys"
                : slice !== "foundation"
                  ? "public-lifecycle"
                  : "public",
              file,
            ),
          ),
        );
        return;
      }
      if (
        req.method === "GET" &&
        ["journeys", "portal"].includes(slice) &&
        url.pathname === "/commands.mjs"
      ) {
        res.writeHead(200, {
          "Content-Type": "text/javascript; charset=utf-8",
        });
        res.end(readFileSync(resolve(root, "public-journeys/commands.mjs")));
        return;
      }
      if (
        req.method === "GET" &&
        ["journeys", "portal"].includes(slice) &&
        url.pathname === "/feedback.mjs"
      ) {
        res.writeHead(200, {
          "Content-Type": "text/javascript; charset=utf-8",
        });
        res.end(
          readFileSync(resolve(root, "public-journeys/document-feedback.mjs")),
        );
        return;
      }
      if (
        req.method === "GET" &&
        ["journeys", "portal"].includes(slice) &&
        url.pathname === "/routes.mjs"
      ) {
        res.writeHead(200, {
          "Content-Type": "text/javascript; charset=utf-8",
        });
        res.end(readFileSync(resolve(root, "public-journeys/routes.mjs")));
        return;
      }
      json(res, 404, { ok: false, error: "Local route not found." });
    } catch (error) {
      if (error instanceof DomainError) {
        json(
          res,
          error.code === "FORBIDDEN" || error.code === "UNAUTHORIZED"
            ? 403
            : 400,
          { ok: false, code: error.code, error: error.message },
        );
        return;
      }
      // Fixed redacted diagnostic. Never emit request text, file payloads, env values or raw stack traces.
      json(res, 500, {
        ok: false,
        code: "LOCAL_PERSISTENCE_ERROR",
        error:
          "Local save did not confirm. Use recovery before retrying the same operation.",
      });
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.once("close", () => store.close());
  if (slice !== "foundation") {
    const tick = () => {
      try {
        store.tick();
      } catch {
        process.stderr.write(
          "Local activation tick paused after persistence failure; inspect the local redacted failure sink.\n",
        );
      }
    };
    tick();
    const timer = setInterval(tick, 5000);
    timer.unref();
    server.once("close", () => clearInterval(timer));
  }
  return { server, store };
}
