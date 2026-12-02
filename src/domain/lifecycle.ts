import {
  DomainError,
  type State,
  type Application,
  type Command,
  type Event,
  type Identity,
  type Runtime,
  type Requirement,
  type Task,
} from "./model.js";
import {
  emptyPayerState,
  type PayerOutcome,
  type PayerState,
  type SentVersion,
  type Followup,
  type ApplicationScope,
  type OutcomeSourceFacts,
} from "./lifecycle-model.js";
import { instant, staffCreditDay } from "./time.js";

export interface LifecycleContext {
  authorize(
    s: State,
    actor: Identity,
    practiceId: string,
    taskId?: string,
    staffOnly?: boolean,
  ): void;
  readiness(
    s: State,
    applicationId: string,
  ): { ready: boolean; blockers: string[]; approved: number; total: number };
  event(
    s: State,
    rt: Runtime,
    actor: Identity,
    pId: string,
    type: string,
    summary: string,
    extra?: Partial<Event>,
  ): Event;
  nextId(s: State, prefix: string): string;
  requestNotice(
    s: State,
    rt: Runtime,
    r: Requirement,
    kind: "request" | "reminder",
    actionIdentity?: string,
  ): void;
}
function fail(code: string, message: string): never {
  throw new DomainError(code, message);
}
function str(c: Command, key: string, max = 1500) {
  const value = c[key];
  if (typeof value !== "string" || !value.trim() || value.length > max)
    fail("INVALID_INPUT", `${key} is required (max ${max}).`);
  return value.trim();
}
function opt(c: Command, key: string, max = 1500) {
  return c[key] === undefined || c[key] === null || c[key] === ""
    ? undefined
    : str(c, key, max);
}
function bool(c: Command, key: string) {
  if (typeof c[key] !== "boolean")
    fail("INVALID_INPUT", `${key} must be explicitly confirmed true or false.`);
  return c[key] as boolean;
}
function at(c: Command, rt: Runtime) {
  const value = instant(c.occurredAt, "occurredAt");
  if (Date.parse(value) > Date.parse(rt.now()))
    fail("INVALID_TIME", "Actual payer work cannot be in the future.");
  return value;
}
function application(s: State, id: string) {
  return (
    s.applications.find((a) => a.id === id) ??
    fail("NOT_FOUND", "Application not found.")
  );
}
function owner(s: State, pId: string) {
  return (
    s.practices.find((p) => p.id === pId)?.ownerId ??
    fail("NOT_FOUND", "Practice not found.")
  );
}
function store(s: State) {
  return (s.payer ??= emptyPayerState());
}
function scope(app: Application): ApplicationScope {
  return {
    applicationId: app.id,
    state: app.state,
    ...(app.providerId ? { providerId: app.providerId } : {}),
    ...(app.payerId ? { payerId: app.payerId } : {}),
    ...(app.planId ? { planId: app.planId } : {}),
    ...(app.locationIds ? { locationIds: [...app.locationIds] } : {}),
  };
}
function sameScope(app: Application, outcome: PayerOutcome) {
  return JSON.stringify(scope(app)) === JSON.stringify(outcome.scope);
}
function optionalFlag(c: Command, key: string): boolean | null {
  if (c[key] === undefined || c[key] === null) return null;
  if (typeof c[key] !== "boolean")
    fail("INVALID_INPUT", `${key} must be boolean when supplied.`);
  return c[key] as boolean;
}
export function currentPayerOutcome(s: State, applicationId: string) {
  return s.payer?.outcomes
    .filter((o) => o.applicationId === applicationId)
    .sort(
      (a, b) =>
        b.occurredAt.localeCompare(a.occurredAt) ||
        b.recordedAt.localeCompare(a.recordedAt) ||
        b.id.localeCompare(a.id, undefined, { numeric: true }),
    )[0];
}
export function currentWrittenProofVersion(s: State, requirementId: string) {
  const r = s.requirements.find((r) => r.id === requirementId);
  if (!r || r.purpose !== "written-proof" || r.applicationIds.length !== 1)
    return undefined;
  const app = s.applications.find((a) => a.id === r.applicationIds[0]);
  if (!app) return undefined;
  const outcome = currentPayerOutcome(s, app.id);
  if (
    !outcome ||
    outcome.status !== "Active in Network" ||
    outcome.proofRequirementId !== r.id ||
    outcome.writtenProofPending ||
    !sameScope(app, outcome) ||
    (r.proofOutcomeId && r.proofOutcomeId !== outcome.id)
  )
    return undefined;
  const links =
    s.payer?.evidence.filter(
      (e) =>
        e.outcomeId === outcome.id &&
        e.applicationId === app.id &&
        e.matchedEffectiveAt === outcome.effectiveAt &&
        JSON.stringify(e.matchedScope) === JSON.stringify(outcome.scope),
    ) ?? [];
  for (const e of [...links].reverse()) {
    const v = s.versions.find(
      (v) => v.id === e.versionId && v.status === "approved" && v.valid,
    );
    if (v) return v;
  }
  return undefined;
}
export function approvedEvidence(
  s: State,
  app: Application,
  versionId: string,
): SentVersion {
  const version =
    s.versions.find((v) => v.id === versionId) ??
    fail("INVALID_EVIDENCE", "Document version not found.");
  const requirement = s.requirements.find(
    (r) => r.id === version.requirementId,
  );
  if (
    !requirement ||
    requirement.practiceId !== app.practiceId ||
    !requirement.applicationIds.includes(app.id) ||
    version.status !== "approved" ||
    !version.valid ||
    !version.reviewedAt ||
    !version.reviewerId
  )
    fail(
      "INVALID_EVIDENCE",
      "Use valid reviewed evidence in this exact application’s scope.",
    );
  const blob =
    s.blobs.find((b) => b.id === version.blobId) ??
    fail("INVALID_EVIDENCE", "Persisted evidence bytes are missing.");
  return {
    versionId: version.id,
    requirementId: requirement.id,
    blobId: blob.id,
    digest: blob.digest,
    approvedBy: version.reviewerId,
    approvedAt: version.reviewedAt,
    applicationId: app.id,
  };
}
function gateOutstanding(
  s: State,
  b: { requirementId: string; stage: string; status: string },
) {
  if (b.status !== "open") return false;
  if (b.stage === "supplemental-response") return true;
  return !s.versions.some(
    (v) =>
      v.requirementId === b.requirementId && v.status === "approved" && v.valid,
  );
}
function proof(s: State, c: Command, app: Application) {
  const reference = opt(c, "reference", 200),
    versionId = opt(c, "versionId", 100);
  const proofSnapshot = versionId
    ? approvedEvidence(s, app, versionId)
    : undefined;
  if (!reference && !versionId)
    fail(
      "PROOF_REQUIRED",
      "A tracking/reference or approved scoped document is required. Unsupported notes remain internal discrepancies.",
    );
  return { reference, versionId, proofSnapshot };
}
function safeProof(p: {
  reference?: string | undefined;
  versionId?: string | undefined;
  proofSnapshot?: SentVersion | undefined;
}) {
  return {
    ...(p.reference ? { reference: p.reference } : {}),
    ...(p.versionId ? { versionId: p.versionId } : {}),
    ...(p.proofSnapshot
      ? { proofSnapshot: structuredClone(p.proofSnapshot) }
      : {}),
  };
}
function identity(
  rt: Runtime,
  appId: string,
  occurredAt: string,
  reference?: string,
  versionId?: string,
  channel?: string,
) {
  return rt.digest(
    JSON.stringify({
      applicationId: appId,
      occurredAt,
      reference: reference ?? null,
      versionId: versionId ?? null,
      channel: channel ?? null,
    }),
  );
}
function finishTask(s: State, id: string, actorId: string, when: string) {
  const task = s.tasks.find((t) => t.id === id);
  if (task?.status === "open") {
    task.status = "complete";
    task.completedBy = actorId;
    task.completedAt = when;
  }
}
function workTask(
  s: State,
  ctx: LifecycleContext,
  app: Application,
  kind: Task["kind"],
  title: string,
) {
  const existing = s.tasks.find(
    (t) => t.applicationId === app.id && t.kind === kind && t.status === "open",
  );
  if (existing) return existing;
  const task: Task = {
    id: ctx.nextId(s, "task"),
    practiceId: app.practiceId,
    applicationId: app.id,
    kind,
    title,
    status: "open",
    ownerId: owner(s, app.practiceId),
  };
  s.tasks.push(task);
  return task;
}
function ensureProofRequest(
  s: State,
  ctx: LifecycleContext,
  app: Application,
  outcome: PayerOutcome,
) {
  let r = s.requirements.find(
    (r) =>
      r.purpose === "written-proof" &&
      r.applicationIds.length === 1 &&
      r.applicationIds[0] === app.id,
  );
  // Receipt temporarily changes the same task to review. A corrected final date
  // must reuse that real pending work, not manufacture a second proof task.
  const currentTaskId = r?.taskId;
  const currentTask = currentTaskId
    ? s.tasks.find((t) => t.id === currentTaskId && t.status === "open")
    : undefined;
  const task =
    currentTask ??
    workTask(
      s,
      ctx,
      app,
      "written-proof",
      "Obtain matching written payer confirmation",
    );
  outcome.taskId = task.id;
  if (!r) {
    r = {
      id: ctx.nextId(s, "req-proof"),
      practiceId: app.practiceId,
      title: `Written confirmation · ${app.provider} · ${app.payer}`,
      applicationIds: [app.id],
      cycle: 1,
      taskId: task.id,
      purpose: "written-proof",
      requiredForSubmission: false,
    };
    s.requirements.push(r);
    task.requirementId = r.id;
  } else if (r.taskId !== task.id) {
    r.cycle++;
    r.taskId = task.id;
  }
  task.requirementId = r.id;
  task.sourceOutcomeId = outcome.id;
  r.proofOutcomeId = outcome.id;
  delete r.linkedEvidenceVersionId;
  outcome.proofRequirementId = r.id;
}
function outcomeNotice(
  s: State,
  rt: Runtime,
  ctx: LifecycleContext,
  app: Application,
  outcome: PayerOutcome,
) {
  const key = `payer-outcome:${outcome.id}`;
  if (s.notices.some((n) => n.key === key)) return;
  const id = ctx.nextId(s, "notice");
  s.notices.push({
    id,
    practiceId: app.practiceId,
    applicationId: app.id,
    cycle: 0,
    kind: "outcome",
    channels: ["in-app", "email"],
    state: "simulated",
    at: rt.now(),
    key,
  });
  s.effects.push({
    id: ctx.nextId(s, "job"),
    practiceId: app.practiceId,
    noticeId: id,
    stage: "service-notice",
    environment: "local-v2",
    state: "pending",
    attempts: 0,
    createdAt: rt.now(),
  });
}
function recordContact(
  s: State,
  c: Command,
  rt: Runtime,
  actor: Identity,
  ctx: LifecycleContext,
  app: Application,
  p: PayerState,
  fromOutcome = false,
): Followup {
  const when = at(c, rt),
    channel = str(c, "channel", 30);
  if (!["phone", "email", "portal", "mail"].includes(channel))
    fail("INVALID_INPUT", "Choose an actual payer contact channel.");
  const evidence = proof(s, c, app),
    sourceSummary = str(c, "sourceSummary", 300),
    externalEventId = str(c, "externalEventId", 160);
  const summary =
    opt(c, "summary", 300) ??
    (channel === "phone" && evidence.reference
      ? "Payer call completed with a tracking or case reference."
      : fail("INVALID_INPUT", "Record the specific payer update."));
  if (
    /^(?:no response|left (?:a )?message|unsuccessful(?: attempt)?)\.?$/i.test(
      summary,
    )
  )
    fail(
      "VAGUE_OUTCOME",
      "A vague attempt is not a completed payer follow-up.",
    );
  const ident = identity(
    rt,
    app.id,
    when,
    evidence.reference,
    evidence.versionId,
    channel,
  );
  const nextAction = str(c, "nextAction", 300),
    nextFollowupAt =
      c.nextFollowupAt === undefined
        ? undefined
        : instant(c.nextFollowupAt, "nextFollowupAt");
  const internalNote = opt(c, "internalNote", 2000);
  const existing = p.followups.find(
    (f) =>
      f.applicationId === app.id &&
      (f.externalEventId === externalEventId || f.identity === ident),
  );
  if (existing) {
    if (!fromOutcome && c.taskId !== undefined && existing.taskId !== c.taskId)
      fail(
        "SOURCE_EVENT_CONFLICT",
        "This interaction already belongs to a different recorded task occurrence.",
      );
    if (
      existing.identity !== ident ||
      (!fromOutcome &&
        (existing.summary !== summary ||
          existing.sourceSummary !== sourceSummary ||
          existing.nextAction !== nextAction ||
          existing.nextFollowupAt !== nextFollowupAt ||
          existing.internalNote !== internalNote))
    )
      fail(
        "SOURCE_EVENT_CONFLICT",
        "This source interaction already has different recorded facts. Activity correction authority is not inferred.",
      );
    return existing;
  }
  if (nextFollowupAt && Date.parse(nextFollowupAt) < Date.parse(when))
    fail(
      "INVALID_TIME",
      "Next follow-up cannot precede this actual interaction.",
    );
  const latest = p.followups
    .filter((f) => f.applicationId === app.id)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
  const historicalOnly = !!latest && when < latest.occurredAt;
  if (historicalOnly && !fromOutcome && c.taskId !== undefined)
    fail(
      "TASK_OCCURRENCE_MISMATCH",
      "A late historical interaction cannot complete the current urgent task.",
    );
  const task = !historicalOnly
    ? !fromOutcome && c.taskId !== undefined
      ? (s.tasks.find(
          (t) =>
            t.id === c.taskId &&
            t.applicationId === app.id &&
            t.kind === "followup" &&
            t.status === "open",
        ) ?? fail("TASK_REQUIRED", "Use the exact pending follow-up task."))
      : workTask(s, ctx, app, "followup", "Continue payer follow-up")
    : undefined;
  const record: Followup = {
    id: ctx.nextId(s, "followup"),
    applicationId: app.id,
    practiceId: app.practiceId,
    actorId: actor.id,
    externalEventId,
    identity: ident,
    occurredAt: when,
    recordedAt: rt.now(),
    channel,
    summary,
    sourceSummary,
    nextAction,
    historicalOnly,
    ...safeProof(evidence),
    ...(task ? { taskId: task.id } : {}),
    ...(nextFollowupAt ? { nextFollowupAt } : {}),
    ...(internalNote ? { internalNote } : {}),
  };
  p.followups.push(record);
  // Complete this occurrence. A future occurrence is created once only if an actual
  // configured/supplied date exists; no scheduling interval is invented here.
  if (task) {
    finishTask(s, task.id, actor.id, when);
    if (nextFollowupAt) {
      const next = workTask(s, ctx, app, "followup", nextAction);
      next.dueAt = nextFollowupAt;
    }
  }
  ctx.event(s, rt, actor, app.practiceId, "payer.followup-completed", summary, {
    applicationId: app.id,
    occurredAt: when,
    credit: "followup",
    clientDetails: `An actual ${channel} payer interaction was recorded${evidence.reference ? " with a payer reference" : ""}.`,
    details: {
      followupId: record.id,
      sourceSummary,
      nextAction,
      nextFollowupAt: nextFollowupAt ?? null,
      internalNote: internalNote ?? null,
      historicalOnly,
      staffCreditDay: staffCreditDay(when),
    },
    ...(evidence.reference ? { reference: evidence.reference } : {}),
  });
  return record;
}

export function executePayer(
  s: State,
  c: Command,
  rt: Runtime,
  actor: Identity,
  ctx: LifecycleContext,
): Record<string, unknown> {
  const allowed = [
    "payer.submit",
    "payer.followup.record",
    "payer.document-request",
    "payer.supplemental-send",
    "payer.outcome",
    "payer.status",
    "payer.attach-confirmation",
  ];
  if (!allowed.includes(c.type))
    fail(
      "COMMAND_DISABLED",
      "This command is not enabled in the local V2 slice.",
    );
  const app = application(s, str(c, "applicationId", 100));
  const taskId = ["payer.followup.record", "payer.supplemental-send"].includes(
    c.type,
  )
    ? opt(c, "taskId", 100)
    : undefined;
  if (taskId) {
    const kind =
      c.type === "payer.followup.record" ? "followup" : "supplemental";
    const task = s.tasks.find(
      (t) =>
        t.id === taskId &&
        t.practiceId === app.practiceId &&
        t.applicationId === app.id &&
        t.kind === kind &&
        t.status === "open",
    );
    if (!task)
      fail(
        "FORBIDDEN",
        "The authorized pending task does not match this payer action and application.",
      );
    if (kind === "supplemental" && task.blockerId !== c.blockerId)
      fail(
        "FORBIDDEN",
        "The response task does not match this exact payer request.",
      );
  }
  ctx.authorize(s, actor, app.practiceId, taskId, true);
  if (app.pause)
    fail("WORK_PAUSED", "Future work on this application is paused.");
  const p = store(s);
  switch (c.type) {
    case "payer.submit": {
      const prior = p.submissions.find((x) => x.applicationId === app.id);
      if (prior)
        return {
          practiceId: app.practiceId,
          submissionId: prior.id,
          state: "already-recorded",
        };
      if (app.status !== "Pending" || app.submittedAt)
        fail(
          "LEGACY_CONTEXT_REQUIRED",
          "Do not infer a first-ever submission from missing local history. Keep the legacy history unchanged.",
        );
      const ready = ctx.readiness(s, app.id);
      if (!ready.ready)
        fail(
          "PREREQUISITES_REQUIRED",
          `Submission prerequisites: ${ready.blockers.join(", ")}`,
        );
      const when = at(c, rt),
        method = str(c, "method", 30);
      if (!["portal", "email", "phone", "mail"].includes(method))
        fail("INVALID_INPUT", "Actual send method required.");
      const evidence = proof(s, c, app);
      const sentVersions = s.requirements
        .filter(
          (r) =>
            r.applicationIds.includes(app.id) &&
            r.requiredForSubmission !== false,
        )
        .map((r) => {
          const v =
            s.versions
              .filter(
                (v) =>
                  v.requirementId === r.id &&
                  v.status === "approved" &&
                  v.valid,
              )
              .sort(
                (a, b) =>
                  (b.contextOrder ?? b.number) - (a.contextOrder ?? a.number),
              )[0] ??
            fail(
              "PREREQUISITES_REQUIRED",
              "Required reviewed version is missing.",
            );
          return approvedEvidence(s, app, v.id);
        });
      if (sentVersions.some((v) => Date.parse(v.approvedAt) > Date.parse(when)))
        fail(
          "SEND_PRECEDES_REVIEW",
          "The selected sent versions were not reviewed at the actual send instant. Do not fabricate historic sent evidence.",
        );
      const record = {
        id: ctx.nextId(s, "submission"),
        applicationId: app.id,
        practiceId: app.practiceId,
        actorId: actor.id,
        occurredAt: when,
        recordedAt: rt.now(),
        method,
        sentVersions,
        ...safeProof(evidence),
      };
      p.submissions.push(record);
      app.submittedAt = when;
      app.status = "Application Submitted";
      workTask(s, ctx, app, "followup", "Obtain next actual payer update");
      ctx.event(
        s,
        rt,
        actor,
        app.practiceId,
        "payer.submitted",
        "Application sent to the payer.",
        {
          applicationId: app.id,
          occurredAt: when,
          credit: "submission",
          clientDetails: `Actual ${method} submission recorded.`,
          details: {
            submissionId: record.id,
            sentVersions,
            method,
            staffCreditDay: staffCreditDay(when),
          },
          ...(evidence.reference ? { reference: evidence.reference } : {}),
        },
      );
      return {
        practiceId: app.practiceId,
        submissionId: record.id,
        state: app.status,
      };
    }
    case "payer.followup.record": {
      const followup = recordContact(s, c, rt, actor, ctx, app, p);
      return {
        practiceId: app.practiceId,
        followupId: followup.id,
        ...(taskId ? { taskId } : {}),
        state: "completed",
      };
    }
    case "payer.document-request": {
      const requestId = str(c, "requestId", 160),
        title = str(c, "title", 160),
        reason = str(c, "reason", 500),
        blocking = c.blocking === undefined ? false : bool(c, "blocking"),
        stage = str(c, "stage", 40);
      if (
        !["submission", "supplemental-response", "activation"].includes(stage)
      )
        fail("INVALID_INPUT", "Unknown affected stage.");
      if (
        stage === "submission" &&
        (app.submittedAt ||
          p.submissions.some((x) => x.applicationId === app.id))
      )
        fail(
          "INVALID_STAGE",
          "Initial submission already occurred. Scope the new request to its actual response or activation step.",
        );
      const dueAt =
        c.dueAt === undefined ? undefined : instant(c.dueAt, "dueAt");
      const prior = p.blockers.find(
        (b) => b.applicationId === app.id && b.requestId === requestId,
      );
      if (prior) {
        if (
          prior.title !== title ||
          prior.reason !== reason ||
          prior.blocking !== blocking ||
          prior.stage !== stage ||
          prior.dueAt !== dueAt
        )
          fail(
            "SOURCE_EVENT_CONFLICT",
            "An existing request has different scope/deadline. No silent rewrite.",
          );
        return {
          practiceId: app.practiceId,
          blockerId: prior.id,
          requirementId: prior.requirementId,
          state: prior.status,
        };
      }
      const taskId = ctx.nextId(s, "task"),
        r: Requirement = {
          id: ctx.nextId(s, "req-extra"),
          practiceId: app.practiceId,
          title,
          applicationIds: [app.id],
          cycle: 1,
          taskId,
          purpose: "supplement",
          requiredForSubmission: blocking && stage === "submission",
        };
      s.requirements.push(r);
      s.tasks.push({
        id: taskId,
        practiceId: app.practiceId,
        applicationId: app.id,
        requirementId: r.id,
        title: `Provide ${title}`,
        kind: "document",
        status: "open",
        ownerId: owner(s, app.practiceId),
        ...(dueAt ? { dueAt } : {}),
      });
      const blocker = {
        id: ctx.nextId(s, "blocker"),
        applicationId: app.id,
        practiceId: app.practiceId,
        requestId,
        title,
        reason,
        requirementId: r.id,
        stage: stage as "submission" | "supplemental-response" | "activation",
        blocking,
        status: "open" as const,
        ...(dueAt ? { dueAt } : {}),
      };
      p.blockers.push(blocker);
      ctx.requestNotice(s, rt, r, "request", `payer:${requestId}`);
      ctx.event(
        s,
        rt,
        actor,
        app.practiceId,
        "payer.document-requested",
        `${title} requested for this application.`,
        {
          applicationId: app.id,
          requirementId: r.id,
          reference: requestId,
          clientDetails: blocking
            ? `This request affects only the ${stage.replaceAll("-", " ")} step for this application.`
            : "This additional request does not block initial submission.",
          details: {
            blockerId: blocker.id,
            reason,
            blocking,
            stage,
            dueAt: dueAt ?? null,
          },
        },
      );
      return {
        practiceId: app.practiceId,
        blockerId: blocker.id,
        requirementId: r.id,
        taskId,
        state: "requested",
      };
    }
    case "payer.supplemental-send": {
      const b =
        p.blockers.find(
          (b) =>
            b.id === str(c, "blockerId", 100) && b.applicationId === app.id,
        ) ?? fail("NOT_FOUND", "Scoped payer request not found.");
      if (b.stage !== "supplemental-response")
        fail(
          "INVALID_STAGE",
          "This request is a prerequisite gate, not a supplemental-send occurrence.",
        );
      const prior = p.supplementalSends.find((x) => x.blockerId === b.id);
      if (prior)
        return { practiceId: app.practiceId, sendId: prior.id, state: "sent" };
      if (!p.submissions.some((x) => x.applicationId === app.id))
        fail(
          "SUBMISSION_CONTEXT_REQUIRED",
          "Record a verified actual initial submission first; legacy context is not inferred.",
        );
      const version =
        s.versions
          .filter(
            (v) =>
              v.requirementId === b.requirementId &&
              v.status === "approved" &&
              v.valid,
          )
          .sort(
            (a, b) =>
              (b.contextOrder ?? b.number) - (a.contextOrder ?? a.number),
          )[0] ??
        fail(
          "REVIEW_REQUIRED",
          "The requested response document needs normal exact-version review.",
        );
      const when = at(c, rt),
        reference = str(c, "reference", 200),
        method = str(c, "method", 30);
      if (!["portal", "email", "phone", "mail"].includes(method))
        fail("INVALID_INPUT", "Actual response send method required.");
      const sentVersions = [approvedEvidence(s, app, version.id)];
      if (sentVersions.some((v) => Date.parse(v.approvedAt) > Date.parse(when)))
        fail(
          "SEND_PRECEDES_REVIEW",
          "The response version must be reviewed before its actual send instant.",
        );
      const record = {
        id: ctx.nextId(s, "supplement"),
        applicationId: app.id,
        blockerId: b.id,
        actorId: actor.id,
        occurredAt: when,
        recordedAt: rt.now(),
        method,
        reference,
        sentVersions,
      };
      p.supplementalSends.push(record);
      b.status = "resolved";
      b.sentAt = when;
      b.sentReference = reference;
      b.sentVersions = sentVersions;
      if (b.sendTaskId) {
        const task = s.tasks.find(
          (t) =>
            t.id === b.sendTaskId &&
            t.practiceId === app.practiceId &&
            t.applicationId === app.id &&
            t.requirementId === b.requirementId &&
            t.blockerId === b.id &&
            t.kind === "supplemental",
        );
        if (!task || (taskId && taskId !== task.id))
          fail(
            "TASK_CONTEXT_REQUIRED",
            "The current supplemental response task does not match the request.",
          );
        finishTask(s, task.id, actor.id, when);
      } else if (taskId)
        fail(
          "TASK_CONTEXT_REQUIRED",
          "The request has no verified current response task.",
        );
      workTask(s, ctx, app, "followup", "Follow up the supplemental response");
      ctx.event(
        s,
        rt,
        actor,
        app.practiceId,
        "payer.supplemental-sent",
        "Reviewed additional documents sent to the payer.",
        {
          applicationId: app.id,
          occurredAt: when,
          reference,
          details: { sendId: record.id, blockerId: b.id, method, sentVersions },
          clientDetails:
            "Recorded as a supplemental response. The original submission date and count are preserved.",
        },
      );
      return {
        practiceId: app.practiceId,
        sendId: record.id,
        ...(taskId ? { taskId } : {}),
        state: "sent",
      };
    }
    case "payer.status": {
      const status = str(c, "status", 50);
      if (
        ![
          "In Review",
          "Committee Review",
          "Dependent On",
          "Panel Closed",
        ].includes(status)
      )
        fail(
          "INVALID_TRANSITION",
          "Use the outcome command for approval, denial or final confirmation.",
        );
      if (
        currentPayerOutcome(s, app.id) ||
        [
          "Approved",
          "Denied",
          "Rejected",
          "Active",
          "Effective",
          "Active in Network",
        ].includes(app.status)
      )
        fail(
          "FINAL_PROTECTED",
          "A recorded payer decision cannot be reversed through a routine status control.",
        );
      const when = at(c, rt),
        evidence = proof(s, c, app);
      const sourceSummary = str(c, "sourceSummary", 300);
      const ident = identity(
        rt,
        app.id,
        when,
        evidence.reference,
        evidence.versionId,
      );
      const prior = p.statusUpdates?.find(
        (x) => x.applicationId === app.id && x.identity === ident,
      );
      if (prior) {
        if (prior.status !== status || prior.sourceSummary !== sourceSummary)
          fail(
            "SOURCE_EVENT_CONFLICT",
            "The same payer status event has conflicting recorded facts.",
          );
        return {
          practiceId: app.practiceId,
          statusUpdateId: prior.id,
          state: app.status,
          recordedStatus: prior.status,
          historicalOnly: prior.historicalOnly,
        };
      }
      const sameInstantStatuses =
        p.statusUpdates?.filter(
          (x) => x.applicationId === app.id && x.occurredAt === when,
        ) ?? [];
      const sameInstantEvents = s.events.filter(
        (e) =>
          e.applicationId === app.id &&
          e.type === "payer.status-recorded" &&
          e.occurredAt === when,
      );
      if (
        sameInstantStatuses.some((x) => x.status !== status) ||
        sameInstantEvents.some(
          (e) =>
            typeof e.details.status === "string" && e.details.status !== status,
        )
      )
        fail(
          "STATUS_ORDER_CONFLICT",
          "Conflicting payer status observations share an actual instant; neither entry order nor historical placement chooses a winner.",
        );
      const latest = s.events
        .filter(
          (e) =>
            e.applicationId === app.id &&
            [
              "payer.status-recorded",
              "payer.submitted",
              "payer.outcome-recorded",
              "payer.activated",
            ].includes(e.type),
        )
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
      if (latest?.occurredAt === when && app.status !== status)
        fail(
          "STATUS_ORDER_CONFLICT",
          "Conflicting payer statuses have the same actual instant. Entry order does not decide which is current.",
        );
      const historicalOnly = !!latest && when < latest.occurredAt;
      const record = {
        id: ctx.nextId(s, "status-update"),
        applicationId: app.id,
        practiceId: app.practiceId,
        actorId: actor.id,
        status,
        occurredAt: when,
        recordedAt: rt.now(),
        sourceSummary,
        identity: ident,
        historicalOnly,
        ...safeProof(evidence),
      };
      (p.statusUpdates ??= []).push(record);
      const previousStatus = app.status;
      if (!historicalOnly) app.status = status;
      ctx.event(
        s,
        rt,
        actor,
        app.practiceId,
        "payer.status-recorded",
        `${historicalOnly ? "Historical payer status recorded" : "Payer status"}: ${status}.`,
        {
          applicationId: app.id,
          occurredAt: when,
          clientDetails: historicalOnly
            ? "This earlier actual observation is retained in history; a newer current status is preserved."
            : "Recorded from a proof-supported payer update for this application.",
          details: {
            statusUpdateId: record.id,
            status,
            historicalOnly,
            previousCurrentStatus: previousStatus,
            sourceSummary,
            ...safeProof(evidence),
          },
          ...(evidence.reference ? { reference: evidence.reference } : {}),
        },
      );
      return {
        practiceId: app.practiceId,
        statusUpdateId: record.id,
        state: app.status,
        recordedStatus: status,
        historicalOnly,
      };
    }
    case "payer.outcome": {
      const when = at(c, rt),
        status = str(c, "status", 50);
      if (
        status !== "Approved" &&
        status !== "Denied" &&
        status !== "Active in Network"
      )
        fail("INVALID_TRANSITION", "Unsupported outcome.");
      const inputProof = {
          reference: opt(c, "reference", 200),
          versionId: opt(c, "versionId", 100),
        },
        basis = str(c, "basis", 30),
        externalEventId = str(c, "externalEventId", 160),
        summary = str(c, "summary", 300),
        sourceSummary = str(c, "sourceSummary", 300);
      if (basis !== "phone" && basis !== "document")
        fail("INVALID_INPUT", "Choose phone or document proof basis.");
      const effectiveAt =
        status === "Active in Network"
          ? instant(c.effectiveAt, "effectiveAt")
          : undefined;
      const facts: OutcomeSourceFacts = {
        status,
        basis,
        occurredAt: when,
        scope: scope(app),
        reference: inputProof.reference ?? null,
        versionId: inputProof.versionId ?? null,
        effectiveAt: effectiveAt ?? null,
        summary,
        sourceSummary,
        reason: opt(c, "reason", 500) ?? null,
        conditionsSatisfied: optionalFlag(c, "conditionsSatisfied"),
        contradictoryHold: optionalFlag(c, "contradictoryHold"),
        finalConfirmation: optionalFlag(c, "finalConfirmation"),
        writtenProofRequested: optionalFlag(c, "writtenProofRequested"),
        adminApprovalReason: opt(c, "adminApprovalReason", 500) ?? null,
      };
      const ident = identity(
        rt,
        app.id,
        when,
        inputProof.reference,
        inputProof.versionId,
      );
      const prior = p.outcomes.find(
        (o) =>
          o.applicationId === app.id &&
          (o.externalEventId === externalEventId || o.identity === ident),
      );
      if (prior) {
        if (
          prior.identity !== ident ||
          prior.status !== status ||
          prior.effectiveAt !== effectiveAt ||
          prior.summary !== summary ||
          prior.sourceSummary !== sourceSummary ||
          prior.basis !== basis ||
          (prior.reason ?? null) !== facts.reason ||
          (status === "Active in Network" &&
            (prior.conditionsSatisfied !== facts.conditionsSatisfied ||
              prior.contradictoryHold !== facts.contradictoryHold))
        )
          fail(
            "SOURCE_EVENT_CONFLICT",
            "This payer event already has conflicting source, proof or safety facts.",
          );
        if (!prior.sourceFacts)
          fail(
            "SOURCE_EVENT_CONTEXT_REQUIRED",
            "This older outcome lacks complete source facts for cross-key duplicate confirmation; history is not reconstructed.",
          );
        if (JSON.stringify(prior.sourceFacts) !== JSON.stringify(facts))
          fail(
            "SOURCE_EVENT_CONFLICT",
            "This payer event already has conflicting source, proof or safety facts.",
          );
        return {
          practiceId: app.practiceId,
          outcomeId: prior.id,
          state: app.status,
        };
      }
      const evidence = proof(s, c, app);
      if (basis === "phone" && !evidence.reference)
        fail(
          "PROOF_REQUIRED",
          "Final phone proof requires an actual payer tracking/case reference.",
        );
      if (basis === "document" && !evidence.versionId)
        fail(
          "PROOF_REQUIRED",
          "Document basis requires a reviewed scoped version.",
        );
      const current = currentPayerOutcome(s, app.id),
        isLatest = !current || when >= current.occurredAt;
      const priorStatus = current?.status ?? app.status;
      const wouldDeactivate =
        !!current?.activatedAt &&
        status === "Active in Network" &&
        (Date.parse(effectiveAt!) > Date.parse(rt.now()) ||
          c.conditionsSatisfied !== true ||
          c.contradictoryHold === true);
      const reversal =
        isLatest &&
        (([
          "Denied",
          "Rejected",
          "Active in Network",
          "Effective",
          "Active",
        ].includes(priorStatus) &&
          priorStatus !== status) ||
          (priorStatus === "Approved" && status === "Denied") ||
          wouldDeactivate);
      if (reversal && actor.role !== "admin")
        fail(
          "ADMIN_APPROVAL_REQUIRED",
          "Admin approval is required to reverse a prior final outcome.",
        );
      const adminApprovalReason = reversal
        ? str(c, "adminApprovalReason", 500)
        : undefined;
      if (status === "Active in Network" && c.finalConfirmation !== true)
        fail(
          "FINAL_CONFIRMATION_REQUIRED",
          "An unfinished approval or contract is not final payer confirmation.",
        );
      if (
        status === "Active in Network" &&
        basis === "phone" &&
        c.writtenProofRequested !== true
      )
        fail(
          "WRITTEN_PROOF_REQUEST_REQUIRED",
          "Record that matching written confirmation was requested.",
        );
      const conditionsSatisfied =
          status === "Active in Network"
            ? bool(c, "conditionsSatisfied")
            : false,
        contradictoryHold =
          status === "Active in Network" ? bool(c, "contradictoryHold") : false;
      if (
        current?.activatedAt &&
        status === "Active in Network" &&
        !wouldDeactivate &&
        effectiveAt === current.effectiveAt
      )
        fail(
          "FINAL_EVIDENCE_ONLY",
          "Participation is already effective. Record the real contact or attach matching evidence without a second activation outcome.",
        );
      if (
        !current &&
        ["Active in Network", "Effective", "Active"].includes(app.status) &&
        status === "Active in Network"
      )
        fail(
          "LEGACY_CONTEXT_REQUIRED",
          "Preserve the legacy active state. Add current contact/evidence without inventing a new activation history.",
        );
      const reason =
        status === "Denied" ? str(c, "reason", 500) : opt(c, "reason", 500);
      const outcome: PayerOutcome = {
        id: ctx.nextId(s, "outcome"),
        applicationId: app.id,
        practiceId: app.practiceId,
        actorId: actor.id,
        externalEventId,
        identity: ident,
        status,
        basis,
        occurredAt: when,
        recordedAt: rt.now(),
        scope: scope(app),
        sourceFacts: structuredClone(facts),
        summary,
        sourceSummary,
        conditionsSatisfied,
        contradictoryHold,
        writtenProofPending:
          status === "Active in Network" && basis === "phone",
        ...safeProof(evidence),
        ...(effectiveAt ? { effectiveAt } : {}),
        ...(reason ? { reason } : {}),
        ...(reversal
          ? {
              ...(current ? { supersedesId: current.id } : {}),
              adminApprovalReason: adminApprovalReason!,
            }
          : {}),
      };
      p.outcomes.push(outcome);
      if (
        current?.activatedAt &&
        status === "Active in Network" &&
        !wouldDeactivate
      )
        outcome.activatedAt = current.activatedAt;
      if (basis === "phone")
        recordContact(
          s,
          {
            ...c,
            channel: "phone",
            nextAction:
              status === "Active in Network"
                ? "Obtain matching written confirmation"
                : "Continue the applicable payer workflow",
          },
          rt,
          actor,
          ctx,
          app,
          p,
          true,
        );
      if (isLatest) {
        if (status === "Denied") {
          app.status = "Denied";
          if (reversal) app.networkParticipation = null;
          workTask(
            s,
            ctx,
            app,
            "resolution",
            "Review evidenced payer denial and next permitted action",
          );
        } else if (status === "Approved") {
          app.status = "Approved";
          if (reversal) app.networkParticipation = null;
          workTask(
            s,
            ctx,
            app,
            "activation",
            "Complete applicable contracting and activation work",
          );
        } else {
          app.effectiveAt = effectiveAt!;
          if (evidence.reference) app.finalReference = evidence.reference;
          if (contradictoryHold) app.hold = true;
          app.status = outcome.activatedAt ? "Active in Network" : "Approved";
          if (wouldDeactivate) app.networkParticipation = null;
          if (outcome.writtenProofPending)
            ensureProofRequest(s, ctx, app, outcome);
          if (
            !conditionsSatisfied ||
            contradictoryHold ||
            app.hold ||
            !app.conditionsMet
          )
            workTask(
              s,
              ctx,
              app,
              "activation",
              "Check unresolved final activation conditions",
            );
        }
        for (const t of s.tasks)
          if (
            t.applicationId === app.id &&
            t.kind === "followup" &&
            t.status === "open"
          )
            finishTask(s, t.id, actor.id, when);
        outcomeNotice(s, rt, ctx, app, outcome);
      }
      // The actual referenced final phone contact may also be a follow-up. Shared
      // interaction identity makes contact+outcome entry count it once.
      ctx.event(
        s,
        rt,
        actor,
        app.practiceId,
        "payer.outcome-recorded",
        summary,
        {
          applicationId: app.id,
          occurredAt: when,
          clientDetails: outcome.writtenProofPending
            ? "Final confirmation was received by phone with a payer reference. Matching written confirmation is pending."
            : "The payer outcome was recorded with scoped supporting proof.",
          details: {
            outcomeId: outcome.id,
            status,
            basis,
            scope: outcome.scope,
            sourceSummary,
            effectiveAt: effectiveAt ?? null,
            writtenProofPending: outcome.writtenProofPending,
            supersedesId: outcome.supersedesId ?? null,
            adminApprovalReason: adminApprovalReason ?? null,
            isLatest,
          },
          ...(evidence.reference ? { reference: evidence.reference } : {}),
        },
      );
      return {
        practiceId: app.practiceId,
        outcomeId: outcome.id,
        state: app.status,
      };
    }
    case "payer.attach-confirmation": {
      const outcome =
        p.outcomes.find(
          (o) =>
            o.id === str(c, "outcomeId", 100) && o.applicationId === app.id,
        ) ?? fail("NOT_FOUND", "Outcome not in this application.");
      if (outcome.status !== "Active in Network")
        fail(
          "INVALID_TRANSITION",
          "Matching final written confirmation needs an existing verified final outcome.",
        );
      if (currentPayerOutcome(s, app.id)?.id !== outcome.id)
        fail(
          "SUPERSEDED_OUTCOME",
          "This final outcome was superseded. Preserve the document as evidence without satisfying the current written-proof gate.",
        );
      const versionId = str(c, "versionId", 100),
        sent = approvedEvidence(s, app, versionId),
        when = at(c, rt);
      const receivedAt = s.versions.find((v) => v.id === versionId)!.receivedAt;
      if (Date.parse(when) < Date.parse(receivedAt))
        fail(
          "INVALID_TIME",
          "Written confirmation receipt cannot precede the actual received evidence.",
        );
      if (
        c.matching !== true ||
        c.confirmedApplicationId !== app.id ||
        instant(c.confirmedEffectiveAt, "confirmedEffectiveAt") !==
          outcome.effectiveAt
      )
        fail(
          "CONTRADICTORY_EVIDENCE",
          "Do not treat unverified or contradictory scope/effective date as matching confirmation. Preserve it for the authorized correction process.",
        );
      if (!sameScope(app, outcome))
        fail(
          "SCOPE_CHANGED",
          "Current scope differs from the verified outcome; matching is not automatic.",
        );
      const prior = p.evidence.find(
        (e) => e.outcomeId === outcome.id && e.versionId === versionId,
      );
      if (prior)
        return {
          practiceId: app.practiceId,
          evidenceId: prior.id,
          state: "attached",
        };
      // Invalidation can open a new responsibility after the first proof task was
      // completed. The requirement owns that current task; the outcome's old
      // pointer must never close different work or rewrite historic completion.
      const proofRequirement = outcome.proofRequirementId
        ? s.requirements.find((r) => r.id === outcome.proofRequirementId)
        : undefined;
      let proofTask: Task | undefined;
      if (outcome.proofRequirementId) {
        if (
          !proofRequirement ||
          proofRequirement.purpose !== "written-proof" ||
          proofRequirement.practiceId !== app.practiceId ||
          proofRequirement.applicationIds.length !== 1 ||
          proofRequirement.applicationIds[0] !== app.id ||
          (proofRequirement.proofOutcomeId &&
            proofRequirement.proofOutcomeId !== outcome.id)
        )
          fail(
            "PROOF_TASK_CONTEXT_REQUIRED",
            "Current written-proof responsibility does not match this outcome.",
          );
        proofTask = s.tasks.find((t) => t.id === proofRequirement.taskId);
        if (
          !proofTask ||
          proofTask.practiceId !== app.practiceId ||
          proofTask.requirementId !== proofRequirement.id ||
          !["document", "review", "written-proof"].includes(proofTask.kind) ||
          (proofTask.applicationId && proofTask.applicationId !== app.id) ||
          (proofTask.sourceOutcomeId &&
            proofTask.sourceOutcomeId !== outcome.id)
        )
          fail(
            "PROOF_TASK_CONTEXT_REQUIRED",
            "Current written-proof task does not match this requirement and outcome.",
          );
      }
      const record = {
        id: ctx.nextId(s, "payer-evidence"),
        applicationId: app.id,
        outcomeId: outcome.id,
        versionId,
        proofSnapshot: structuredClone(sent),
        occurredAt: when,
        recordedAt: rt.now(),
        actorId: actor.id,
        matchedScope: structuredClone(outcome.scope),
        matchedEffectiveAt: outcome.effectiveAt!,
      };
      p.evidence.push(record);
      outcome.writtenProofPending = false;
      if (proofRequirement && proofTask) {
        outcome.taskId = proofTask.id;
        if (proofTask.status === "open") {
          proofTask.applicationId = app.id;
          proofTask.sourceOutcomeId = outcome.id;
          finishTask(s, proofTask.id, actor.id, when);
        }
        proofRequirement.linkedEvidenceVersionId = versionId;
      }
      if (outcome.proofRequirementId)
        for (const reminder of s.reminders)
          if (reminder.requirementId === outcome.proofRequirementId)
            reminder.state = "cancelled";
      ctx.event(
        s,
        rt,
        actor,
        app.practiceId,
        "payer.written-confirmation-received",
        "Matching written payer confirmation received.",
        {
          applicationId: app.id,
          occurredAt: when,
          clientDetails:
            "Written proof was linked to the existing final confirmation. The outcome, effective date and original submission history are unchanged.",
          details: {
            evidenceId: record.id,
            outcomeId: outcome.id,
            sentVersion: sent,
            ...(proofTask ? { taskId: proofTask.id } : {}),
          },
        },
      );
      return {
        practiceId: app.practiceId,
        evidenceId: record.id,
        state: "attached",
      };
    }
    default:
      return fail("COMMAND_DISABLED", "Unsupported local payer command.");
  }
}

export function advancePayerClock(
  previous: State,
  rt: Runtime,
  ctx: LifecycleContext,
): { state: State; changed: boolean } {
  if (!previous.payer) return { state: previous, changed: false };
  const due = previous.applications.filter((app) => {
    const o = currentPayerOutcome(previous, app.id);
    return (
      o?.status === "Active in Network" &&
      sameScope(app, o) &&
      !o.activatedAt &&
      !!o.effectiveAt &&
      Date.parse(o.effectiveAt) <= Date.parse(rt.now()) &&
      o.conditionsSatisfied &&
      !o.contradictoryHold &&
      app.conditionsMet &&
      !app.hold &&
      !app.pause &&
      !previous.payer?.blockers.some(
        (b) =>
          b.applicationId === app.id &&
          b.stage === "activation" &&
          b.blocking &&
          gateOutstanding(previous, b),
      )
    );
  });
  if (!due.length) return { state: previous, changed: false };
  const s = structuredClone(previous);
  let system = s.identities.find((i) => i.id === "system-local-activation");
  if (!system) {
    system = {
      id: "system-local-activation",
      name: "Local activation service",
      role: "system",
      practiceIds: [],
    };
    s.identities.push(system);
  }
  for (const candidate of due) {
    const app = application(s, candidate.id),
      o = currentPayerOutcome(s, app.id)!;
    o.activatedAt = rt.now();
    app.status = "Active in Network";
    app.networkParticipation = "in_network";
    for (const t of s.tasks)
      if (
        t.applicationId === app.id &&
        t.kind === "activation" &&
        t.status === "open"
      )
        finishTask(s, t.id, system.id, rt.now());
    ctx.event(
      s,
      rt,
      system,
      app.practiceId,
      "payer.activated",
      "Verified final participation is now effective.",
      {
        applicationId: app.id,
        details: {
          outcomeId: o.id,
          effectiveAt: o.effectiveAt,
          conditionsVerified: true,
          writtenProofPending: o.writtenProofPending,
        },
        clientDetails: o.writtenProofPending
          ? "The referenced final phone confirmation is effective; matching written proof is still pending."
          : "Verified final conditions and the effective instant have been reached.",
      },
    );
  }
  s.revision++;
  return { state: s, changed: true };
}

export function payerProjection(
  s: State,
  applicationId: string,
  staff: boolean,
) {
  const app = application(s, applicationId),
    p = s.payer ?? emptyPayerState(),
    current = currentPayerOutcome(s, app.id);
  const lastFollowup = p.followups
    .filter((f) => f.applicationId === app.id)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
  const submission = p.submissions.find((x) => x.applicationId === app.id);
  return {
    submission: submission
      ? {
          id: submission.id,
          occurredAt: submission.occurredAt,
          method: submission.method,
          reference: submission.reference,
          sentVersionIds: submission.sentVersions.map((v) => v.versionId),
        }
      : null,
    followups: p.followups
      .filter((f) => f.applicationId === app.id)
      .map((f) => ({
        id: f.id,
        occurredAt: f.occurredAt,
        summary: f.summary,
        channel: f.channel,
        ...(staff ? { sourceSummary: f.sourceSummary } : {}),
        ...(f.reference ? { reference: f.reference } : {}),
      })),
    outcomes: p.outcomes
      .filter((o) => o.applicationId === app.id)
      .map((o) => ({
        id: o.id,
        status: o.status,
        occurredAt: o.occurredAt,
        summary: o.summary,
        reference: o.reference,
        effectiveAt: o.effectiveAt,
        writtenProofPending: o.writtenProofPending,
        isCurrent: o.id === current?.id,
      })),
    blockers: p.blockers
      .filter((b) => b.applicationId === app.id)
      .map((b) => ({
        id: b.id,
        title: b.title,
        requirementId: b.requirementId,
        stage: b.stage,
        blocking: b.blocking,
        status: gateOutstanding(s, b) ? "open" : "resolved",
        ...(staff && b.dueAt ? { dueAt: b.dueAt } : {}),
      })),
    effective: {
      state:
        current?.status !== "Active in Network"
          ? "not-confirmed"
          : !sameScope(app, current)
            ? "hold"
            : current.activatedAt
              ? "active"
              : app.hold ||
                  !app.conditionsMet ||
                  !current.conditionsSatisfied ||
                  current.contradictoryHold ||
                  app.pause ||
                  p.blockers.some(
                    (b) =>
                      b.applicationId === app.id &&
                      b.stage === "activation" &&
                      b.blocking &&
                      gateOutstanding(s, b),
                  )
                ? "hold"
                : "verified-future",
      ...(current?.effectiveAt ? { effectiveAt: current.effectiveAt } : {}),
      writtenProofPending: current?.writtenProofPending ?? false,
    },
    ...(staff
      ? {
          internal: {
            nextFollowupAt: lastFollowup?.nextFollowupAt,
            followups: p.followups.filter((f) => f.applicationId === app.id),
            outcomes: p.outcomes.filter((o) => o.applicationId === app.id),
            evidence: p.evidence.filter((e) => e.applicationId === app.id),
          },
        }
      : {}),
  };
}
