import { AdapterError, digest } from "../staging/config.mjs";
import { databaseTarget } from "./pg-provider.mjs";
import {
  assertServiceTarget,
  serviceHttp,
  responseJson,
  responseBytes,
  rejectResponse,
} from "./http.mjs";
const bucket = "portal-staging-private",
  limit = 20000;
const fail = (code, status = 503) => {
  throw new AdapterError(code, status);
};
function keyPath(objectKey) {
  if (
    typeof objectKey !== "string" ||
    !/^portal-v2-sandbox\/[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_-]{1,100}\/[0-9a-f-]{36}(?:\/[0-9a-f-]{36})?$/i.test(
      objectKey,
    )
  )
    fail("INVALID_PRIVATE_OBJECT_PATH", 400);
  return objectKey.split("/").map(encodeURIComponent).join("/");
}
function canonical(bytes) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength < 1 ||
    bytes.byteLength > limit
  )
    fail("SYNTHETIC_OBJECT_REQUIRED", 415);
  const value = Buffer.from(bytes),
    text = value.toString("utf8");
  if (
    !Buffer.from(text).equals(value) ||
    text !== text.trim() ||
    !text.startsWith("SYNTHETIC")
  )
    fail("SYNTHETIC_OBJECT_REQUIRED", 415);
  return value;
}
export function createSupabaseObjects({
  projectRef,
  serverKey,
  fetchImpl,
  milliseconds,
}) {
  assertServiceTarget(projectRef);
  if (
    !new RegExp("^sb_" + "secret_[A-Za-z0-9_-]{16,200}$").test(serverKey ?? "")
  )
    fail("SERVER_ONLY_STORAGE_KEY_REQUIRED");
  const http = serviceHttp({ key: serverKey, fetchImpl, milliseconds });
  async function privateBucket(signal) {
    const r = await http("/storage/v1/bucket/" + bucket, { signal });
    if (r.status !== 200) rejectResponse(r, "PRIVATE_BUCKET_UNAVAILABLE");
    const b = await responseJson(r, { signal, milliseconds });
    if (
      b.id !== bucket ||
      b.public !== false ||
      b.file_size_limit !== limit ||
      !Array.isArray(b.allowed_mime_types) ||
      b.allowed_mime_types.length !== 1 ||
      b.allowed_mime_types[0] !== "text/plain"
    )
      fail("PRIVATE_BUCKET_POLICY_MISMATCH");
  }
  async function read({ bucket: requested = bucket, objectKey, signal }) {
    if (requested !== bucket) fail("INVALID_PRIVATE_BUCKET", 400);
    const path = keyPath(objectKey);
    await privateBucket(signal);
    const r = await http(
      "/storage/v1/object/authenticated/" + bucket + "/" + path,
      { signal },
    );
    if (r.status !== 200)
      rejectResponse(
        r,
        "PRIVATE_OBJECT_UNAVAILABLE",
        r.status === 404 ? 404 : 503,
      );
    if (r.headers.get("content-type")?.split(";")[0] !== "text/plain")
      rejectResponse(r, "PRIVATE_OBJECT_TYPE_MISMATCH");
    return new Uint8Array(
      canonical(await responseBytes(r, limit, { signal, milliseconds })),
    );
  }
  return {
    kind: "storage",
    projectRef: databaseTarget.projectRef,
    private: true,
    read,
    async head(input) {
      const bytes = await read(input);
      return {
        projectRef: databaseTarget.projectRef,
        private: true,
        bucket,
        objectKey: input.objectKey,
        bytes: bytes.byteLength,
        digest: digest(bytes),
        contentType: "text/plain",
        validation: "accepted",
      };
    },
    async put({
      bucket: requested = bucket,
      objectKey,
      bytes,
      expectedDigest,
      signal,
    }) {
      if (requested !== bucket) fail("INVALID_PRIVATE_BUCKET", 400);
      const path = keyPath(objectKey),
        body = canonical(bytes);
      if (digest(body) !== expectedDigest)
        fail("PRIVATE_OBJECT_DIGEST_MISMATCH", 409);
      await privateBucket(signal);
      const r = await http("/storage/v1/object/" + bucket + "/" + path, {
        method: "POST",
        body,
        contentType: "text/plain",
        extraHeaders: { "x-upsert": "false", "Cache-Control": "no-store" },
        signal,
      });
      if (r.status === 409) {
        r.body?.cancel().catch(() => {});
        const prior = await read({ objectKey, signal });
        if (digest(prior) !== expectedDigest)
          fail("IMMUTABLE_OBJECT_CONFLICT", 409);
        return { stored: true, replayed: true, digest: expectedDigest };
      }
      if (![200, 201].includes(r.status))
        rejectResponse(r, "PRIVATE_UPLOAD_UNCONFIRMED");
      r.body?.cancel().catch(() => {});
      const saved = await read({ objectKey, signal });
      if (digest(saved) !== expectedDigest)
        fail("PRIVATE_OBJECT_DIGEST_MISMATCH", 409);
      return { stored: true, replayed: false, digest: expectedDigest };
    },
    async remove({ bucket: requested = bucket, objectKey, signal }) {
      if (requested !== bucket) fail("INVALID_PRIVATE_BUCKET", 400);
      const path = keyPath(objectKey);
      await privateBucket(signal);
      const r = await http("/storage/v1/object/" + bucket, {
        method: "DELETE",
        body: JSON.stringify({ prefixes: [path] }),
        signal,
      });
      if (r.status !== 200 && r.status !== 204)
        rejectResponse(r, "PRIVATE_OBJECT_DELETE_UNCONFIRMED");
      r.body?.cancel().catch(() => {});
      return { removed: true };
    },
    // Native signed-upload URLs last two hours. Never mislabel one as 120 seconds.
    async createUpload() {
      fail("SERVER_UPLOAD_MEDIATION_REQUIRED");
    },
    async probe({ signal } = {}) {
      try {
        await privateBucket(signal);
        return {
          ready: false,
          bucketVerified: true,
          code: "SERVER_UPLOAD_MEDIATION_REQUIRED",
          productionReady: false,
        };
      } catch {
        return {
          ready: false,
          bucketVerified: false,
          code: "PRIVATE_STORAGE_UNVERIFIED",
          productionReady: false,
        };
      }
    },
  };
}
