import { sep as pathSeparator } from "node:path";
import { fileURLToPath } from "node:url";
// EXCLUDED from deployment. Loopback HTTP fixture/TLS-termination facade.
// It never installs a synthetic header identity in deployment code: all API
// requests pass through the same signature/session/binding checks as staging.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { resolve, extname } from "node:path";
import { randomUUID } from "node:crypto";
import { createDeployment } from "../staging/deployment.mjs";
import { digest } from "../staging/config.mjs";
import { createLocalClientData } from "../server/local-database.mjs";
import { createLocalStaffData } from "../server/local-staff-data.mjs";
import { localRequestOrigin } from "../server/network-guard.mjs";
import {
  ProtocolDatabase,
  input,
  registry,
  authProvider,
  objectProvider,
  token,
} from "./runtime-fixture.mjs";

export async function createFixtureApp({
  port = 0,
  database = null,
  uploadStore = null,
} = {}) {
  const db = new ProtocolDatabase(),
    auth = authProvider(),
    objects = objectProvider(),
    sessions = new Map(),
    bytes = new Map(),
    caps = new Map();
  objects.remove = async ({ objectKey }) => {
    bytes.delete(objectKey);
    objects.objects.delete(objectKey);
    return { removed: true };
  };
  const clock = { now: () => new Date().toISOString(), digest };
  db.probe = async () => ({
    ready: !!db.sentinel && db.row.payload.version === 1,
  });
  db.diagnosticMode = "offline-fixture";
  auth.probe = async () => ({ ready: true });
  objects.probe = async () => ({ ready: objects.private });
  const installProfiles = (profiles) => {
    const actorIds = {
      client: "client-avery",
      employee: "staff-maya",
      supervisor: "supervisor-jules",
      admin: "admin-robin",
    };
    const appRole = {
      client: "client",
      employee: "staff",
      supervisor: "supervisor",
      admin: "admin",
    };
    const rows = profiles.filter(
      (profile) =>
        appRole[profile.role] &&
        profile.email?.toLowerCase().endsWith("@synthetic.invalid"),
    );
    for (const profile of rows) {
      const actor = db.row.payload.state.identities.find(
        (identity) => identity.id === actorIds[profile.role],
      );
      if (actor) actor.name = profile.full_name;
    }
    db.row.payload.bindings = rows.map((profile) => ({
      subject: profile.id,
      actorId: actorIds[profile.role],
      practiceIds: profile.role === "client" ? ["p1"] : ["p1", "p2"],
      enabled: true,
    }));
    return rows;
  };
  auth.signIn = async ({ email, password }) => {
    // The password is a local-only gate; identity and role come from PostgreSQL.
    if (
      password !== "synthetic-local-only" ||
      typeof email !== "string" ||
      !database
    )
      return null;
    const profiles = installProfiles(await database.listSyntheticProfiles()),
      profile = profiles.find(
        (row) => row.email.toLowerCase() === email.trim().toLowerCase(),
      );
    const role = {
      client: "client",
      employee: "staff",
      supervisor: "supervisor",
      admin: "admin",
    }[profile?.role];
    if (!role) return null;
    const id = randomUUID(),
      now = Math.floor(Date.now() / 1000);
    sessions.set(id, { subject: profile.id, role: profile.role });
    return {
      accessToken: token(role, {
        sub: profile.id,
        session_id: id,
        iat: now - 1,
        exp: now + 300,
      }),
    };
  };
  auth.checkSession = async ({ subject, sessionId, issuer }) => {
    const saved = sessions.get(sessionId);
    if (saved?.subject !== subject)
      return { active: false, subject, sessionId, issuer };
    const current = database
      ? await database.query(
          "SELECT role::text AS role FROM public.profiles WHERE id=$1 AND lower(email) LIKE '%@synthetic.invalid' AND role::text IN ('client','employee','supervisor','admin')",
          [subject],
        )
      : { rowCount: 0, rows: [] };
    return {
      active: current.rowCount === 1 && current.rows[0].role === saved.role,
      subject,
      sessionId,
      issuer,
    };
  };
  auth.signOut = async ({ sessionId }) => ({
    revoked: sessions.delete(sessionId),
  });
  objects.read = async ({ objectKey }) => bytes.get(objectKey);
  objects.createUpload = async (options) => {
    const cap = randomUUID();
    caps.set(cap, { ...options, expires: Date.now() + 120000 });
    return {
      ...options,
      projectRef: input.projectRef,
      private: true,
      url: `${input.supabaseOrigin}/storage/v1/object/upload/sign/${options.bucket}/${options.objectKey}?token=${cap}`,
    };
  };
  const clientData = database
    ? createLocalClientData({ database, uploadStore })
    : null;
  const staffData = database
    ? createLocalStaffData({ database, uploadStore })
    : null;
  const deployed = await createDeployment({
    input,
    verifiedTargets: registry,
    clock,
    providers: {
      postgres: async () => db,
      auth: async () => auth,
      storage: async () => objects,
      ...(clientData ? { clientData: async () => clientData } : {}),
      ...(staffData ? { staffData: async () => staffData } : {}),
    },
  });
  const root = resolve(fileURLToPath(new URL("../web", import.meta.url)));
  let dropUploadResponse = false,
    malformedAck = false,
    dropIntentResponse = false,
    malformedIntent = false,
    malformedCommand = false;
  const server = createServer(async (req, res) => {
    const origin = localRequestOrigin(req.headers.host, server.address());
    if (!origin) {
      res.writeHead(403);
      res.end();
      return;
    }
    const url = new URL(req.url, origin);
    try {
      if (url.pathname.startsWith("/__fixture/upload/")) {
        if (req.method !== "PUT" || req.headers.origin !== origin) {
          res.writeHead(403);
          res.end();
          return;
        }
        const cap = caps.get(url.searchParams.get("cap")),
          key = decodeURIComponent(
            url.pathname.slice("/__fixture/upload/".length),
          );
        if (
          !cap ||
          cap.objectKey !== key ||
          Date.now() > cap.expires ||
          bytes.has(key)
        ) {
          res.writeHead(409);
          res.end();
          return;
        }
        const chunks = [];
        let size = 0;
        for await (const c of req) {
          size += c.length;
          if (size > 20000) throw Error("oversize");
          chunks.push(c);
        }
        const b = Buffer.concat(chunks);
        bytes.set(key, new Uint8Array(b));
        objects.objects.set(key, {
          projectRef: input.projectRef,
          private: true,
          bucket: cap.bucket,
          objectKey: key,
          bytes: b.length,
          digest: digest(b),
          contentType: "text/plain",
          validation: "accepted",
        });
        if (dropUploadResponse) {
          dropUploadResponse = false;
          req.socket.destroy();
          return;
        }
        res.writeHead(200);
        res.end("{}");
        return;
      }
      if (url.pathname.startsWith("/api/")) {
        if (req.method === "POST" && req.headers.origin !== origin) {
          res.writeHead(403);
          res.end();
          return;
        }
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers))
          if (
            v !== undefined &&
            !["host", "connection", "content-length"].includes(k)
          )
            headers.set(k, String(v));
        // Only this numeric-loopback fixture emulates TLS termination and rewrites
        // the test cookie name so HTTP Chrome never needs certificate bypass.
        headers.set("origin", input.origin);
        headers.set(
          "cookie",
          (headers.get("cookie") ?? "").replaceAll(
            "fixture_portal_session",
            "__Host-portal_session",
          ),
        );
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const request = new Request(
          new URL(url.pathname + url.search, input.origin),
          {
            method: req.method,
            headers,
            ...(!["GET", "HEAD"].includes(req.method)
              ? { body: Buffer.concat(chunks) }
              : {}),
          },
        );
        const reply = await deployed.fetch(request);
        if (
          dropIntentResponse &&
          url.pathname === "/api/storage/intents" &&
          reply.ok
        ) {
          dropIntentResponse = false;
          await reply.arrayBuffer();
          req.socket.destroy();
          return;
        }
        const outHeaders = Object.fromEntries(reply.headers);
        if (outHeaders["set-cookie"])
          outHeaders["set-cookie"] = outHeaders["set-cookie"]
            .replaceAll("__Host-portal_session", "fixture_portal_session")
            .replace("; Secure", "");
        let body = Buffer.from(await reply.arrayBuffer());
        if (reply.headers.get("content-type")?.startsWith("application/json")) {
          const payload = JSON.parse(body.toString());
          if (url.pathname === "/api/health") {
            payload.localDatabase = !!database;
            if (database) {
              payload.clientData = true;
              payload.clientDataMode = "local-postgres";
              payload.features = { ...payload.features, clientData: true };
            }
          }
          if (payload.upload?.url) {
            const u = new URL(payload.upload.url);
            const cap = u.searchParams.get("token");
            const key = u.pathname.split("/portal-staging-private/")[1];
            payload.upload.url = `${origin}/__fixture/upload/${encodeURIComponent(key)}?cap=${cap}`;
          }
          if (
            malformedAck &&
            url.pathname === "/api/storage/finalize" &&
            reply.ok
          ) {
            malformedAck = false;
            body = Buffer.from("{}");
          } else if (
            malformedIntent &&
            url.pathname === "/api/storage/intents" &&
            reply.ok
          ) {
            malformedIntent = false;
            body = Buffer.from("{}");
          } else if (
            malformedCommand &&
            url.pathname === "/api/command" &&
            reply.ok
          ) {
            malformedCommand = false;
            body = Buffer.from("{}");
          } else body = Buffer.from(JSON.stringify(payload));
        }
        res.writeHead(reply.status, outHeaders);
        res.end(body);
        return;
      }
      if (req.method !== "GET") {
        res.writeHead(405);
        res.end();
        return;
      }
      const pathname =
        url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
      const file = resolve(root, "." + pathname);
      if (!file.startsWith(root + pathSeparator) || !existsSync(file)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const types = {
        ".html": "text/html",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".woff2": "font/woff2",
        ".webp": "image/webp",
        ".png": "image/png",
      };
      res.writeHead(200, {
        "Content-Type": types[extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(readFileSync(file));
    } catch {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end('{"ok":false,"code":"LOCAL_FIXTURE_FAILURE"}');
    }
  });
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error("INVALID_LOCAL_FIXTURE_PORT");
  await new Promise((yes, no) => {
    server.once("error", no);
    server.listen(port, "127.0.0.1", yes);
  });
  return {
    server,
    origin: `http://127.0.0.1:${server.address().port}`,
    db,
    auth,
    objects,
    bytes,
    ...deployed,
    dropNextIntentResponse() {
      dropIntentResponse = true;
    },
    malformNextIntentAck() {
      malformedIntent = true;
    },
    malformNextCommandAck() {
      malformedCommand = true;
    },
    dropNextUploadResponse() {
      dropUploadResponse = true;
    },
    malformNextFinalizeAck() {
      malformedAck = true;
    },
    async close() {
      await new Promise((yes) => server.close(yes));
    },
  };
}
