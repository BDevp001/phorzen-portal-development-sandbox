// Pure additive synthetic-data plan. No network, credentials or automatic application.
import { execute, view, advanceLocalClock } from "../build/domain/service.js";
import { digest } from "../staging/config.mjs";
import { fingerprint } from "../staging/postgres-store.mjs";
import { databaseTarget } from "../staging-hosted/pg-provider.mjs";
export function buildDemoReviewPlan(base) {
  if (
    base?.revision !== 0 ||
    base?.payload?.version !== 1 ||
    base.payload.state?.revision !== 0 ||
    base.payload.bindings?.length !== 4 ||
    base.payload.state.settings.delivery !== "local-simulation"
  )
    throw Error("DEMO_BASE_REVIEW_REQUIRED");
  const original = structuredClone(base.payload),
    payload = structuredClone(original);
  let state = payload.state,
    n = 0,
    now = "2026-10-30T10:00:00.000Z";
  if (state.applications.some((a) => a.id.startsWith("demo-review-")))
    throw Error("DEMO_ALREADY_PRESENT");
  const run = (c) => {
    const out = execute(
      state,
      { key: `demo-review-20261031-${++n}`, ...c },
      { now: () => now, digest },
    );
    state = out.state;
    return out.result;
  };
  const C = "client-avery",
    S = "staff-maya",
    newVersions = [];
  function application(id, provider, payer, providerId) {
    state.applications.push({
      id,
      practiceId: "p1",
      provider,
      payer,
      providerId,
      payerId: `demo-review-payer-${payer.toLowerCase()}`,
      locationIds: ["synthetic-location-p1"],
      state: "Texas",
      status: "Pending",
      hold: false,
      conditionsMet: true,
    });
  }
  function requirement(id, title, appId) {
    state.requirements.push({
      id,
      practiceId: "p1",
      title,
      applicationIds: [appId],
      cycle: 1,
      taskId: `${id}-task`,
      requiredForSubmission: false,
      purpose: "supplement",
    });
    state.tasks.push({
      id: `${id}-task`,
      practiceId: "p1",
      requirementId: id,
      applicationId: appId,
      title: `Provide ${title}`,
      kind: "document",
      status: "open",
      ownerId: S,
    });
  }
  function document(id, decision) {
    const content = `SYNTHETIC DEMO REVIEW 20261031 ${id} — not a real credential or document`,
      r = run({
        actorId: C,
        type: "upload",
        requirementId: id,
        source: "portal",
        fileName: `synthetic-${id}.txt`,
        receivedAt: now,
        syntheticContent: content,
      });
    newVersions.push(r.versionId);
    if (decision)
      run({
        actorId: S,
        type: "review",
        requirementId: id,
        versionId: r.versionId,
        decision,
        ...(decision === "returned"
          ? {
              reason:
                "Demo · The example expiry date is missing. Upload an updated synthetic copy.",
            }
          : {}),
      });
    return r.versionId;
  }
  const av = state.applications.find((a) => a.id === "app-avery-united"),
    jo = state.applications.find((a) => a.id === "app-jordan-aetna");
  if (!av?.providerId || !jo?.providerId)
    throw Error("DEMO_PROVIDER_SCOPE_REQUIRED");
  application("demo-review-active", av.provider, "Cigna · Demo", av.providerId);
  application(
    "demo-review-future",
    jo.provider,
    "UnitedHealthcare · Demo",
    jo.providerId,
  );
  for (const id of ["active", "future"]) {
    const req = `demo-review-${id}-packet`;
    requirement(req, `Demo ${id} enrollment packet`, `demo-review-${id}`);
    state.requirements.find((r) => r.id === req).requiredForSubmission = true;
    document(req, "approved");
  }
  requirement(
    "demo-review-pending",
    "Demo supplemental address proof",
    "app-avery-united",
  );
  document("demo-review-pending");
  requirement(
    "demo-review-returned",
    "Demo coverage certificate update",
    "app-avery-united",
  );
  document("demo-review-returned", "returned");
  now = "2026-10-30T12:00:00.000Z";
  for (const id of ["active", "future"])
    run({
      actorId: S,
      type: "payer.submit",
      applicationId: `demo-review-${id}`,
      occurredAt: now,
      method: "portal",
      reference: `DEMO-NO-LIVE-SEND-${id}`,
    });
  now = "2026-10-31T12:00:00.000Z";
  for (const id of ["active", "future"])
    run({
      actorId: S,
      type: "payer.outcome",
      applicationId: `demo-review-${id}`,
      occurredAt: now,
      status: "Active in Network",
      basis: "phone",
      reference: `DEMO-FINAL-${id}`,
      externalEventId: `DEMO-EXAMPLE-OUTCOME-${id}`,
      summary: `Demo · Fictional ${id === "active" ? "active participation" : "future participation confirmation"} example. No payer was contacted.`,
      sourceSummary: "SYNTHETIC DEMO observation for UI review only",
      effectiveAt:
        id === "active"
          ? "2026-10-31T12:00:00.000Z"
          : "2026-11-15T12:00:00.000Z",
      finalConfirmation: true,
      writtenProofRequested: true,
      conditionsSatisfied: true,
      contradictoryHold: false,
    });
  run({
    actorId: S,
    type: "payer.followup.record",
    applicationId: "app-avery-united",
    occurredAt: now,
    channel: "phone",
    reference: "DEMO-UHC-REVIEW-01",
    externalEventId: "DEMO-UHC-EXAMPLE-CALL",
    summary:
      "Demo · UnitedHealthcare example: current W-9 is still needed; license review is complete. No payer was contacted.",
    sourceSummary: "SYNTHETIC demo case context",
    nextAction: "Demo · Review the current W-9 when received",
    nextFollowupAt: "2026-11-03T12:00:00.000Z",
  });
  for (const [suffix, actorId] of [
    ["team", C],
    ["client", S],
    ["resolved", C],
  ]) {
    const opened = run({
      actorId,
      type: "support.open",
      practiceId: "p1",
      applicationId: "app-avery-united",
      subject: `Demo · ${suffix === "resolved" ? "Resolved document question" : suffix === "team" ? "Question awaiting the team" : "Team response awaiting your reply"}`,
      text: "SYNTHETIC DEMO conversation for UI review. No external message was sent.",
    });
    if (suffix === "resolved")
      run({
        actorId: S,
        type: "support.resolve",
        threadId: opened.threadId,
        reason: "Demo · Example question answered.",
      });
  }
  state = advanceLocalClock(state, { now: () => now, digest }).state;
  payload.state = state;
  const objects = [];
  for (const versionId of newVersions) {
    const v = state.versions.find((v) => v.id === versionId),
      r = state.requirements.find((r) => r.id === v.requirementId),
      b = state.blobs.find((b) => b.id === v.blobId),
      binding = payload.bindings.find((x) => x.actorId === v.uploaderId),
      bytes = Buffer.from(b.content),
      hash = digest(`demo-review:${versionId}`),
      id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`,
      objectKey = `${databaseTarget.environmentId}/p1/${r.id}/${id}`,
      facts = {
        requirementId: r.id,
        bytes: bytes.length,
        digest: digest(bytes),
        contentType: "text/plain",
        synthetic: true,
        fileName: v.fileName,
        receivedAt: v.receivedAt,
      };
    b.digest = facts.digest;
    payload.uploads.push({
      id,
      subject: binding.subject,
      actorId: binding.actorId,
      key: `demo-review:${versionId}`,
      fingerprint: fingerprint(facts),
      ...facts,
      practiceId: "p1",
      taskId: r.taskId,
      bucket: "portal-staging-private",
      objectKey,
      createdAt: v.uploadedAt,
      state: "domain-finalized",
      versionId,
      bootstrap: true,
    });
    objects.push({
      objectKey,
      bytesBase64: bytes.toString("base64"),
      digest: facts.digest,
      contentType: "text/plain",
      bytes: bytes.length,
    });
  }
  // Existing users, bindings, original records and private object mappings must remain byte-equivalent.
  for (const key of [
    "identities",
    "practices",
    "applications",
    "requirements",
    "versions",
    "blobs",
    "tasks",
    "coverage",
    "events",
    "threads",
  ])
    for (const record of original.state[key]) {
      if (
        JSON.stringify(state[key].find((x) => x.id === record.id)) !==
        JSON.stringify(record)
      )
        throw Error("DEMO_EXISTING_RECORD_CHANGED:" + key);
    }
  if (
    JSON.stringify(payload.bindings) !== JSON.stringify(original.bindings) ||
    JSON.stringify(payload.uploads.slice(0, original.uploads.length)) !==
      JSON.stringify(original.uploads)
  )
    throw Error("DEMO_EXISTING_BINDING_OR_OBJECT_CHANGED");
  const client = view(state, C, "p1");
  try {
    view(state, "staff-noah", "p1");
    throw Error("DEMO_SCOPE_EXPANDED");
  } catch (e) {
    if (e.code !== "FORBIDDEN") throw e;
  }
  return {
    target: databaseTarget,
    dataClass: "synthetic-only",
    expectedRevision: base.revision,
    expectedPayload: original,
    payload,
    objects,
    automaticApply: false,
    summary: {
      applications: client.applications.length,
      requirements: client.requirements.length,
      documentStates: [...new Set(client.requirements.map((r) => r.status))],
      conversations: client.threads.map((t) => t.status),
      originalRecordsPreserved: true,
      bindingsUnchanged: true,
    },
  };
}
