import { AdapterError } from "../staging/config.mjs";
import { bounded, budgets } from "../staging/bounded.mjs";
import { databaseTarget } from "./pg-provider.mjs";
const uuid = (x) =>
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
    x ?? "",
  );
export const sessionSql = Object.freeze({
  begin: "BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY",
  commit: "COMMIT",
  rollback: "ROLLBACK",
  timeout: "SET LOCAL statement_timeout = '1500ms'",
  sentinel:
    "SELECT project_ref, environment_id, vercel_project_id FROM portal_private.environment_sentinel WHERE environment_id = $1",
  claims:
    "SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
  active:
    "SELECT portal_private.session_is_active($1::uuid, $2::uuid) AS active",
  metadata: `SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='portal_private' AND p.oid=to_regprocedure('portal_private.session_is_active(uuid,uuid)')
 AND p.prorettype='boolean'::regtype AND NOT p.proretset AND p.prosecdef AND p.provolatile='s'
 AND p.proconfig @> ARRAY['search_path=""'] AND has_function_privilege(current_user,p.oid,'EXECUTE')
 AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
 AND NOT EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) AS ready`,
});
// Use a separate, bounded auth pool. Reusing a REPEATABLE READ state transaction
// could retain an old auth.sessions snapshot; using a saturated state pool could
// deadlock revalidation behind the very transactions waiting on it.
export function createSessionLookup({ pool, deadlines }) {
  if (
    pool?.kind !== "postgres" ||
    pool.projectRef !== databaseTarget.projectRef ||
    typeof pool.connect !== "function"
  )
    throw new AdapterError("AUTH_SESSION_DATABASE_UNCONFIGURED");
  const limits = budgets(deadlines);
  async function run(query, signal) {
    let client,
      acquired,
      begun = false,
      destroy = false,
      abandoned = false,
      released = false;
    const release = (connection, discard) => {
      if (!released) {
        released = true;
        connection.release(discard);
      }
    };
    try {
      // Do not start acquisition until bounded has accepted ownership. It can reject
      // before invoking this callback (pre-aborted signal or cancellation microtask).
      client = await bounded(
        (abort) =>
          Promise.resolve()
            .then(() => {
              if (abort.aborted)
                throw new AdapterError("AUTH_SESSION_CONNECT_TIMEOUT");
              return pool.connect();
            })
            .then((connection) => {
              acquired = connection;
              if (abandoned || abort.aborted) {
                release(connection, true);
                throw new AdapterError("AUTH_SESSION_CONNECT_TIMEOUT");
              }
              return connection;
            }),
        {
          signal,
          milliseconds: limits.connect,
          code: "AUTH_SESSION_CONNECT_TIMEOUT",
        },
      );
      const exec = async (text, params = []) => {
        try {
          return await bounded(() => client.query(text, params), {
            signal,
            milliseconds: limits.auth,
            code: "AUTH_SESSION_QUERY_TIMEOUT",
          });
        } catch (e) {
          destroy = true;
          throw e;
        }
      };
      await exec(sessionSql.begin);
      begun = true;
      await exec(sessionSql.timeout);
      const sent = await exec(sessionSql.sentinel, [
        databaseTarget.environmentId,
      ]);
      if (
        sent.rows.length !== 1 ||
        sent.rows[0].project_ref !== databaseTarget.projectRef ||
        sent.rows[0].environment_id !== databaseTarget.environmentId ||
        sent.rows[0].vercel_project_id !== databaseTarget.vercelProjectId
      )
        throw new AdapterError("AUTH_SESSION_TARGET_MISMATCH");
      const result = await query(exec);
      await exec(sessionSql.commit);
      begun = false;
      return result;
    } catch {
      abandoned = true;
      // Acquisition may have fulfilled while the bounded race rejected, before the
      // await assigned client. Late fulfillment above handles the opposite order.
      if (acquired && !client) release(acquired, true);
      if (client && begun)
        try {
          await bounded(() => client.query(sessionSql.rollback), {
            milliseconds: limits.rollback,
            code: "AUTH_SESSION_ROLLBACK_TIMEOUT",
          });
        } catch {
          destroy = true;
        }
      throw new AdapterError("AUTHORITATIVE_SESSION_UNAVAILABLE");
    } finally {
      if (client) release(client, destroy);
    }
  }
  const lookup = async ({ subject, sessionId, signal }) => {
    if (!uuid(subject) || !uuid(sessionId)) return false;
    return run(async (exec) => {
      await exec(sessionSql.claims, [
        subject,
        JSON.stringify({
          sub: subject,
          session_id: sessionId,
          role: "authenticated",
        }),
      ]);
      const r = await exec(sessionSql.active, [subject, sessionId]);
      return r.rows.length === 1 && r.rows[0].active === true;
    }, signal);
  };
  lookup.probe = async ({ signal } = {}) => {
    try {
      return {
        ready: await run(
          async (exec) =>
            (await exec(sessionSql.metadata)).rows[0]?.ready === true,
          signal,
        ),
      };
    } catch {
      return { ready: false };
    }
  };
  return lookup;
}
