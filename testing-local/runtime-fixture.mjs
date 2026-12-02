import { generateKeyPairSync, sign } from "node:crypto";
import { syntheticOperationsSeed } from "../build/domain/operations-seed.js";
import { sql, PostgresStore } from "../staging/postgres-store.mjs";
import { createDeployment } from "../staging/deployment.mjs";
import { digest, validateConfig } from "../staging/config.mjs";

export const projectRef = "abcdefghijklmnopqrst",
  environmentId = "synthetic-stage-1";
export const input = {
  mode: "staging",
  dataClass: "synthetic",
  delivery: "simulation",
  projectRef,
  environmentId,
  vercelProjectId: "prj_synthetic_fixture",
  origin: "https://example.invalid",
  supabaseOrigin: `${"https:"}//${projectRef}.supabase.co`,
  issuer: `${"https:"}//${projectRef}.supabase.co/auth/v1`,
  audience: "authenticated",
  ...Object.fromEntries(
    [
      "email",
      "authEmailSends",
      "sms",
      "push",
      "payments",
      "webhooks",
      "capi",
      "payerAutomation",
      "scheduledJobs",
      "automaticTicks",
      "taskDistribution",
      "productionConnections",
    ].map((x) => [x, false]),
  ),
};
export const registry = [
  {
    verified: true,
    verificationReference: "offline-fixture-no-cloud-target",
    projectRef,
    environmentId,
    vercelProjectId: input.vercelProjectId,
    origin: input.origin,
  },
];
export const config = validateConfig(input, registry);
export const subjects = {
  client: "11111111-1111-4111-8111-111111111111",
  staff: "22222222-2222-4222-8222-222222222222",
  admin: "33333333-3333-4333-8333-333333333333",
  other: "44444444-4444-4444-8444-444444444444",
  supervisor: "55555555-5555-4555-8555-555555555555",
  noah: "66666666-6666-4666-8666-666666666666",
};
export const sessionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const clock = { now: () => "2026-10-28T12:00:00.000Z", digest };
// Direct store-unit calls use an explicit offline-only liveness callback.
// HTTP tests always obtain their principal through signed-token verification.
export const principal = (role) => ({
  subject: subjects[role],
  sessionId,
  issuer: config.issuer,
  revalidateSession: async () => {},
});
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
export const jwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: "offline-rsa-1",
  alg: "RS256",
  use: "sig",
};
export function token(role = "staff", claims = {}, head = {}) {
  const enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const start = `${enc({ alg: "RS256", kid: jwk.kid, typ: "JWT", ...head })}.${enc({ iss: config.issuer, aud: "authenticated", role: "authenticated", sub: subjects[role], session_id: sessionId, iat: Math.floor(Date.parse(clock.now()) / 1000) - 10, exp: Math.floor(Date.parse(clock.now()) / 1000) + 300, ...claims })}`;
  return `${start}.${sign("sha256", Buffer.from(start), privateKey).toString("base64url")}`;
}
export const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

/** Test-only PostgreSQL protocol fixture: models row lock queue, READ COMMITTED
 * locking reads, repeatable read-only snapshots and atomic commit/ack loss.
 * It does not claim to be PostgreSQL or execute arbitrary SQL.
 */
export class ProtocolDatabase {
  constructor() {
    this.projectRef = projectRef;
    this.kind = "postgres";
    this.sentinel = { project_ref: projectRef, environment_id: environmentId };
    const state = syntheticOperationsSeed();
    this.row = {
      revision: 0,
      payload: {
        version: 1,
        state,
        bindings: [
          ["client", "client-avery", ["p1"]],
          ["staff", "staff-maya", ["p1"]],
          ["admin", "admin-robin", ["p1", "p2"]],
          ["other", "client-other", ["p2"]],
          ["supervisor", "supervisor-jules", ["p1", "p2"]],
          ["noah", "staff-noah", ["p2"]],
        ].map(([role, actorId, practiceIds]) => ({
          subject: subjects[role],
          actorId,
          practiceIds,
          enabled: true,
        })),
        uploads: [],
      },
    };
    this.tail = Promise.resolve();
    this.log = [];
    this.released = [];
    this.hook = async () => {};
  }
  snapshot() {
    return structuredClone(this.row);
  }
  async connect() {
    const db = this;
    let active = false,
      readonly = false,
      snapshot,
      working,
      unlock;
    const unhold = () => {
      if (unlock) {
        unlock();
        unlock = undefined;
      }
    };
    return {
      async query(text, params = []) {
        db.log.push({ text, params: structuredClone(params) });
        if (text === sql.begin || text === sql.readBegin) {
          if (active) throw Error("nested");
          active = true;
          readonly = text === sql.readBegin;
          snapshot = db.snapshot();
          return { rowCount: 0, rows: [] };
        }
        if (text === sql.rollback) {
          active = false;
          working = undefined;
          unhold();
          return { rowCount: 0, rows: [] };
        }
        if (!active) throw Error("transaction required");
        if (text === sql.timeout || text === sql.lockTimeout)
          return { rowCount: 0, rows: [] };
        if (text === sql.sentinel)
          return { rowCount: 1, rows: [structuredClone(db.sentinel)] };
        if (text === sql.lock) {
          if (readonly) throw Error("readonly lock");
          const previous = db.tail;
          const gate = deferred();
          db.tail = gate.promise;
          await previous;
          unlock = gate.resolve;
          snapshot = db.snapshot();
          return { rowCount: 1, rows: [structuredClone(snapshot)] };
        }
        if (text === sql.read)
          return { rowCount: 1, rows: [structuredClone(snapshot)] };
        if (text === sql.write) {
          if (readonly || !unlock) throw Error("unlocked update");
          await db.hook("beforeWrite");
          if (db.row.revision !== params[3]) return { rowCount: 0, rows: [] };
          working = { revision: params[1], payload: JSON.parse(params[0]) };
          await db.hook("afterWrite");
          return { rowCount: 1, rows: [{ revision: params[1] }] };
        }
        if (text === sql.commit) {
          if (working) await db.hook("beforeCommit");
          const wrote = !!working;
          if (wrote) db.row = structuredClone(working);
          active = false;
          working = undefined;
          unhold();
          if (wrote) await db.hook("afterCommit");
          return { rowCount: 0, rows: [] };
        }
        throw Error("Unknown protocol query");
      },
      release(destroy) {
        db.released.push(!!destroy);
        active = false;
        working = undefined;
        unhold();
      },
    };
  }
}
export function authProvider() {
  return {
    kind: "auth",
    projectRef,
    revoked: new Set(),
    async keys() {
      return [jwk];
    },
    async checkSession(x) {
      return {
        active: !this.revoked.has(x.subject),
        subject: x.subject,
        sessionId: x.sessionId,
        issuer: x.issuer,
      };
    },
  };
}
export function objectProvider() {
  return {
    kind: "storage",
    projectRef,
    private: true,
    objects: new Map(),
    calls: [],
    async createUpload(x) {
      this.calls.push(x);
      return {
        ...x,
        projectRef,
        private: true,
        url: `${config.supabaseOrigin}/storage/v1/object/upload/sign/${x.bucket}/${x.objectKey}?token=offline-capability`,
      };
    },
    async head(x) {
      this.calls.push(x);
      return structuredClone(this.objects.get(x.objectKey));
    },
    async remove(x) {
      this.calls.push(x);
      this.objects.delete(x.objectKey);
      return { removed: true };
    },
  };
}
export async function fixture() {
  const db = new ProtocolDatabase(),
    auth = authProvider(),
    objects = objectProvider();
  const deployed = await createDeployment({
    input,
    verifiedTargets: registry,
    clock,
    providers: {
      postgres: async () => db,
      auth: async () => auth,
      storage: async () => objects,
    },
  });
  const store2 = new PostgresStore({ config, pool: db, clock });
  const call = async (
    path,
    { role = "staff", method = "GET", data, headers = {}, accessToken } = {},
  ) =>
    deployed.fetch(
      new Request(new URL(path, input.origin), {
        method,
        headers: {
          authorization: `Bearer ${accessToken ?? token(role)}`,
          ...(method === "POST"
            ? { origin: input.origin, "content-type": "application/json" }
            : {}),
          ...headers,
        },
        ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
      }),
    );
  return { db, auth, objects, ...deployed, store2, call };
}
