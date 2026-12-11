import { Pool } from "pg";
import { databaseCa } from "./database-ca.mjs";
import { AdapterError } from "../staging/config.mjs";
import { bounded, budgets } from "../staging/bounded.mjs";
export const databaseTarget = Object.freeze({
  projectRef: "xfcbixkbsvemrykzzmcl",
  vercelProjectId: "prj_IMoiTumiITMhNnhcA0xYaNL1JtkY",
  environmentId: "portal-v2-sandbox",
  host: "aws-0-us-east-2.pooler.supabase.com",
  port: 6543,
  role: "portal_staging_runtime",
  database: "postgres",
});
const invalid = () => {
  throw new AdapterError("DATABASE_CONFIGURATION_INVALID");
};
export function poolOptions(connectionString, target = databaseTarget) {
  if (
    target.projectRef !== databaseTarget.projectRef ||
    target.vercelProjectId !== databaseTarget.vercelProjectId ||
    target.environmentId !== databaseTarget.environmentId
  )
    invalid();
  try {
    if (
      typeof connectionString !== "string" ||
      connectionString.length > 8192 ||
      connectionString.includes("eytylcxdpdurkiulwfsw")
    )
      invalid();
    const uri = new URL(connectionString),
      user = decodeURIComponent(uri.username),
      password = decodeURIComponent(uri.password);
    if (
      !["postgres:", "postgresql:"].includes(uri.protocol) ||
      uri.hostname !== databaseTarget.host ||
      uri.port !== String(databaseTarget.port) ||
      uri.pathname !== "/postgres" ||
      uri.hash ||
      user !== `${databaseTarget.role}.${databaseTarget.projectRef}` ||
      !password
    )
      invalid();
    if (
      [...uri.searchParams.keys()].some((k) => k !== "sslmode") ||
      uri.searchParams.getAll("sslmode").length > 1 ||
      (uri.searchParams.has("sslmode") &&
        !["require", "verify-full"].includes(uri.searchParams.get("sslmode")))
    )
      invalid();
    // Do not pass connectionString: pg URI SSL parameters can replace the TLS object.
    return {
      host: databaseTarget.host,
      port: databaseTarget.port,
      database: databaseTarget.database,
      user,
      password,
      ssl: {
        rejectUnauthorized: true,
        servername: databaseTarget.host,
        ca: databaseCa,
      },
      enableChannelBinding: true,
      max: 3,
      connectionTimeoutMillis: 2000,
      idleTimeoutMillis: 10000,
      query_timeout: 5000,
      allowExitOnIdle: true,
      application_name: "phorzen-v2-sandbox",
    };
  } catch {
    invalid();
  }
}
export const probeSql = Object.freeze({
  begin: "BEGIN READ ONLY",
  timeout: "SET LOCAL statement_timeout = '5000ms'",
  commit: "COMMIT",
  rollback: "ROLLBACK",
  sentinel:
    "SELECT project_ref, environment_id, vercel_project_id FROM portal_private.environment_sentinel WHERE environment_id = $1",
  privileges: `SELECT current_user = 'portal_staging_runtime' AS correct_role,
  NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolbypassrls) AS restricted_role,
  NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid) AS no_memberships,
  has_schema_privilege(current_user,'portal_private','USAGE') AND NOT has_schema_privilege(current_user,'portal_private','CREATE') AS schema_access,
  has_table_privilege(current_user,'portal_private.environment_sentinel','SELECT') AND has_table_privilege(current_user,'portal_private.runtime_snapshots','SELECT') AS can_read,
  has_column_privilege(current_user,'portal_private.runtime_snapshots','payload','UPDATE') AND has_column_privilege(current_user,'portal_private.runtime_snapshots','revision','UPDATE') AND NOT has_column_privilege(current_user,'portal_private.runtime_snapshots','environment_id','UPDATE') AS scoped_update,
  NOT has_table_privilege(current_user,'portal_private.runtime_snapshots','INSERT') AND NOT has_table_privilege(current_user,'portal_private.runtime_snapshots','DELETE') AND NOT has_table_privilege(current_user,'portal_private.runtime_snapshots','TRUNCATE') AS no_destructive_access,
  (SELECT count(*) = 2 AND bool_and(c.relrowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='portal_private' AND c.relname IN ('environment_sentinel','runtime_snapshots')) AS rls_enabled
 FROM pg_roles WHERE rolname = current_user`,
  snapshot:
    "SELECT revision, payload->>'version' AS envelope_version, payload#>>'{state,schemaVersion}' AS state_version FROM portal_private.runtime_snapshots WHERE environment_id = $1",
});
const transportCodes = Object.freeze({
  ENOTFOUND: "DATABASE_DNS_UNAVAILABLE",
  EAI_AGAIN: "DATABASE_DNS_UNAVAILABLE",
  ENETUNREACH: "DATABASE_NETWORK_UNREACHABLE",
  EHOSTUNREACH: "DATABASE_NETWORK_UNREACHABLE",
  ECONNREFUSED: "DATABASE_CONNECTION_REFUSED",
  ECONNRESET: "DATABASE_CONNECTION_RESET",
  EPIPE: "DATABASE_CONNECTION_RESET",
  ETIMEDOUT: "DATABASE_CONNECT_TIMEOUT",
  "08000": "DATABASE_CONNECTION_REJECTED",
  "08001": "DATABASE_CONNECTION_REJECTED",
  "08003": "DATABASE_CONNECTION_REJECTED",
  "08004": "DATABASE_CONNECTION_REJECTED",
  "08006": "DATABASE_CONNECTION_REJECTED",
  53300: "DATABASE_CONNECTION_CAPACITY",
  53400: "DATABASE_CONNECTION_CAPACITY",
  "57P03": "DATABASE_SERVER_NOT_READY",
  "3D000": "DATABASE_NAME_REJECTED",
  XX000: "DATABASE_SERVER_INTERNAL_REJECTION",
});
const safeDatabaseCodes = new Set([
  "DATABASE_AUTHENTICATION_REJECTED",
  "DATABASE_TLS_REJECTED",
  "DATABASE_PERMISSION_DENIED",
  "DATABASE_SENTINEL_MISMATCH",
  "DATABASE_PRIVILEGE_MISMATCH",
  "DATABASE_TLS_REQUIRED",
  "DATABASE_CONNECT_TIMEOUT",
  "DATABASE_PROBE_TIMEOUT",
  ...Object.values(transportCodes),
  "DATABASE_POOLER_IDENTITY_NOT_FOUND",
]);
const driverMessages = Object.freeze({
  "Connection terminated due to connection timeout": "DATABASE_CONNECT_TIMEOUT",
  "timeout exceeded when trying to connect": "DATABASE_CONNECT_TIMEOUT",
  "timeout expired": "DATABASE_CONNECT_TIMEOUT",
  "Connection terminated unexpectedly": "DATABASE_CONNECTION_RESET",
  "Connection terminated": "DATABASE_CONNECTION_RESET",
  "The server does not support SSL connections": "DATABASE_TLS_REQUIRED",
  "There was an error establishing an SSL connection": "DATABASE_TLS_REJECTED",
  "Query read timeout": "DATABASE_PROBE_TIMEOUT",
});
function diagnostic(error) {
  const unknown = "DATABASE_PROBE_UNAVAILABLE";
  let code;
  try {
    code = error?.code;
  } catch {
    return unknown;
  }
  if (code === undefined) {
    let message;
    try {
      message = error?.message;
    } catch {
      return unknown;
    }
    return typeof message === "string" && Object.hasOwn(driverMessages, message)
      ? driverMessages[message]
      : unknown;
  }
  if (typeof code !== "string") return unknown;
  if (code === "28P01") return "DATABASE_AUTHENTICATION_REJECTED";
  if (code === "42501") return "DATABASE_PERMISSION_DENIED";
  if (
    /^(?:ERR_TLS|ERR_SSL|CERT_|SELF_SIGNED_|DEPTH_ZERO_|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER)/.test(
      code,
    )
  )
    return "DATABASE_TLS_REJECTED";
  if (code === "XX000") {
    let message;
    try {
      message = error?.message;
    } catch {}
    if (typeof message === "string" && message === "Tenant or user not found")
      return "DATABASE_POOLER_IDENTITY_NOT_FOUND";
  }
  if (Object.hasOwn(transportCodes, code)) return transportCodes[code];
  return safeDatabaseCodes.has(code) ? code : unknown;
}
export function createPgProvider({
  connectionString,
  target = databaseTarget,
  PoolImpl = Pool,
  deadlines,
  poolSize = 3,
}) {
  if (!Number.isSafeInteger(poolSize) || poolSize < 1 || poolSize > 3)
    throw new AdapterError("INVALID_DATABASE_POOL_SIZE");
  const limits = budgets(deadlines),
    options = { ...poolOptions(connectionString, target), max: poolSize },
    pool = new PoolImpl(options);
  pool.on("error", () => {});
  async function connect() {
    let late = false;
    const pending = pool.connect().then((client) => {
      if (late) {
        client.release(true);
        throw new AdapterError("DATABASE_CONNECT_TIMEOUT");
      }
      return client;
    });
    let client;
    try {
      client = await bounded(() => pending, {
        milliseconds: limits.connect,
        code: "DATABASE_CONNECT_TIMEOUT",
      });
    } catch (e) {
      late = true;
      throw new AdapterError(diagnostic(e));
    }
    if (
      client.connection?.stream?.encrypted !== true ||
      client.connection?.stream?.authorized !== true
    ) {
      client.release(true);
      throw new AdapterError("DATABASE_TLS_REQUIRED");
    }
    return {
      connection: client.connection,
      release: (destroy) => client.release(destroy),
      async query(...args) {
        const result = await client.query(...args);
        for (const row of result.rows ?? [])
          if (
            typeof row.revision === "string" &&
            /^(?:0|[1-9][0-9]*)$/.test(row.revision) &&
            Number.isSafeInteger(Number(row.revision))
          )
            row.revision = Number(row.revision);
        return result;
      },
    };
  }
  return {
    kind: "postgres",
    projectRef: databaseTarget.projectRef,
    diagnosticMode: "postgres-driver",
    connect,
    close: () => pool.end(),
    async probe() {
      let client,
        begun = false,
        destroy = false;
      const query = async (text, params = []) => {
        try {
          return await bounded(() => client.query(text, params), {
            milliseconds:
              text === probeSql.rollback ? limits.rollback : limits.query,
            code: "DATABASE_PROBE_TIMEOUT",
          });
        } catch (e) {
          destroy = true;
          throw e;
        }
      };
      try {
        client = await connect();
        await query(probeSql.begin);
        begun = true;
        await query(probeSql.timeout);
        const sent = await query(probeSql.sentinel, [
          databaseTarget.environmentId,
        ]);
        if (
          sent.rows.length !== 1 ||
          Object.entries({
            project_ref: databaseTarget.projectRef,
            environment_id: databaseTarget.environmentId,
            vercel_project_id: databaseTarget.vercelProjectId,
          }).some(([key, value]) => sent.rows[0][key] !== value)
        )
          throw new AdapterError("DATABASE_SENTINEL_MISMATCH");
        const permissions = await query(probeSql.privileges);
        if (
          permissions.rows.length !== 1 ||
          Object.keys(permissions.rows[0]).length !== 8 ||
          Object.values(permissions.rows[0]).some((v) => v !== true)
        )
          throw new AdapterError("DATABASE_PRIVILEGE_MISMATCH");
        const snapshot = await query(probeSql.snapshot, [
          databaseTarget.environmentId,
        ]);
        await query(probeSql.commit);
        begun = false;
        const ready =
          snapshot.rows.length === 1 &&
          snapshot.rows[0].envelope_version === "1" &&
          snapshot.rows[0].state_version === "1" &&
          Number.isSafeInteger(snapshot.rows[0].revision) &&
          snapshot.rows[0].revision >= 0;
        return {
          ready,
          connected: true,
          foundationVerified: true,
          code: ready
            ? "DATABASE_CONTRACT_READY"
            : "SYNTHETIC_SNAPSHOT_UNCONFIGURED",
          productionReady: false,
        };
      } catch (error) {
        if (client && begun)
          try {
            await query(probeSql.rollback);
          } catch {
            destroy = true;
          }
        return {
          ready: false,
          connected: !!client,
          foundationVerified: false,
          code: diagnostic(error),
          productionReady: false,
        };
      } finally {
        client?.release(destroy);
      }
    },
  };
}
