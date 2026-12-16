import {
  execute,
  recover,
  view,
  resolveActionLink,
} from "../build/domain/service.js";
import { workspace } from "../build/presentation/workspace.js";
import { documentInteractions } from "../build/presentation/document-feedback.js";
import {
  fail,
  AdapterError,
  digest,
  assertStagingTransport,
} from "./config.mjs";
import { bounded, budgets } from "./bounded.mjs";

export const sql = Object.freeze({
  begin: "BEGIN",
  readBegin: "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  timeout: "SET LOCAL statement_timeout = '5000ms'",
  lockTimeout: "SET LOCAL lock_timeout = '2000ms'",
  sentinel:
    "SELECT project_ref, environment_id FROM portal_private.environment_sentinel WHERE environment_id = $1",
  read: "SELECT revision, payload FROM portal_private.runtime_snapshots WHERE environment_id = $1",
  lock: "SELECT revision, payload FROM portal_private.runtime_snapshots WHERE environment_id = $1 FOR UPDATE",
  write:
    "UPDATE portal_private.runtime_snapshots SET payload = $1::jsonb, revision = $2 WHERE environment_id = $3 AND revision = $4 RETURNING revision",
  commit: "COMMIT",
  rollback: "ROLLBACK",
});
const canonical = (value) =>
  Array.isArray(value)
    ? `[${value.map(canonical)}]`
    : value && typeof value === "object"
      ? `{${Object.keys(value)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
          .join(",")}}`
      : JSON.stringify(value);
export const fingerprint = (value) => digest(canonical(value));
function validateEnvelope(row) {
  const p = row?.payload;
  if (
    !p ||
    p.version !== 1 ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    p.state?.schemaVersion !== 1 ||
    p.state.settings?.delivery !== "local-simulation" ||
    p.state.settings?.taskDistribution !== false ||
    !Array.isArray(p.state.blobs) ||
    p.state.blobs.some((b) => b.synthetic !== true) ||
    !Array.isArray(p.bindings) ||
    !Array.isArray(p.uploads)
  )
    fail("STAGING_STATE_UNAVAILABLE");
  return structuredClone(p);
}
function bindingFor(envelope, principal) {
  const matches = envelope.bindings.filter(
    (b) => b.subject === principal.subject && b.enabled === true,
  );
  if (matches.length !== 1) fail("IDENTITY_BINDING_REQUIRED", 403);
  const b = matches[0],
    actor = envelope.state.identities.find((a) => a.id === b.actorId);
  if (
    !actor ||
    actor.role === "system" ||
    !Array.isArray(b.practiceIds) ||
    b.practiceIds.some((id) => typeof id !== "string")
  )
    fail("IDENTITY_BINDING_REQUIRED", 403);
  return { actor, practiceIds: new Set(b.practiceIds) };
}
export const requireTenant = (binding, id) => {
  if (typeof id !== "string" || !binding.practiceIds.has(id))
    fail("TENANT_SCOPE_DENIED", 403);
  return id;
};

/** node-postgres-compatible injected pool. No driver, credentials, schema creation,
 * network connection or automatic seed is constructed by this adapter.
 */
export class PostgresStore {
  constructor({
    config,
    pool,
    clock = { now: () => new Date().toISOString(), digest },
    deadlines,
  }) {
    assertStagingTransport(config, pool, "postgres");
    if (typeof pool.connect !== "function")
      fail("DATABASE_PROVIDER_UNCONFIGURED");
    this.config = config;
    this.pool = pool;
    this.clock = clock;
    this.limits = budgets(deadlines);
  }
  async transaction(principal, write, run) {
    // node-postgres does not accept an AbortSignal for connect(). If it resolves
    // after our deadline, discard that late client instead of leaking a slot.
    let abandoned = false;
    const pending = Promise.resolve().then(() => this.pool.connect());
    const client = await bounded(
      (signal) => {
        signal.addEventListener(
          "abort",
          () => {
            abandoned = true;
          },
          { once: true },
        );
        return pending.then((value) => {
          if (abandoned) {
            value.release(true);
            throw new AdapterError("DATABASE_CONNECT_TIMEOUT");
          }
          return value;
        });
      },
      { milliseconds: this.limits.connect, code: "DATABASE_CONNECT_TIMEOUT" },
    );
    let begun = false,
      commitAttempted = false,
      destroy = false;
    const query = async (text, params = [], rollback = false) => {
      try {
        return await bounded(() => client.query(text, params), {
          milliseconds: rollback ? this.limits.rollback : this.limits.query,
          code: rollback
            ? "DATABASE_ROLLBACK_TIMEOUT"
            : "DATABASE_QUERY_TIMEOUT",
        });
      } catch (error) {
        if (
          ["DATABASE_QUERY_TIMEOUT", "DATABASE_ROLLBACK_TIMEOUT"].includes(
            error?.code,
          )
        )
          destroy = true;
        throw error;
      }
    };
    try {
      await query(write ? sql.begin : sql.readBegin);
      begun = true;
      await query(sql.timeout);
      await query(sql.lockTimeout);
      const sent = await query(sql.sentinel, [this.config.environmentId]);
      if (
        sent.rowCount !== 1 ||
        sent.rows[0].project_ref !== this.config.projectRef ||
        sent.rows[0].environment_id !== this.config.environmentId
      )
        fail("DATABASE_SENTINEL_MISMATCH");
      const selected = await query(write ? sql.lock : sql.read, [
        this.config.environmentId,
      ]);
      if (selected.rowCount !== 1) fail("STAGING_STATE_UNAVAILABLE");
      // Lock/pool waits and object-provider I/O can outlive a revoked session.
      // Require the server-created principal callback again at this boundary.
      if (typeof principal?.revalidateSession !== "function")
        fail("VERIFIED_SESSION_REQUIRED", 401);
      await principal.revalidateSession();
      const row = selected.rows[0],
        envelope = validateEnvelope(row),
        binding = bindingFor(envelope, principal);
      const result = await run({ envelope, binding, clock: this.clock });
      if (write && result.changed) {
        const updated = await query(sql.write, [
          JSON.stringify(envelope),
          row.revision + 1,
          this.config.environmentId,
          row.revision,
        ]);
        if (updated.rowCount !== 1) fail("REVISION_CONFLICT", 409);
      }
      commitAttempted = true;
      await query(sql.commit);
      begun = false;
      return result.value;
    } catch (error) {
      if (begun) {
        try {
          await query(sql.rollback, [], true);
        } catch {
          destroy = true;
        }
      }
      if (commitAttempted) {
        destroy = true;
        throw new AdapterError("COMMIT_OUTCOME_UNCERTAIN");
      }
      if (error instanceof AdapterError || error?.name === "DomainError")
        throw error;
      throw new AdapterError("ATOMIC_SAVE_NOT_CONFIRMED");
    } finally {
      client.release(destroy);
    }
  }
  async read(
    principal,
    { kind, practiceId, screen, key, after, limit, threadId, linkId } = {},
  ) {
    return this.transaction(principal, false, ({ envelope, binding }) => {
      const s = envelope.state,
        actorId = binding.actor.id;
      const withApplicationIds = (data) => ({
        ...data,
        applications: data.applications.map((a) => {
          const source = s.applications.find((x) => x.id === a.id);
          return {
            ...a,
            ...(source?.providerId ? { providerId: source.providerId } : {}),
            ...(source?.payerId ? { payerId: source.payerId } : {}),
            ...(source?.planId ? { planId: source.planId } : {}),
          };
        }),
      });
      if (kind === "recovery") {
        if (!/^[A-Za-z0-9_.:-]{8,160}$/.test(key ?? ""))
          fail("INVALID_OPERATION_KEY", 400);
        const r = recover(s, actorId, key ?? "");
        if (r.result?.practiceId) requireTenant(binding, r.result.practiceId);
        return {
          value: { ...r, operation: { version: 1, actorId, key } },
          changed: false,
        };
      }
      const p = requireTenant(
        binding,
        practiceId ??
          [...binding.practiceIds].find((id) => {
            try {
              view(s, actorId, id);
              return true;
            } catch {
              return false;
            }
          }),
      );
      let value;
      if (kind === "session" || kind === "bootstrap") {
        value = {
          actor: {
            id: actorId,
            name: binding.actor.name,
            role: binding.actor.role,
          },
          mode: "synthetic-staging",
          practiceId: p,
        };
        if (kind === "bootstrap" && binding.actor.role === "client") {
          // One authorized snapshot and transaction for every existing client screen.
          // Only presentation data/actions are preloaded; every later operation still reauthorizes.
          const first = workspace(s, actorId, {
              practiceId: p,
              screen: "documents",
            }),
            profiles = {};
          for (const item of first.navigation) {
            const w =
              item.id === "documents"
                ? first
                : workspace(s, actorId, { practiceId: p, screen: item.id });
            profiles[item.id] = { screen: w.screen, actions: w.actions };
          }
          const validForMs = Math.max(
            0,
            Math.min(
              300000,
              (principal.sessionExpiresAt ?? 0) - Date.parse(this.clock.now()),
            ),
          );
          value.client = {
            contractVersion: 1,
            environment: {
              ...first.environment,
              mode: "synthetic-staging",
              local: false,
              realAuthentication: true,
            },
            authorizedPracticeChoices: first.authorizedPracticeChoices.filter(
              (x) => binding.practiceIds.has(x.id),
            ),
            navigation: first.navigation,
            data: withApplicationIds(first.data),
            profiles,
            validForMs,
          };
        }
      } else if (kind === "directory") {
        if (!["admin", "supervisor"].includes(binding.actor.role))
          fail("FORBIDDEN", 403);
        value = {
          staff: s.identities
            .filter(
              (i) =>
                i.role === "staff" &&
                envelope.bindings.some(
                  (b) =>
                    b.enabled &&
                    b.actorId === i.id &&
                    b.practiceIds.includes(p),
                ),
            )
            .map((i) => ({ id: i.id, name: i.name })),
        };
      } else if (kind === "workspace") {
        value = workspace(s, actorId, {
          practiceId: p,
          ...(screen ? { screen } : {}),
        });
        value.authorizedPracticeChoices =
          value.authorizedPracticeChoices.filter((x) =>
            binding.practiceIds.has(x.id),
          );
        value.environment = {
          ...value.environment,
          mode: "synthetic-staging",
          local: false,
          realAuthentication: true,
        };
        value.data = withApplicationIds(value.data);
      } else if (kind === "view") value = view(s, actorId, p);
      else if (kind === "feedback")
        value = documentInteractions(s, actorId, {
          practiceId: p,
          ...(after ? { after } : {}),
          ...(limit !== undefined ? { limit } : {}),
        });
      else if (kind === "action") {
        const thread = s.threads.find((x) => x.id === threadId);
        requireTenant(binding, thread?.practiceId);
        value = resolveActionLink(s, actorId, threadId, linkId);
      } else fail("UNKNOWN_ROUTE", 404);
      return { value, changed: false };
    });
  }
  async command(principal, input) {
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      typeof input.type !== "string"
    )
      fail("INVALID_COMMAND", 400);
    if (
      input.type === "upload" ||
      input.type?.startsWith("local.") ||
      input.type === "effect.run"
    )
      fail("COMMAND_REQUIRES_SEPARATE_STAGING_INTERFACE", 400);
    return this.transaction(principal, true, ({ envelope, binding, clock }) => {
      if (input.actorId !== undefined && input.actorId !== binding.actor.id)
        fail("ACTOR_OVERRIDE_DENIED", 403);
      const command = { ...input, actorId: binding.actor.id };
      const outcome = execute(envelope.state, command, clock);
      requireTenant(binding, outcome.result.practiceId);
      if (!outcome.replayed) envelope.state = outcome.state;
      return {
        changed: !outcome.replayed,
        value: {
          ok: true,
          result: outcome.result,
          replayed: outcome.replayed,
          operation: {
            version: 1,
            actorId: binding.actor.id,
            key: command.key,
          },
        },
      };
    });
  }
}
