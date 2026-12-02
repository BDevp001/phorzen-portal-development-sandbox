import { randomUUID } from "node:crypto";
import { authorize, view, execute, recover } from "../build/domain/service.js";
import { fail, assertStagingTransport, digest } from "./config.mjs";
import { fingerprint, requireTenant } from "./postgres-store.mjs";
import { bounded, budgets } from "./bounded.mjs";

const safeId = (id) => {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id ?? ""))
    fail("INVALID_STORAGE_CONTEXT", 400);
  return id;
};
function context(envelope, binding, requirementId) {
  const r = envelope.state.requirements.find((x) => x.id === requirementId);
  requireTenant(binding, r?.practiceId);
  authorize(envelope.state, binding.actor, r.practiceId, r.taskId);
  return r;
}
function activeIntent(intent) {
  if (["abandoning", "abandoned"].includes(intent.state))
    fail("UPLOAD_INTENT_ABANDONED", 409);
}
/** Stages immutable private synthetic objects. HEAD alone never emits receipt.
 * finalize joins verified canonical synthetic text bytes to one accepted domain
 * version/audit/receipt; real binary documents remain disabled.
 */
export class PrivateStorage {
  constructor({
    config,
    store,
    provider,
    bucket = "portal-staging-private",
    deadlines,
  }) {
    assertStagingTransport(config, provider, "storage");
    if (
      provider.private !== true ||
      !["createUpload", "head"].every((k) => typeof provider[k] === "function")
    )
      fail("PRIVATE_STORAGE_UNCONFIGURED");
    if (!/^[a-z0-9-]{3,80}$/.test(bucket)) fail("INVALID_PRIVATE_BUCKET");
    this.config = config;
    this.store = store;
    this.provider = provider;
    this.bucket = bucket;
    this.limits = budgets(deadlines);
  }
  async prepare(principal, input) {
    if (
      !input ||
      input.synthetic !== true ||
      !/^[A-Za-z0-9_.:-]{8,160}$/.test(input.key ?? "") ||
      !Number.isSafeInteger(input.bytes) ||
      input.bytes < 1 ||
      input.bytes > 10 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(input.digest ?? "") ||
      !["application/pdf", "image/png", "image/jpeg", "text/plain"].includes(
        input.contentType,
      )
    )
      fail("INVALID_UPLOAD_INTENT", 400);
    if (
      input.fileName !== undefined &&
      !/^synthetic-[a-zA-Z0-9_.-]+\.txt$/.test(input.fileName)
    )
      fail("SYNTHETIC_FILENAME_REQUIRED", 400);
    if (
      input.receivedAt !== undefined &&
      (!/^\d{4}-\d\d-\d\dT/.test(input.receivedAt) ||
        !Number.isFinite(Date.parse(input.receivedAt)))
    )
      fail("INVALID_RECEIPT_TIME", 400);
    const facts = {
      requirementId: input.requirementId,
      bytes: input.bytes,
      digest: input.digest,
      contentType: input.contentType,
      synthetic: true,
      ...(input.fileName ? { fileName: input.fileName } : {}),
      ...(input.receivedAt ? { receivedAt: input.receivedAt } : {}),
    };
    const fp = fingerprint(facts);
    const intent = await this.store.transaction(
      principal,
      true,
      ({ envelope, binding, clock }) => {
        const r = context(envelope, binding, input.requirementId);
        const prior = envelope.uploads.find(
          (x) => x.subject === principal.subject && x.key === input.key,
        );
        if (prior) {
          if (prior.fingerprint !== fp) fail("IDEMPOTENCY_CONFLICT", 409);
          activeIntent(prior);
          return { changed: false, value: structuredClone(prior) };
        }
        const id = randomUUID();
        const intent = {
          id,
          subject: principal.subject,
          actorId: binding.actor.id,
          key: input.key,
          fingerprint: fp,
          ...facts,
          practiceId: r.practiceId,
          taskId: r.taskId,
          bucket: this.bucket,
          objectKey: `${safeId(this.config.environmentId)}/${safeId(r.practiceId)}/${safeId(r.id)}/${id}`,
          createdAt: clock.now(),
          state: "pending",
        };
        envelope.uploads.push(intent);
        return { changed: true, value: structuredClone(intent) };
      },
    );
    // Revalidate current scope before issuing an external capability after save.
    const saved = await this.store.transaction(
      principal,
      false,
      ({ envelope, binding }) => {
        context(envelope, binding, intent.requirementId);
        const saved = envelope.uploads.find(
          (x) => x.id === intent.id && x.subject === principal.subject,
        );
        if (!saved) fail("UPLOAD_INTENT_UNAVAILABLE");
        activeIntent(saved);
        return { changed: false, value: structuredClone(saved) };
      },
    );
    const terminal = ["object-verified", "domain-finalized"].includes(
      saved.state,
    );
    const capability = terminal
      ? null
      : await bounded(
          (signal) =>
            this.provider.createUpload({
              bucket: this.bucket,
              objectKey: saved.objectKey,
              expiresIn: 120,
              overwrite: false,
              bytes: saved.bytes,
              contentType: saved.contentType,
              signal,
              ...(this.provider.uploadMode === "application-mediated"
                ? { principal, intentId: saved.id }
                : {}),
            }),
          {
            milliseconds: this.limits.storage,
            code: "STORAGE_CAPABILITY_TIMEOUT",
          },
        );
    if (capability) {
      if (
        capability.projectRef !== this.config.projectRef ||
        capability.objectKey !== saved.objectKey ||
        capability.bucket !== this.bucket ||
        capability.private !== true ||
        capability.expiresIn !== 120 ||
        capability.overwrite !== false
      )
        fail("INVALID_STORAGE_CAPABILITY");
      let url;
      try {
        url = new URL(capability.url);
      } catch {
        fail("INVALID_STORAGE_CAPABILITY");
      }
      if (capability.mode === "application-mediated") {
        if (
          this.provider.uploadMode !== "application-mediated" ||
          url.origin !== this.config.origin ||
          url.username ||
          url.password ||
          url.hash ||
          url.search ||
          url.pathname !== `/api/storage/upload/${saved.id}` ||
          Object.keys(capability.headers ?? {}).join(",") !==
            "X-Portal-Upload-Capability" ||
          !/^[a-f0-9]{64}$/.test(
            capability.headers["X-Portal-Upload-Capability"],
          )
        )
          fail("INVALID_STORAGE_CAPABILITY");
      } else if (
        capability.mode !== undefined ||
        url.origin !== this.config.supabaseOrigin ||
        url.username ||
        url.password ||
        url.hash ||
        url.pathname !==
          `/storage/v1/object/upload/sign/${this.bucket}/${saved.objectKey}`
      )
        fail("INVALID_STORAGE_CAPABILITY");
    } else if (!terminal) fail("INVALID_STORAGE_CAPABILITY");
    // Provider I/O is outside DB locks. Re-check against a fresh committed
    // snapshot after it completes, so revoked scope never receives the grant.
    return this.store.transaction(principal, false, ({ envelope, binding }) => {
      context(envelope, binding, saved.requirementId);
      const current = envelope.uploads.find(
        (x) => x.id === saved.id && x.subject === principal.subject,
      );
      if (!current || current.fingerprint !== saved.fingerprint)
        fail("UPLOAD_INTENT_UNAVAILABLE");
      activeIntent(current);
      if (current.versionId)
        return {
          changed: false,
          value: {
            intentId: saved.id,
            state: "domain-finalized",
            documentReceived: true,
            domainFinalization: "complete",
            versionId: current.versionId,
          },
        };
      if (current.state === "object-verified")
        return {
          changed: false,
          value: {
            intentId: saved.id,
            state: "object-verified",
            documentReceived: false,
            domainFinalization: "not-enabled",
          },
        };
      return {
        changed: false,
        value: {
          intentId: saved.id,
          state: "pending",
          documentReceived: false,
          upload: {
            url: capability.url,
            expiresIn: 120,
            overwrite: false,
            ...(capability.mode === "application-mediated"
              ? { mode: capability.mode, headers: capability.headers }
              : {}),
          },
        },
      };
    });
  }
  async verify(principal, { intentId }) {
    const saved = await this.store.transaction(
      principal,
      false,
      ({ envelope, binding }) => {
        const intent = envelope.uploads.find(
          (x) => x.id === intentId && x.subject === principal.subject,
        );
        if (!intent) fail("UPLOAD_INTENT_UNAVAILABLE", 404);
        activeIntent(intent);
        context(envelope, binding, intent.requirementId);
        return { changed: false, value: structuredClone(intent) };
      },
    );
    const head = await bounded(
      (signal) =>
        this.provider.head({
          bucket: this.bucket,
          objectKey: saved.objectKey,
          signal,
        }),
      { milliseconds: this.limits.storage, code: "STORAGE_VERIFY_TIMEOUT" },
    );
    if (
      !head ||
      head.private !== true ||
      head.projectRef !== this.config.projectRef ||
      head.bucket !== this.bucket ||
      head.objectKey !== saved.objectKey ||
      head.bytes !== saved.bytes ||
      head.digest !== saved.digest ||
      head.contentType !== saved.contentType ||
      head.validation !== "accepted"
    )
      fail("OBJECT_NOT_VERIFIED", 409);
    return this.store.transaction(
      principal,
      true,
      ({ envelope, binding, clock }) => {
        context(envelope, binding, saved.requirementId);
        const intent = envelope.uploads.find(
          (x) => x.id === saved.id && x.subject === principal.subject,
        );
        if (!intent || intent.fingerprint !== saved.fingerprint)
          fail("UPLOAD_INTENT_UNAVAILABLE");
        activeIntent(intent);
        const changed = !["object-verified", "domain-finalized"].includes(
          intent.state,
        );
        if (changed) {
          intent.state = "object-verified";
          intent.verifiedAt = clock.now();
        }
        if (intent.versionId)
          return {
            changed: false,
            value: {
              intentId: intent.id,
              state: "domain-finalized",
              documentReceived: true,
              domainFinalization: "complete",
              versionId: intent.versionId,
            },
          };
        return {
          changed,
          value: {
            intentId: intent.id,
            state: "object-verified",
            documentReceived: false,
            domainFinalization: "not-enabled",
          },
        };
      },
    );
  }
  async abandon(principal, { intentId }) {
    if (typeof this.provider.remove !== "function")
      fail("STORAGE_DELETE_UNCONFIGURED", 503);
    const marked = await this.store.transaction(
      principal,
      true,
      ({ envelope, binding, clock }) => {
        const intent = envelope.uploads.find(
          (x) =>
            x.id === intentId &&
            x.subject === principal.subject &&
            x.actorId === binding.actor.id,
        );
        if (!intent) fail("UPLOAD_INTENT_UNAVAILABLE", 404);
        requireTenant(binding, intent.practiceId);
        context(envelope, binding, intent.requirementId);
        if (intent.versionId || intent.state === "domain-finalized")
          fail("UPLOAD_ALREADY_FINALIZED", 409);
        if (intent.state === "abandoned")
          return {
            changed: false,
            value: {
              id: intent.id,
              objectKey: intent.objectKey,
              state: "abandoned",
            },
          };
        if (
          !["pending", "object-verified", "abandoning"].includes(intent.state)
        )
          fail("UPLOAD_INTENT_UNAVAILABLE", 409);
        if (intent.state !== "abandoning") {
          intent.state = "abandoning";
          intent.abandonRequestedAt = clock.now();
          delete intent.uploadTicket;
        }
        return {
          changed: true,
          value: {
            id: intent.id,
            objectKey: intent.objectKey,
            state: intent.state,
          },
        };
      },
    );
    if (marked.state === "abandoned")
      return {
        ok: true,
        intentId: marked.id,
        state: "abandoned",
        documentReceived: false,
      };
    await bounded(
      (signal) =>
        this.provider.remove({
          bucket: this.bucket,
          objectKey: marked.objectKey,
          signal,
        }),
      { milliseconds: this.limits.storage, code: "STORAGE_DELETE_UNCONFIRMED" },
    );
    return this.store.transaction(
      principal,
      true,
      ({ envelope, binding, clock }) => {
        const intent = envelope.uploads.find(
          (x) =>
            x.id === marked.id &&
            x.subject === principal.subject &&
            x.actorId === binding.actor.id,
        );
        if (!intent) fail("UPLOAD_INTENT_UNAVAILABLE", 404);
        requireTenant(binding, intent.practiceId);
        context(envelope, binding, intent.requirementId);
        if (intent.versionId || intent.state === "domain-finalized")
          fail("UPLOAD_ALREADY_FINALIZED", 409);
        if (intent.state === "abandoned")
          return {
            changed: false,
            value: {
              ok: true,
              intentId: intent.id,
              state: "abandoned",
              documentReceived: false,
            },
          };
        if (intent.state !== "abandoning")
          fail("UPLOAD_INTENT_UNAVAILABLE", 409);
        intent.state = "abandoned";
        intent.abandonedAt = clock.now();
        return {
          changed: true,
          value: {
            ok: true,
            intentId: intent.id,
            state: "abandoned",
            documentReceived: false,
          },
        };
      },
    );
  }
  async finalize(principal, { intentId }) {
    if (typeof this.provider.read !== "function")
      fail("BINARY_READ_PROVIDER_UNCONFIGURED");
    const saved = await this.store.transaction(
      principal,
      false,
      ({ envelope, binding }) => {
        const intent = envelope.uploads.find(
          (x) =>
            x.id === intentId &&
            x.subject === principal.subject &&
            x.actorId === binding.actor.id,
        );
        if (!intent) fail("UPLOAD_INTENT_UNAVAILABLE", 404);
        activeIntent(intent);
        requireTenant(binding, intent.practiceId);
        if (intent.versionId) {
          const r = recover(envelope.state, binding.actor.id, intent.key);
          if (
            r.state !== "confirmed" ||
            r.result?.versionId !== intent.versionId
          )
            fail("UPLOAD_RECOVERY_UNCERTAIN");
          return {
            changed: false,
            value: { intent: structuredClone(intent), recovered: r },
          };
        }
        context(envelope, binding, intent.requirementId);
        return { changed: false, value: { intent: structuredClone(intent) } };
      },
    );
    const intent = saved.intent;
    if (saved.recovered)
      return {
        ok: true,
        result: saved.recovered.result,
        replayed: true,
        operation: { version: 1, actorId: intent.actorId, key: intent.key },
      };
    if (
      !intent.fileName ||
      !intent.receivedAt ||
      intent.contentType !== "text/plain" ||
      intent.bytes > 20000
    )
      fail("SYNTHETIC_TEXT_FINALIZATION_ONLY", 415);
    await this.verify(principal, { intentId });
    const raw = await bounded(
      (signal) =>
        this.provider.read({
          bucket: this.bucket,
          objectKey: intent.objectKey,
          signal,
        }),
      { milliseconds: this.limits.storage, code: "STORAGE_READ_TIMEOUT" },
    );
    if (!(raw instanceof Uint8Array) || raw.byteLength !== intent.bytes)
      fail("OBJECT_BYTES_MISMATCH", 409);
    const bytes = Buffer.from(raw),
      content = bytes.toString("utf8");
    if (
      digest(bytes) !== intent.digest ||
      !Buffer.from(content).equals(bytes) ||
      content !== content.trim() ||
      !content.startsWith("SYNTHETIC")
    )
      fail("SYNTHETIC_BYTES_NOT_CANONICAL", 415);
    return this.store.transaction(
      principal,
      true,
      ({ envelope, binding, clock }) => {
        const current = envelope.uploads.find(
          (x) =>
            x.id === intent.id &&
            x.subject === principal.subject &&
            x.actorId === binding.actor.id,
        );
        if (!current || current.fingerprint !== intent.fingerprint)
          fail("UPLOAD_INTENT_UNAVAILABLE");
        activeIntent(current);
        requireTenant(binding, current.practiceId);
        const existing = current.versionId
          ? recover(envelope.state, binding.actor.id, current.key)
          : null;
        if (existing?.state === "confirmed")
          return {
            changed: false,
            value: {
              ok: true,
              result: existing.result,
              replayed: true,
              operation: {
                version: 1,
                actorId: binding.actor.id,
                key: current.key,
              },
            },
          };
        context(envelope, binding, current.requirementId);
        const outcome = execute(
          envelope.state,
          {
            type: "upload",
            key: current.key,
            actorId: binding.actor.id,
            requirementId: current.requirementId,
            fileName: current.fileName,
            receivedAt: current.receivedAt,
            source: binding.actor.role === "client" ? "portal" : "email",
            syntheticContent: content,
          },
          clock,
        );
        envelope.state = outcome.state;
        current.state = "domain-finalized";
        current.versionId = outcome.result.versionId;
        return {
          changed: true,
          value: {
            ok: true,
            result: outcome.result,
            replayed: outcome.replayed,
            operation: {
              version: 1,
              actorId: binding.actor.id,
              key: current.key,
            },
          },
        };
      },
    );
  }
  async download(principal, { versionId }) {
    if (typeof this.provider.read !== "function")
      fail("BINARY_READ_PROVIDER_UNCONFIGURED");
    const authorizeVersion = ({ envelope, binding }) => {
      const intent = envelope.uploads.find((x) => x.versionId === versionId);
      if (intent) activeIntent(intent);
      requireTenant(binding, intent?.practiceId);
      const data = view(envelope.state, binding.actor.id, intent.practiceId);
      if (
        !data.requirements.some((r) =>
          r.versions.some((v) => v.id === versionId),
        )
      )
        fail("FORBIDDEN", 403);
      return { changed: false, value: structuredClone(intent) };
    };
    const intent = await this.store.transaction(
      principal,
      false,
      authorizeVersion,
    );
    const bytes = await bounded(
      (signal) =>
        this.provider.read({
          bucket: this.bucket,
          objectKey: intent.objectKey,
          signal,
        }),
      { milliseconds: this.limits.storage, code: "STORAGE_READ_TIMEOUT" },
    );
    if (
      !(bytes instanceof Uint8Array) ||
      bytes.byteLength !== intent.bytes ||
      digest(bytes) !== intent.digest
    )
      fail("OBJECT_BYTES_MISMATCH", 409);
    await this.store.transaction(principal, false, authorizeVersion);
    return {
      bytes,
      fileName: intent.fileName,
      contentType: intent.contentType,
    };
  }
}
