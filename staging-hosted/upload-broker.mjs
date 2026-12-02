import { randomBytes, timingSafeEqual } from "node:crypto";
import { AdapterError, digest } from "../staging/config.mjs";
import { authorize } from "../build/domain/service.js";
import { requireTenant } from "../staging/postgres-store.mjs";
import { bounded, budgets } from "../staging/bounded.mjs";
import { responseBytes } from "./http.mjs";
const fail = (code, status = 403) => {
  throw new AdapterError(code, status);
};
export function createUploadBroker({ config, store, objects, deadlines }) {
  const limits = budgets(deadlines);
  if (
    typeof objects.put !== "function" ||
    objects.private !== true ||
    objects.projectRef !== config.projectRef
  )
    fail("UPLOAD_TRANSPORT_UNCONFIGURED", 503);
  function context(envelope, binding, principal, intentId) {
    const intent = envelope.uploads.find(
      (i) =>
        i.id === intentId &&
        i.subject === principal.subject &&
        i.actorId === binding.actor.id,
    );
    if (!intent) fail("UPLOAD_INTENT_UNAVAILABLE", 404);
    requireTenant(binding, intent.practiceId);
    if (["abandoning", "abandoned"].includes(intent.state))
      fail("UPLOAD_INTENT_ABANDONED", 409);
    const requirement = envelope.state.requirements.find(
      (r) =>
        r.id === intent.requirementId && r.practiceId === intent.practiceId,
    );
    if (!requirement) fail("UPLOAD_SCOPE_CHANGED");
    authorize(
      envelope.state,
      binding.actor,
      intent.practiceId,
      requirement.taskId,
    );
    if (
      intent.contentType !== "text/plain" ||
      intent.bytes < 1 ||
      intent.bytes > 20000
    )
      fail("SYNTHETIC_TEXT_UPLOAD_ONLY", 415);
    return intent;
  }
  async function issue({
    principal,
    intentId,
    bucket,
    objectKey,
    expiresIn,
    overwrite,
    bytes,
    contentType,
  }) {
    if (!principal || expiresIn !== 120 || overwrite !== false)
      fail("INVALID_UPLOAD_CAPABILITY_REQUEST", 400);
    const token = randomBytes(32).toString("hex"),
      hash = digest(token);
    await store.transaction(principal, true, ({ envelope, binding, clock }) => {
      const intent = context(envelope, binding, principal, intentId);
      if (
        intent.bucket !== bucket ||
        intent.objectKey !== objectKey ||
        intent.bytes !== bytes ||
        intent.contentType !== contentType
      )
        fail("UPLOAD_FACTS_CHANGED");
      const issued = Date.parse(clock.now());
      if (!Number.isFinite(issued)) fail("UPLOAD_CLOCK_UNAVAILABLE", 503);
      intent.uploadTicket = {
        version: 1,
        hash,
        sessionId: principal.sessionId,
        issuedAt: new Date(issued).toISOString(),
        expiresAt: new Date(issued + 120000).toISOString(),
      };
      return { changed: true, value: null };
    });
    return {
      projectRef: config.projectRef,
      private: true,
      bucket,
      objectKey,
      expiresIn: 120,
      overwrite: false,
      mode: "application-mediated",
      url: `${config.origin}/api/storage/upload/${intentId}`,
      headers: { "X-Portal-Upload-Capability": token },
    };
  }
  async function receive(principal, request, { intentId }) {
    const token = request.headers.get("x-portal-upload-capability");
    if (!/^[a-f0-9]{64}$/.test(token ?? "")) fail("UPLOAD_CAPABILITY_REQUIRED");
    if (request.headers.get("content-type") !== "text/plain")
      fail("SYNTHETIC_TEXT_UPLOAD_ONLY", 415);
    const fingerprint = digest(token);
    const checked = ({ envelope, binding, clock }) => {
      const intent = context(envelope, binding, principal, intentId),
        ticket = intent.uploadTicket,
        now = Date.parse(clock.now());
      if (
        !ticket ||
        ticket.version !== 1 ||
        ticket.sessionId !== principal.sessionId ||
        !/^[a-f0-9]{64}$/.test(ticket.hash) ||
        !timingSafeEqual(Buffer.from(ticket.hash), Buffer.from(fingerprint)) ||
        !Number.isFinite(now) ||
        now < Date.parse(ticket.issuedAt) ||
        now >= Date.parse(ticket.expiresAt) ||
        Date.parse(ticket.expiresAt) - Date.parse(ticket.issuedAt) !== 120000
      )
        fail("UPLOAD_CAPABILITY_EXPIRED_OR_REVOKED");
      return intent;
    };
    const saved = await store.transaction(principal, false, (x) => ({
      changed: false,
      value: structuredClone(checked(x)),
    }));
    let bytes;
    try {
      bytes = await responseBytes(new Response(request.body), 20000, {
        signal: request.signal,
        milliseconds: limits.storage,
      });
    } catch (e) {
      if (e?.code === "PROVIDER_RESPONSE_TOO_LARGE")
        fail("UPLOAD_TOO_LARGE", 413);
      throw e;
    }
    if (bytes.byteLength !== saved.bytes || digest(bytes) !== saved.digest)
      fail("UPLOAD_BYTES_MISMATCH", 409);
    // Recheck after body I/O, before the first external object mutation.
    await store.transaction(principal, false, (x) => {
      checked(x);
      return { changed: false, value: null };
    });
    const uploaded = await bounded(
      (signal) =>
        objects.put({
          bucket: saved.bucket,
          objectKey: saved.objectKey,
          bytes,
          expectedDigest: saved.digest,
          signal,
        }),
      {
        milliseconds: limits.storage,
        signal: request.signal,
        code: "PRIVATE_UPLOAD_UNCONFIRMED",
      },
    );
    if (uploaded?.stored !== true || uploaded.digest !== saved.digest)
      fail("PRIVATE_UPLOAD_UNCONFIRMED", 503);
    try {
      return await store.transaction(principal, true, (x) => {
        const intent = checked(x),
          changed = !["object-verified", "domain-finalized"].includes(
            intent.state,
          );
        if (changed) {
          intent.state = "object-verified";
          intent.verifiedAt = x.clock.now();
        }
        return {
          changed,
          value: {
            ok: true,
            intentId: intent.id,
            objectStored: true,
            documentReceived: false,
            approval: false,
            replayed: !changed || uploaded.replayed === true,
          },
        };
      });
    } catch (error) {
      // An abandon may win after the pre-write scope check. In that race, remove
      // the just-written private object so a revoked upload cannot leave an orphan.
      try {
        const state = await store.transaction(
          principal,
          false,
          ({ envelope, binding }) => {
            const i = envelope.uploads.find(
              (row) =>
                row.id === intentId &&
                row.subject === principal.subject &&
                row.actorId === binding.actor.id,
            );
            return { changed: false, value: i?.state };
          },
        );
        if (["abandoning", "abandoned"].includes(state))
          await objects.remove({
            bucket: saved.bucket,
            objectKey: saved.objectKey,
          });
      } catch {}
      throw error;
    }
  }
  const storage = {
    ...objects,
    uploadMode: "application-mediated",
    createUpload: issue,
    async probe({ signal } = {}) {
      const result = await objects.probe({ signal });
      return {
        ready: result.bucketVerified === true,
        productionReady: false,
        syntheticOnly: true,
        uploadCapabilitySeconds: 120,
      };
    },
  };
  return { storage, receive };
}
