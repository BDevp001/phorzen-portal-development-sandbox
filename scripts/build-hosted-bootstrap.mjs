// Pure operator-plan builder. Never imported by the deployed entrypoint; it has
// no network, filesystem write, credential, SQL execution or user-creation path.
import { syntheticOperationsSeed } from "../build/domain/operations-seed.js";
import { digest, AdapterError } from "../staging/config.mjs";
import { fingerprint } from "../staging/postgres-store.mjs";
import { databaseTarget } from "../staging-hosted/pg-provider.mjs";
const roles = [
  ["client", "client-avery", ["p1"]],
  ["staff", "staff-maya", ["p1"]],
  ["noah", "staff-noah", ["p1", "p2"]],
  ["admin", "admin-robin", ["p1", "p2"]],
];
const uuid = (x) =>
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
    x ?? "",
  );
export function buildHostedBootstrap(subjects) {
  if (
    !subjects ||
    Object.keys(subjects).sort().join(",") !== "admin,client,noah,staff" ||
    roles.some(([role]) => !uuid(subjects[role])) ||
    new Set(Object.values(subjects).map((v) => v.toLowerCase())).size !== 4
  )
    throw new AdapterError("FOUR_VERIFIED_SYNTHETIC_SUBJECTS_REQUIRED");
  const state = syntheticOperationsSeed(),
    bindings = roles.map(([role, actorId, practiceIds]) => ({
      subject: subjects[role].toLowerCase(),
      actorId,
      practiceIds,
      enabled: true,
    })),
    uploads = [],
    objects = [];
  for (const version of state.versions) {
    const blob = state.blobs.find((b) => b.id === version.blobId),
      requirement = state.requirements.find(
        (r) => r.id === version.requirementId,
      ),
      binding = bindings.find((b) => b.actorId === version.uploaderId);
    if (
      !blob?.synthetic ||
      !blob.content.startsWith("SYNTHETIC") ||
      blob.content !== blob.content.trim() ||
      !requirement ||
      !binding
    )
      throw new AdapterError("UNSUPPORTED_SYNTHETIC_BOOTSTRAP_VERSION");
    const bytes = Buffer.from(blob.content, "utf8");
    if (bytes.length > 20000)
      throw new AdapterError("SYNTHETIC_BOOTSTRAP_OBJECT_TOO_LARGE");
    const hash = digest("bootstrap:" + version.id),
      id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`,
      objectKey = `${databaseTarget.environmentId}/${requirement.practiceId}/${requirement.id}/${id}`;
    const facts = {
      requirementId: requirement.id,
      bytes: bytes.length,
      digest: digest(bytes),
      contentType: "text/plain",
      synthetic: true,
      fileName: version.fileName,
      receivedAt: version.receivedAt,
    };
    blob.digest = facts.digest;
    uploads.push({
      id,
      subject: binding.subject,
      actorId: binding.actorId,
      key: "bootstrap:" + version.id,
      fingerprint: fingerprint(facts),
      ...facts,
      practiceId: requirement.practiceId,
      taskId: requirement.taskId,
      bucket: "portal-staging-private",
      objectKey,
      createdAt: version.uploadedAt,
      state: "domain-finalized",
      versionId: version.id,
      bootstrap: true,
    });
    objects.push({
      bucket: "portal-staging-private",
      objectKey,
      contentType: "text/plain",
      bytesBase64: bytes.toString("base64"),
      digest: facts.digest,
      overwrite: false,
    });
  }
  return {
    target: { ...databaseTarget },
    dataClass: "synthetic-only",
    requiresEmptySnapshot: true,
    requiresCloudApproval: true,
    automaticApply: false,
    payload: { version: 1, state, bindings, uploads },
    objects,
  };
}
