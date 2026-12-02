import {
  DomainError,
  type Application,
  type Command,
  type DocumentVersion,
  type Event,
  type Identity,
  type Practice,
  type Requirement,
  type Runtime,
  type State,
  type Task,
  type Thread,
  type Receipt,
  type ReceiptAuthorization,
} from "./model.js";
import { instant, staffCreditDay } from "./time.js";
import {
  executePayer,
  advancePayerClock,
  payerProjection,
  currentWrittenProofVersion,
  approvedEvidence,
  type LifecycleContext,
} from "./lifecycle.js";
import {
  executeOperations,
  resolveLinkedAction,
  visibleActionLinks,
  responsibilitiesProjection,
  type OperationsContext,
} from "./operations.js";
import {
  executeRenewal,
  renewalProjection,
  tickRenewalAdminNotices,
  type RenewalContext,
} from "./renewal.js";

function fail(code: string, message: string): never {
  throw new DomainError(code, message);
}
function text(c: Command, field: string, max = 2000): string {
  const v = c[field];
  if (typeof v !== "string" || !v.trim() || v.length > max)
    return fail(
      "INVALID_INPUT",
      `${field} is required (max ${max} characters).`,
    );
  return v.trim();
}
function optionalText(
  c: Command,
  field: string,
  max = 2000,
): string | undefined {
  return c[field] == null ? undefined : text(c, field, max);
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
export function actorFor(s: State, actorId: string): Identity {
  return (
    s.identities.find((a) => a.id === actorId) ??
    fail("UNAUTHORIZED", "Select a known local synthetic identity.")
  );
}
function practiceFor(s: State, id: string): Practice {
  return (
    s.practices.find((p) => p.id === id) ??
    fail("NOT_FOUND", "Practice not found.")
  );
}
function reqFor(s: State, id: string): Requirement {
  return (
    s.requirements.find((r) => r.id === id) ??
    fail("NOT_FOUND", "Requirement not found.")
  );
}
function appFor(s: State, id: string): Application {
  return (
    s.applications.find((a) => a.id === id) ??
    fail("NOT_FOUND", "Application not found.")
  );
}
function threadFor(s: State, id: string): Thread {
  return (
    s.threads.find((t) => t.id === id) ?? fail("NOT_FOUND", "Thread not found.")
  );
}
const privileged = (a: Identity) =>
  a.role === "admin" || a.role === "supervisor";
function wholePracticeAccess(s: State, actor: Identity, practiceId: string) {
  const p = practiceFor(s, practiceId);
  return (
    actor.id === p.clientId ||
    (actor.role === "staff" && actor.id === p.ownerId) ||
    (privileged(actor) && actor.practiceIds.includes(practiceId))
  );
}
function resultForCurrentScope(
  s: State,
  actor: Identity,
  result: Record<string, unknown>,
) {
  if (
    typeof result.practiceId !== "string" ||
    wholePracticeAccess(s, actor, result.practiceId)
  )
    return result;
  // A task command may confirm only its own stable identifiers and state. Do not
  // serialize whole-application derived counts, blockers or unrelated requirements.
  return Object.fromEntries(
    ["practiceId", "taskId", "versionId", "state"]
      .filter((k) => typeof result[k] === "string")
      .map((k) => [k, result[k]]),
  );
}
function operationAuthorization(
  s: State,
  actor: Identity,
  result: Record<string, unknown>,
): ReceiptAuthorization | undefined {
  if (
    typeof result.practiceId !== "string" ||
    typeof result.taskId !== "string" ||
    wholePracticeAccess(s, actor, result.practiceId)
  )
    return undefined;
  const p = practiceFor(s, result.practiceId),
    grant = s.coverage.find(
      (g) =>
        g.practiceId === p.id &&
        g.taskId === result.taskId &&
        g.actorId === actor.id,
    );
  if (!p.ownerOnLeave || !grant?.grantId) return undefined;
  return {
    practiceId: p.id,
    taskId: result.taskId,
    practiceOwnerId: p.ownerId,
    coveredActorId: actor.id,
    coverageGrantId: grant.grantId,
  };
}
function authorizeReceipt(s: State, actor: Identity, receipt: Receipt) {
  if (receipt.requiredRole && actor.role !== receipt.requiredRole)
    fail(
      "FORBIDDEN",
      "The current role cannot confirm this privileged operation.",
    );
  const result = receipt.result;
  if (typeof result.practiceId !== "string") return;
  if (wholePracticeAccess(s, actor, result.practiceId)) return;
  const auth = receipt.authorization,
    p = practiceFor(s, result.practiceId);
  const sameCompletedGrant =
    auth &&
    receipt.actorId === actor.id &&
    actor.role === "staff" &&
    auth.coveredActorId === actor.id &&
    auth.practiceId === p.id &&
    auth.practiceOwnerId === p.ownerId &&
    p.ownerOnLeave &&
    s.coverage.some(
      (g) =>
        g.grantId === auth.coverageGrantId &&
        g.actorId === actor.id &&
        g.taskId === auth.taskId &&
        g.practiceId === p.id,
    ) &&
    s.tasks.some(
      (t) =>
        t.id === auth.taskId &&
        t.practiceId === p.id &&
        t.status === "complete" &&
        t.completedBy === actor.id,
    );
  if (sameCompletedGrant) return;
  // Open-task access remains current-scope access. Revoked coverage, leave ending,
  // role change or whole-practice reassignment cannot use the completion exception.
  authorize(
    s,
    actor,
    p.id,
    typeof result.taskId === "string" ? result.taskId : undefined,
  );
}
export function authorize(
  s: State,
  actor: Identity,
  practiceId: string,
  taskId?: string,
  staffOnly = false,
): void {
  const p = practiceFor(s, practiceId);
  if (staffOnly && actor.role === "client")
    fail("FORBIDDEN", "This action requires assigned staff.");
  if (actor.role === "client" && actor.id === p.clientId) return;
  if (privileged(actor) && actor.practiceIds.includes(practiceId)) return;
  if (actor.role === "staff" && p.ownerId === actor.id) return;
  if (
    actor.role === "staff" &&
    taskId &&
    p.ownerOnLeave &&
    s.coverage.some(
      (c) =>
        c.practiceId === practiceId &&
        c.taskId === taskId &&
        c.actorId === actor.id,
    ) &&
    s.tasks.some((t) => t.id === taskId && t.status === "open")
  )
    return;
  fail(
    "FORBIDDEN",
    "This identity is not authorized for that practice or task.",
  );
}
function nextId(s: State, prefix: string) {
  return `${prefix}-${++s.serial}`;
}
function newest(s: State, reqId: string) {
  return (
    s.versions
      .filter((v) => v.requirementId === reqId && v.status !== "void")
      .sort(
        (a, b) => (b.contextOrder ?? b.number) - (a.contextOrder ?? a.number),
      )[0] ??
    s.versions.find(
      (v) =>
        v.id ===
        s.requirements.find((r) => r.id === reqId)?.linkedEvidenceVersionId,
    )
  );
}
export function approvedVersion(s: State, reqId: string) {
  if (s.requirements.find((r) => r.id === reqId)?.purpose === "written-proof")
    return currentWrittenProofVersion(s, reqId);
  return s.versions
    .filter(
      (v) =>
        (v.requirementId === reqId ||
          v.id ===
            s.requirements.find((r) => r.id === reqId)
              ?.linkedEvidenceVersionId) &&
        v.status === "approved" &&
        v.valid,
    )
    .sort(
      (a, b) => (b.contextOrder ?? b.number) - (a.contextOrder ?? a.number),
    )[0];
}
export function readiness(s: State, applicationId: string) {
  const app = appFor(s, applicationId);
  const reqs = s.requirements.filter(
    (r) =>
      r.applicationIds.includes(applicationId) &&
      r.requiredForSubmission !== false,
  );
  const missing = reqs
    .filter((r) => !approvedVersion(s, r.id))
    .map((r) => r.title);
  const blockers = [
    ...missing,
    ...(app.pause ? ["Application work is paused."] : []),
  ];
  return {
    approved: reqs.length - missing.length,
    total: reqs.length,
    ready: reqs.length > 0 && blockers.length === 0,
    blockers,
  };
}
function onlyPaused(s: State, r: Requirement) {
  return (
    r.applicationIds.length > 0 &&
    r.applicationIds.every((id) => !!appFor(s, id).pause)
  );
}
function event(
  s: State,
  rt: Runtime,
  actor: Identity,
  pId: string,
  type: string,
  summary: string,
  extra: Partial<Event> = {},
) {
  const now = rt.now();
  const e: Event = {
    id: nextId(s, "event"),
    practiceId: pId,
    actorId: actor.id,
    type,
    occurredAt: now,
    recordedAt: now,
    summary,
    clientVisible: true,
    details: {},
    credit: null,
    ...extra,
  };
  s.events.push(e);
  return e;
}
function activeTask(
  s: State,
  r: Requirement,
  kind: "document" | "review",
  title: string,
): Task {
  const found = s.tasks.find((t) => t.id === r.taskId && t.status === "open");
  if (found) {
    found.kind = kind;
    found.title = title;
    return found;
  }
  r.cycle++;
  const task: Task = {
    id: nextId(s, "task"),
    practiceId: r.practiceId,
    requirementId: r.id,
    title,
    kind,
    status: "open",
    ownerId: practiceFor(s, r.practiceId).ownerId,
  };
  s.tasks.push(task);
  r.taskId = task.id;
  return task;
}
function completeTask(s: State, id: string, actor: Identity, at: string) {
  const t = s.tasks.find((t) => t.id === id);
  if (t && t.status === "open") {
    t.status = "complete";
    t.completedBy = actor.id;
    t.completedAt = at;
  }
}
function cancelReminders(s: State, r: Requirement) {
  for (const x of s.reminders)
    if (x.requirementId === r.id && x.state === "scheduled")
      x.state = "cancelled";
}
function requestNotice(
  s: State,
  rt: Runtime,
  r: Requirement,
  kind: "request" | "reminder",
  actionIdentity = "request",
) {
  const key = `${kind}:${r.id}:${r.cycle}:${actionIdentity}`;
  if (!s.notices.some((n) => n.key === key)) {
    const noticeId = nextId(s, "notice");
    s.notices.push({
      id: noticeId,
      practiceId: r.practiceId,
      requirementId: r.id,
      cycle: r.cycle,
      kind,
      channels: ["in-app", "email"],
      state: "simulated",
      at: rt.now(),
      key,
    });
    s.effects.push({
      id: nextId(s, "job"),
      practiceId: r.practiceId,
      noticeId,
      stage: "service-notice",
      environment: "local-v2",
      state: "pending",
      attempts: 0,
      createdAt: rt.now(),
    });
  }
  if (
    !s.reminders.some(
      (x) =>
        x.requirementId === r.id &&
        x.cycle === r.cycle &&
        x.state === "scheduled",
    )
  )
    s.reminders.push({
      id: nextId(s, "reminder"),
      practiceId: r.practiceId,
      requirementId: r.id,
      cycle: r.cycle,
      state: "scheduled",
      schedule: s.settings.reminderSchedule,
    });
}
function occurred(c: Command, rt: Runtime) {
  const at =
    c.occurredAt === undefined ? rt.now() : instant(c.occurredAt, "occurredAt");
  if (Date.parse(at) > Date.parse(rt.now()))
    fail("INVALID_TIME", "Completed work cannot be in the future.");
  return at;
}

export function execute(
  previous: State,
  input: unknown,
  rt: Runtime,
): { state: State; result: Record<string, unknown>; replayed: boolean } {
  if (!input || typeof input !== "object" || Array.isArray(input))
    fail("INVALID_INPUT", "Command object required.");
  const c = input as Command;
  const actor = actorFor(previous, text(c, "actorId", 100));
  if (actor.role === "system")
    fail("FORBIDDEN", "System transitions are not public identity commands.");
  const key = text(c, "key", 160);
  const type = text(c, "type", 80);
  if (!/^[A-Za-z0-9_.:-]{8,160}$/.test(key))
    fail(
      "INVALID_INPUT",
      "Use a bounded operation key (8–160 safe characters).",
    );
  const fingerprint = rt.digest(canonical(c));
  const receiptId = `${actor.id}:${key}`;
  const prior = previous.receipts[receiptId];
  // Revalidate current scope before returning even an old result after reassignment.
  if (prior) {
    if (prior.fingerprint !== fingerprint)
      fail(
        "IDEMPOTENCY_CONFLICT",
        "This operation key was used for different input.",
      );
    authorizeReceipt(previous, actor, prior);
    return {
      state: previous,
      result: resultForCurrentScope(previous, actor, prior.result),
      replayed: true,
    };
  }
  let s = structuredClone(previous);
  let result: Record<string, unknown>;
  switch (type) {
    case "request": {
      const r = reqFor(s, text(c, "requirementId"));
      authorize(s, actor, r.practiceId, r.taskId, true);
      if (onlyPaused(s, r))
        fail(
          "WORK_PAUSED",
          "New work and reminders are paused for this application scope.",
        );
      const pending = newest(s, r.id);
      if (pending?.status === "pending") {
        result = {
          practiceId: r.practiceId,
          taskId: r.taskId,
          versionId: pending.id,
          state: "awaiting-review",
        };
        break;
      }
      activeTask(s, r, "document", `Provide ${r.title}`);
      const existing = s.notices.some(
        (n) => n.key === `request:${r.id}:${r.cycle}:request`,
      );
      requestNotice(s, rt, r, "request");
      if (!existing)
        event(
          s,
          rt,
          actor,
          r.practiceId,
          "document.requested",
          `${r.title} requested.`,
          {
            requirementId: r.id,
            details: { cycle: r.cycle, taskId: r.taskId },
          },
        );
      result = {
        practiceId: r.practiceId,
        taskId: r.taskId,
        state: "requested",
      };
      break;
    }
    case "upload": {
      const r = reqFor(s, text(c, "requirementId"));
      authorize(s, actor, r.practiceId, r.taskId);
      const source = text(c, "source");
      if (source !== "portal" && source !== "email")
        fail("INVALID_INPUT", "Unsupported document source.");
      if (actor.role === "client" && source !== "portal")
        fail(
          "FORBIDDEN",
          "Only staff may record external receipt on behalf of a client.",
        );
      if (actor.role !== "client" && source !== "email")
        fail(
          "INVALID_INPUT",
          "Staff upload requires external-source provenance.",
        );
      const content = text(c, "syntheticContent", 20000);
      if (!content.startsWith("SYNTHETIC"))
        fail(
          "SYNTHETIC_ONLY",
          "Only the bundled synthetic sample payload is accepted.",
        );
      const fileName = text(c, "fileName", 100);
      if (!/^synthetic-[a-zA-Z0-9_.-]+\.txt$/.test(fileName))
        fail(
          "SYNTHETIC_ONLY",
          "Use a synthetic sample .txt filename, without paths.",
        );
      const receivedAt = instant(c.receivedAt, "receivedAt");
      if (Date.parse(receivedAt) > Date.parse(rt.now()))
        fail("INVALID_TIME", "Receipt cannot be in the future.");
      const digest = rt.digest(content),
        current = newest(s, r.id);
      if (
        current &&
        current.status !== "returned" &&
        s.blobs.find((b) => b.id === current.blobId)?.digest === digest
      ) {
        result = {
          practiceId: r.practiceId,
          taskId: r.taskId,
          versionId: current.id,
          state: "confirmed",
        };
        break;
      }
      if (current?.status === "pending")
        fail(
          "REVIEW_PENDING",
          "This version is awaiting review. Use authorized pending-evidence replacement if it is wrong.",
        );
      activeTask(s, r, "review", `Review ${r.title}`);
      const version: DocumentVersion = {
        id: nextId(s, "version"),
        number:
          Math.max(
            0,
            ...s.versions
              .filter(
                (v) =>
                  v.originRequirementId === r.id || v.requirementId === r.id,
              )
              .map((v) => v.number),
          ) + 1,
        requirementId: r.id,
        originRequirementId: r.id,
        fileName,
        blobId: nextId(s, "blob"),
        source,
        receivedAt,
        uploadedAt: rt.now(),
        uploaderId: actor.id,
        onBehalfOfId: practiceFor(s, r.practiceId).clientId,
        status: "pending",
        valid: true,
      };
      version.contextOrder = ++s.serial;
      s.versions.push(version);
      s.blobs.push({ id: version.blobId, content, digest, synthetic: true });
      cancelReminders(s, r);
      event(
        s,
        rt,
        actor,
        r.practiceId,
        "document.received",
        `${r.title} received${source === "email" ? " by email and added by the team" : ""}; awaiting review.`,
        {
          requirementId: r.id,
          occurredAt: receivedAt,
          details: {
            versionId: version.id,
            source,
            receivedAt,
            uploaderId: actor.id,
            onBehalfOfId: version.onBehalfOfId,
          },
        },
      );
      result = {
        practiceId: r.practiceId,
        taskId: r.taskId,
        versionId: version.id,
        state: "confirmed",
      };
      break;
    }
    case "review": {
      const r = reqFor(s, text(c, "requirementId"));
      authorize(s, actor, r.practiceId, r.taskId, true);
      if (onlyPaused(s, r))
        fail(
          "WORK_PAUSED",
          "Review work is paused for this application scope. Receipt history remains saved.",
        );
      const v =
        s.versions.find(
          (v) => v.id === text(c, "versionId") && v.requirementId === r.id,
        ) ?? fail("NOT_FOUND", "Version not in this requirement.");
      const decision = text(c, "decision");
      if (decision !== "approved" && decision !== "returned")
        fail("INVALID_INPUT", "Choose approved or returned.");
      if (v.status === decision) {
        result = {
          practiceId: r.practiceId,
          taskId: r.taskId,
          versionId: v.id,
          state: v.status,
        };
        break;
      }
      if (v.status !== "pending")
        fail(
          "VERSION_PROTECTED",
          "A reviewed version cannot be reviewed again or overwritten.",
        );
      if (newest(s, r.id)?.id !== v.id)
        fail("STALE_VERSION", "Review the current version.");
      const at = occurred(c, rt);
      if (Date.parse(at) < Date.parse(v.receivedAt))
        fail(
          "INVALID_TIME",
          "Review cannot precede actual receipt of this version.",
        );
      const reason =
        decision === "returned"
          ? text(c, "reason", 500)
          : optionalText(c, "reason", 500);
      v.status = decision;
      v.reviewerId = actor.id;
      v.reviewedAt = at;
      if (reason) v.reason = reason;
      if (decision === "approved") {
        if (r.purpose === "written-proof") {
          const task = s.tasks.find((t) => t.id === r.taskId);
          if (task) {
            task.kind = "written-proof";
            task.title =
              "Verify exact-scope matching written payer confirmation";
          }
        } else completeTask(s, r.taskId, actor, at);
        const blocker = s.payer?.blockers.find(
          (b) =>
            b.requirementId === r.id &&
            b.stage === "supplemental-response" &&
            b.status === "open",
        );
        if (blocker && !blocker.sendTaskId) {
          const task: Task = {
            id: nextId(s, "task-supplement"),
            practiceId: r.practiceId,
            applicationId: blocker.applicationId,
            requirementId: r.id,
            blockerId: blocker.id,
            kind: "supplemental",
            title: "Send reviewed response to the payer",
            status: "open",
            ownerId: practiceFor(s, r.practiceId).ownerId,
            ...(blocker.dueAt ? { dueAt: blocker.dueAt } : {}),
          };
          s.tasks.push(task);
          blocker.sendTaskId = task.id;
        }
        cancelReminders(s, r);
      } else {
        activeTask(s, r, "document", `Update ${r.title}`);
        requestNotice(s, rt, r, "request", `return:${v.id}`);
      }
      event(
        s,
        rt,
        actor,
        r.practiceId,
        decision === "approved" ? "document.reviewed" : "document.returned",
        decision === "approved"
          ? `${r.title} reviewed and approved.`
          : `${r.title} needs an updated sample.`,
        {
          requirementId: r.id,
          occurredAt: at,
          credit: "review",
          details: {
            versionId: v.id,
            decision,
            reason: reason ?? null,
            staffCreditDay: staffCreditDay(at),
          },
        },
      );
      result = {
        practiceId: r.practiceId,
        taskId: r.taskId,
        versionId: v.id,
        state: v.status,
        readiness: r.applicationIds.map((id) => ({
          applicationId: id,
          ...readiness(s, id),
        })),
      };
      break;
    }
    case "document.replace-pending": {
      const r = reqFor(s, text(c, "requirementId"));
      authorize(s, actor, r.practiceId, r.taskId, true);
      if (
        !(
          actor.role === "admin" ||
          (actor.role === "supervisor" && actor.designated)
        )
      )
        fail(
          "FORBIDDEN",
          "Only admin or a designated supervisor may void pending evidence.",
        );
      const v =
        s.versions.find(
          (v) => v.id === text(c, "versionId") && v.requirementId === r.id,
        ) ?? fail("NOT_FOUND", "Version not found.");
      if (v.status !== "pending")
        fail("VERSION_PROTECTED", "Approved/reviewed history is protected.");
      const reason = text(c, "reason", 500);
      v.status = "void";
      v.reason = reason;
      activeTask(s, r, "document", `Replace pending ${r.title}`);
      event(
        s,
        rt,
        actor,
        r.practiceId,
        "document.pending-voided",
        `An incorrect pending ${r.title} was marked for replacement.`,
        { requirementId: r.id, details: { versionId: v.id, reason } },
      );
      result = {
        practiceId: r.practiceId,
        taskId: r.taskId,
        versionId: v.id,
        state: "void",
      };
      break;
    }
    case "document.correct-placement": {
      const r = reqFor(s, text(c, "requirementId")),
        target = reqFor(s, text(c, "targetRequirementId"));
      authorize(s, actor, r.practiceId, r.taskId, true);
      authorize(s, actor, target.practiceId, target.taskId, true);
      if (r.practiceId !== target.practiceId)
        fail("FORBIDDEN", "This slice does not move files across practices.");
      if (r.id === target.id)
        fail("INVALID_INPUT", "Choose another document context.");
      const v =
        s.versions.find(
          (v) => v.id === text(c, "versionId") && v.requirementId === r.id,
        ) ?? fail("NOT_FOUND", "Version not found.");
      if (v.status !== "pending")
        fail(
          "VERSION_PROTECTED",
          "Approved historical evidence is protected; additive context review is not enabled in this slice.",
        );
      if (newest(s, target.id)?.status === "pending")
        fail("REVIEW_PENDING", "The target already has pending evidence.");
      const reason = text(c, "reason", 500);
      v.requirementId = target.id;
      v.contextOrder = ++s.serial;
      v.placementAt = rt.now();
      activeTask(s, target, "review", `Review ${target.title}`);
      activeTask(s, r, "document", `Provide ${r.title}`);
      cancelReminders(s, target);
      event(
        s,
        rt,
        actor,
        r.practiceId,
        "document.placement-corrected",
        "A pending document was moved to its correct context.",
        {
          requirementId: target.id,
          details: {
            versionId: v.id,
            fromRequirementId: r.id,
            toRequirementId: target.id,
            uploaderId: v.uploaderId,
            correctionActorId: actor.id,
            reason,
          },
        },
      );
      result = {
        practiceId: r.practiceId,
        taskId: target.taskId,
        versionId: v.id,
        state: "pending",
      };
      break;
    }
    case "prerequisite.invalidate": {
      const r = reqFor(s, text(c, "requirementId"));
      authorize(s, actor, r.practiceId, r.taskId, true);
      const v =
        s.versions.find(
          (v) => v.id === text(c, "versionId") && v.requirementId === r.id,
        ) ?? fail("NOT_FOUND", "Version not found.");
      const reason = text(c, "reason", 500);
      v.valid = false;
      activeTask(s, r, "document", `Update ${r.title}`);
      event(
        s,
        rt,
        actor,
        r.practiceId,
        "prerequisite.invalidated",
        `${r.title} needs updated evidence for future work.`,
        { requirementId: r.id, details: { versionId: v.id, reason } },
      );
      result = { practiceId: r.practiceId, taskId: r.taskId, state: "blocked" };
      break;
    }
    case "practice.reassign": {
      const p = practiceFor(s, optionalText(c, "practiceId") ?? "p1");
      authorize(s, actor, p.id, undefined, true);
      if (!privileged(actor))
        fail(
          "FORBIDDEN",
          "Supervisor or admin must reassign the whole practice.",
        );
      const incoming = actorFor(s, text(c, "newOwnerId"));
      if (incoming.role !== "staff")
        fail("INVALID_INPUT", "The new owner must be staff.");
      const reason = text(c, "reason", 500),
        from = p.ownerId,
        previousOwnerOnLeave = p.ownerOnLeave;
      const affected: string[] = [];
      p.ownerId = incoming.id;
      // The old owner's recorded leave is not evidence about the new owner.
      // Fresh temporary coverage needs a new explicit current-owner leave record.
      if (from !== incoming.id) p.ownerOnLeave = false;
      for (const t of s.tasks)
        if (t.practiceId === p.id && t.status === "open") {
          t.ownerId = incoming.id;
          affected.push(t.id);
        }
      s.coverage = s.coverage.filter((c) => c.practiceId !== p.id);
      event(
        s,
        rt,
        actor,
        p.id,
        "practice.reassigned",
        "Your practice’s accountable team member was updated.",
        {
          details: {
            fromOwnerId: from,
            toOwnerId: incoming.id,
            previousOwnerOnLeave,
            affectedOpenTaskIds: affected,
            reason,
          },
        },
      );
      result = {
        practiceId: p.id,
        ownerId: incoming.id,
        affectedOpenTaskIds: affected,
      };
      break;
    }
    case "practice.set-leave": {
      const p = practiceFor(s, text(c, "practiceId"));
      authorize(s, actor, p.id, undefined, true);
      if (!privileged(actor))
        fail("FORBIDDEN", "Supervisor or admin required.");
      if (typeof c.onLeave !== "boolean")
        fail("INVALID_INPUT", "onLeave must be boolean.");
      p.ownerOnLeave = c.onLeave;
      if (!p.ownerOnLeave)
        s.coverage = s.coverage.filter((x) => x.practiceId !== p.id);
      event(
        s,
        rt,
        actor,
        p.id,
        "practice.leave-recorded",
        "Owner leave state recorded.",
        {
          clientVisible: false,
          details: { onLeave: p.ownerOnLeave, reason: text(c, "reason", 500) },
        },
      );
      result = { practiceId: p.id, onLeave: p.ownerOnLeave };
      break;
    }
    case "coverage.assign": {
      const p = practiceFor(s, text(c, "practiceId"));
      authorize(s, actor, p.id, undefined, true);
      if (actor.role !== "supervisor")
        fail(
          "FORBIDDEN",
          "Temporary task coverage must be assigned by a supervisor.",
        );
      if (!p.ownerOnLeave)
        fail(
          "FORBIDDEN",
          "Temporary coverage applies only while the owner is on leave.",
        );
      const task =
        s.tasks.find(
          (t) =>
            t.id === text(c, "taskId") &&
            t.practiceId === p.id &&
            t.status === "open",
        ) ?? fail("NOT_FOUND", "Open task not found.");
      const assignee = actorFor(s, text(c, "coverageActorId"));
      if (assignee.role !== "staff")
        fail("INVALID_INPUT", "Coverage actor must be staff.");
      if (c.urgent !== true)
        fail(
          "FORBIDDEN",
          "Temporary coverage is limited to an identified urgent task.",
        );
      const reason = text(c, "reason", 500);
      s.coverage = s.coverage.filter((x) => x.taskId !== task.id);
      s.coverage.push({
        practiceId: p.id,
        taskId: task.id,
        actorId: assignee.id,
        assignedBy: actor.id,
        reason,
        grantId: nextId(s, "coverage-grant"),
        assignedAt: rt.now(),
      });
      event(
        s,
        rt,
        actor,
        p.id,
        "coverage.assigned",
        "Urgent task coverage assigned.",
        {
          clientVisible: false,
          details: { taskId: task.id, coverageActorId: assignee.id, reason },
        },
      );
      result = { practiceId: p.id, taskId: task.id };
      break;
    }
    case "support.open": {
      const p = practiceFor(s, optionalText(c, "practiceId") ?? "p1");
      authorize(s, actor, p.id);
      const appId = optionalText(c, "applicationId");
      if (appId && appFor(s, appId).practiceId !== p.id)
        fail("FORBIDDEN", "Linked application is outside this practice.");
      const thread: Thread = {
        id: nextId(s, "thread"),
        practiceId: p.id,
        subject: text(c, "subject", 160),
        status:
          actor.role === "client" ? "waiting-on-team" : "waiting-on-client",
        cycle: 1,
        messages: [
          {
            id: nextId(s, "message"),
            actorId: actor.id,
            text: text(c, "text", 2000),
            at: rt.now(),
          },
        ],
        taskId: nextId(s, "task"),
      };
      if (appId) thread.applicationId = appId;
      s.threads.push(thread);
      s.tasks.push({
        id: thread.taskId,
        practiceId: p.id,
        threadId: thread.id,
        title: thread.subject,
        kind: "support",
        status: "open",
        ownerId: p.ownerId,
      });
      event(
        s,
        rt,
        actor,
        p.id,
        "support.opened",
        `Support conversation opened: ${thread.subject}`,
        { details: { threadId: thread.id, cycle: 1 } },
      );
      result = { practiceId: p.id, threadId: thread.id, taskId: thread.taskId };
      break;
    }
    case "support.reply": {
      const t = threadFor(s, text(c, "threadId"));
      authorize(s, actor, t.practiceId, t.taskId);
      if (t.status === "resolved")
        fail("THREAD_RESOLVED", "Reopen this same thread before replying.");
      t.messages.push({
        id: nextId(s, "message"),
        actorId: actor.id,
        text: text(c, "text", 2000),
        at: rt.now(),
      });
      t.status =
        actor.role === "client" ? "waiting-on-team" : "waiting-on-client";
      event(
        s,
        rt,
        actor,
        t.practiceId,
        "support.replied",
        "A reply was added to your support conversation.",
        { details: { threadId: t.id, cycle: t.cycle } },
      );
      result = { practiceId: t.practiceId, threadId: t.id, taskId: t.taskId };
      break;
    }
    case "support.resolve": {
      const t = threadFor(s, text(c, "threadId"));
      authorize(s, actor, t.practiceId, t.taskId, true);
      if (t.status !== "resolved") {
        t.status = "resolved";
        completeTask(s, t.taskId, actor, rt.now());
        event(
          s,
          rt,
          actor,
          t.practiceId,
          "support.resolved",
          "Your support conversation was resolved.",
          { details: { threadId: t.id, reason: text(c, "reason", 500) } },
        );
      }
      result = { practiceId: t.practiceId, threadId: t.id, taskId: t.taskId };
      break;
    }
    case "support.reopen": {
      const t = threadFor(s, text(c, "threadId"));
      authorize(s, actor, t.practiceId);
      if (t.status === "resolved") {
        t.cycle++;
        t.status = "waiting-on-team";
        t.taskId = nextId(s, "task");
        s.tasks.push({
          id: t.taskId,
          practiceId: t.practiceId,
          threadId: t.id,
          title: t.subject,
          kind: "support",
          status: "open",
          ownerId: practiceFor(s, t.practiceId).ownerId,
        });
        event(
          s,
          rt,
          actor,
          t.practiceId,
          "support.reopened",
          "Your support conversation was reopened.",
          { details: { threadId: t.id, cycle: t.cycle } },
        );
      }
      result = { practiceId: t.practiceId, threadId: t.id, taskId: t.taskId };
      break;
    }
    case "followup.record": {
      const app = appFor(s, text(c, "applicationId"));
      authorize(s, actor, app.practiceId, undefined, true);
      const reference = optionalText(c, "reference", 160),
        versionId = optionalText(c, "versionId");
      if (
        versionId &&
        !s.versions.some(
          (v) =>
            v.id === versionId &&
            s.requirements.some(
              (r) =>
                r.id === v.requirementId && r.applicationIds.includes(app.id),
            ) &&
            v.status === "approved" &&
            v.valid,
        )
      )
        fail(
          "INVALID_EVIDENCE",
          "Choose approved evidence in this application’s scope.",
        );
      const at = occurred(c, rt);
      const proof = !!(reference || versionId);
      const e = event(
        s,
        rt,
        actor,
        app.practiceId,
        proof ? "followup.verified" : "followup.discrepancy",
        proof ? text(c, "summary", 300) : "Unverified internal note.",
        {
          applicationId: app.id,
          occurredAt: at,
          clientVisible: proof,
          credit: proof ? "followup" : null,
          details: {
            internalNote: optionalText(c, "internalNote", 2000) ?? null,
            versionId: versionId ?? null,
            staffCreditDay: staffCreditDay(at),
          },
          ...(reference ? { reference } : {}),
        },
      );
      result = {
        practiceId: app.practiceId,
        eventId: e.id,
        state: proof ? "verified" : "discrepancy",
      };
      break;
    }
    case "application.pause": {
      const app = appFor(s, text(c, "applicationId"));
      authorize(s, actor, app.practiceId, undefined, true);
      if (app.status !== "Pending")
        fail(
          "INVALID_TRANSITION",
          "This slice supports pre-submission pauses only.",
        );
      const reason = text(c, "reason", 500);
      if (!app.pause) {
        app.pause = { reason, actorId: actor.id, at: rt.now() };
        for (const r of s.requirements)
          if (r.applicationIds.includes(app.id) && onlyPaused(s, r))
            cancelReminders(s, r);
        event(
          s,
          rt,
          actor,
          app.practiceId,
          "application.paused",
          "Work on this application was paused.",
          { applicationId: app.id, details: { reason } },
        );
      }
      result = {
        practiceId: app.practiceId,
        applicationId: app.id,
        state: "paused",
      };
      break;
    }
    case "effect.run": {
      const job =
        s.effects.find((j) => j.id === text(c, "jobId")) ??
        fail("NOT_FOUND", "Local effect job not found.");
      authorize(s, actor, job.practiceId, undefined, true);
      if (actor.role !== "admin")
        fail("FORBIDDEN", "Local owner/admin may rehearse effect retries.");
      if (job.state === "complete") {
        result = {
          practiceId: job.practiceId,
          jobId: job.id,
          state: "complete",
        };
        break;
      }
      if (
        c.simulateFailure !== undefined &&
        typeof c.simulateFailure !== "boolean"
      )
        fail("INVALID_INPUT", "simulateFailure must be boolean.");
      job.attempts++;
      if (c.simulateFailure === true) {
        const found = s.failureReports.find(
          (f) =>
            f.jobId === job.id &&
            f.stage === job.stage &&
            f.environment === job.environment,
        );
        if (found) {
          found.lastAt = rt.now();
          found.occurrences++;
          found.state = "open";
        } else
          s.failureReports.push({
            id: nextId(s, "failure"),
            jobId: job.id,
            stage: job.stage,
            environment: job.environment,
            firstAt: rt.now(),
            lastAt: rt.now(),
            occurrences: 1,
            diagnostics: "SIMULATED_LOCAL_EFFECT_FAILURE",
            retryDetails: "Retry effect only; business write preserved",
            recipient: "Fahad · local owner sink",
            state: "open",
          });
        event(
          s,
          rt,
          actor,
          job.practiceId,
          "effect.failed",
          "Local effect failed; business write retained.",
          {
            clientVisible: false,
            details: {
              jobId: job.id,
              stage: job.stage,
              environment: job.environment,
              attempt: job.attempts,
            },
          },
        );
      } else {
        job.state = "complete";
        job.completedAt = rt.now();
        for (const f of s.failureReports)
          if (f.jobId === job.id) f.state = "recovered";
        event(
          s,
          rt,
          actor,
          job.practiceId,
          "effect.simulated",
          "Local effect completed in simulation.",
          {
            clientVisible: false,
            details: { jobId: job.id, attempt: job.attempts },
          },
        );
      }
      result = { practiceId: job.practiceId, jobId: job.id, state: job.state };
      break;
    }
    case "local.retry-activation": {
      const practiceId = text(c, "practiceId", 100);
      authorize(s, actor, practiceId, undefined, true);
      if (actor.role !== "admin")
        fail(
          "FORBIDDEN",
          "Only the local admin may retry an activation job after persistence repair.",
        );
      event(
        s,
        rt,
        actor,
        practiceId,
        "local.audit-recovery-retried",
        "Local activation audit recovery retry requested.",
        {
          clientVisible: false,
          details: {
            environment: "local-v2",
            mode: "retry-eligible-work-only",
          },
        },
      );
      result = { practiceId, state: "retry-recorded" };
      break;
    }
    default:
      if (type === "support.link-action")
        result = executeOperations(s, c, rt, actor, operationsContext());
      else if (type === "maintenance.set" || type.startsWith("renewal."))
        result = executeRenewal(s, c, rt, actor, renewalContext());
      else result = executePayer(s, c, rt, actor, lifecycleContext());
  }
  if (type.startsWith("payer.") || type === "local.retry-activation") {
    s = advancePayerClock(s, rt, lifecycleContext()).state;
    if (type === "payer.outcome" && typeof c.applicationId === "string")
      result.state = s.applications.find(
        (a) => a.id === c.applicationId,
      )?.status;
  }
  const receiptAuthorization = operationAuthorization(previous, actor, result);
  result = resultForCurrentScope(s, actor, result);
  s.revision++;
  s.receipts[receiptId] = {
    actorId: actor.id,
    fingerprint,
    result,
    ...(receiptAuthorization ? { authorization: receiptAuthorization } : {}),
    ...(type === "maintenance.set" ||
    type === "renewal.schedule-admin-reminder" ||
    (type === "renewal.record" &&
      c.remindAdminAt != null &&
      c.remindAdminAt !== "")
      ? { requiredRole: "admin" as const }
      : {}),
  };
  return { state: s, result, replayed: false };
}

export function recover(s: State, actorId: string, key: string) {
  const actor = actorFor(s, actorId),
    r = s.receipts[`${actor.id}:${key}`];
  if (!r) return { state: "unknown" as const };
  authorizeReceipt(s, actor, r);
  const versionId = r.result.versionId;
  if (typeof versionId === "string") {
    const v = s.versions.find((v) => v.id === versionId),
      blob = v && s.blobs.find((b) => b.id === v.blobId);
    if (!v || !blob) return { state: "pending-finalization" as const };
  }
  return {
    state: "confirmed" as const,
    result: resultForCurrentScope(s, actor, r.result),
  };
}

export function view(s: State, actorId: string, requestedPracticeId?: string) {
  const actor = actorFor(s, actorId);
  const practiceId =
    requestedPracticeId ??
    (actor.role === "client"
      ? s.practices.find((p) => p.clientId === actor.id)?.id
      : (s.practices.find((p) => p.ownerId === actor.id)?.id ??
        actor.practiceIds[0]));
  if (!practiceId) fail("FORBIDDEN", "No authorized practice.");
  const practice = practiceFor(s, practiceId);
  const wholePractice = wholePracticeAccess(s, actor, practiceId);
  const coveredTasks =
    !wholePractice && practice.ownerOnLeave
      ? s.tasks.filter(
          (t) =>
            t.practiceId === practiceId &&
            t.status === "open" &&
            s.coverage.some((c) => c.taskId === t.id && c.actorId === actor.id),
        )
      : [];
  if (!wholePractice && coveredTasks.length === 0)
    fail(
      "FORBIDDEN",
      "This identity is not authorized for that practice or task.",
    );
  const visibleRequirements = s.requirements.filter(
    (r) =>
      r.practiceId === practiceId &&
      (wholePractice || coveredTasks.some((t) => t.requirementId === r.id)),
  );
  const visibleAppIds = new Set(
    visibleRequirements.flatMap((r) => r.applicationIds),
  );
  const requirements = visibleRequirements.map((r) => {
    const latest = newest(s, r.id),
      approved = approvedVersion(s, r.id);
    const versions = s.versions
      .filter(
        (v) => v.requirementId === r.id || v.id === r.linkedEvidenceVersionId,
      )
      .sort(
        (a, b) => (a.contextOrder ?? a.number) - (b.contextOrder ?? b.number),
      )
      .map((v) => ({
        id: v.id,
        number: v.number,
        originRequirementId: v.originRequirementId,
        fileName: v.fileName,
        status: v.status,
        valid: v.valid,
        source: v.source,
        receivedAt: v.receivedAt,
        uploaderId: v.uploaderId,
        onBehalfOfId: v.onBehalfOfId,
        reviewedAt: v.reviewedAt,
        reviewerId: v.reviewerId,
      }));
    return {
      ...r,
      ...(r.purpose === "written-proof"
        ? {
            linkedEvidenceVersionId: approved?.id,
            proofState: approved ? "matched-current" : "pending-current-match",
          }
        : {}),
      status: approved
        ? "approved"
        : latest?.status === "pending"
          ? "pending-review"
          : latest?.status === "returned"
            ? "needs-update"
            : "requested",
      currentVersionId: latest?.id,
      approvedVersionId: approved?.id,
      versions,
    };
  });
  const applications = s.applications
    .filter(
      (a) =>
        a.practiceId === practiceId &&
        (wholePractice || visibleAppIds.has(a.id)),
    )
    .map((a) => ({
      id: a.id,
      practiceId: a.practiceId,
      provider: a.provider,
      ...(a.providerType ? { providerType: a.providerType } : {}),
      ...(a.providerId ? { providerId: a.providerId } : {}),
      payer: a.payer,
      ...(a.payerId ? { payerId: a.payerId } : {}),
      state: a.state,
      status: a.status,
      paused: !!a.pause,
      readiness: wholePractice
        ? readiness(s, a.id)
        : {
            approved: 0,
            total: 0,
            ready: false,
            blockers: [
              "Full application readiness is outside this temporary task scope.",
            ],
          },
      ...(s.payer && (wholePractice || visibleAppIds.has(a.id))
        ? { lifecycle: payerProjection(s, a.id, actor.role !== "client") }
        : {}),
    }));
  const events = s.events.filter(
    (e) =>
      e.practiceId === practiceId &&
      (wholePractice ||
        (e.requirementId &&
          visibleRequirements.some((r) => r.id === e.requirementId))),
  );
  const history = events
    .filter((e) => e.clientVisible)
    .map((e) => {
      // Display-only attribution/context for an already client-visible, authorized record.
      // Never forward the internal event details, identity IDs, schedules or staff notes.
      const requirement = visibleRequirements.find(
        (r) => r.id === e.requirementId,
      );
      const scoped = applications.filter(
        (a) =>
          a.id === e.applicationId ||
          requirement?.applicationIds.includes(a.id),
      );
      const actorName = s.identities.find((a) => a.id === e.actorId)?.name;
      return {
        id: e.id,
        at: e.occurredAt,
        occurredAt: e.occurredAt,
        recordedAt: e.recordedAt,
        summary: e.summary,
        displayContext: {
          headline:
            (
              {
                "document.requested": "A document is requested.",
                "document.received": "Your document was received.",
                "document.reviewed": "Your document was reviewed.",
                "document.returned": "An updated copy is needed.",
                "document.pending-voided": "A replacement copy is needed.",
                "support.opened": "Your conversation has started.",
                "support.replied": "Your conversation has a reply.",
                "support.reopened": "Your conversation is open again.",
                "support.resolved": "Your conversation is closed.",
                "payer.followup-completed": "A payer follow-up is recorded.",
                "payer.outcome-recorded": "An enrollment decision is recorded.",
                "payer.activated": "Participation is now effective.",
              } as Record<string, string>
            )[e.type] ?? "A saved update.",
          category: e.type.startsWith("document.")
            ? "document"
            : e.type.startsWith("support.")
              ? "support"
              : "enrollment",
          applicationIds: scoped.map((a) => a.id),
          providers: [...new Set(scoped.map((a) => a.provider))],
          payers: [...new Set(scoped.map((a) => a.payer))],
          ...(requirement
            ? {
                documentTitle: requirement.title,
                requirementId: requirement.id,
              }
            : {}),
          ...(actorName ? { actorName } : {}),
        },
        ...(e.clientDetails ? { clientDetails: e.clientDetails } : {}),
        ...(e.reference ? { reference: e.reference } : {}),
      };
    });
  const base = {
    actor: { id: actor.id, name: actor.name, role: actor.role },
    practice: {
      id: practice.id,
      name: practice.name,
      ownerId: practice.ownerId,
      timeZone: practice.timeZone,
      ...(s.identities.find((a) => a.id === practice.ownerId)
        ? {
            ownerName: s.identities.find((a) => a.id === practice.ownerId)!
              .name,
          }
        : {}),
    },
    requirements,
    applications,
    milestones: wholePractice
      ? applications.flatMap((a) => [
          {
            id: `${a.id}:received`,
            title: "Required files received",
            complete: s.requirements
              .filter(
                (r) =>
                  r.applicationIds.includes(a.id) &&
                  r.requiredForSubmission !== false,
              )
              .every((r) => !!newest(s, r.id)),
            applicationId: a.id,
          },
          {
            id: `${a.id}:reviewed`,
            title: "Required files reviewed",
            complete:
              a.readiness.total > 0 &&
              a.readiness.approved === a.readiness.total,
            applicationId: a.id,
          },
          ...(s.payer
            ? [
                {
                  id: `${a.id}:sent`,
                  title: "Actual application sent",
                  complete: s.payer.submissions.some(
                    (x) => x.applicationId === a.id,
                  ),
                  applicationId: a.id,
                },
                {
                  id: `${a.id}:effective`,
                  title: "Verified final participation effective",
                  complete:
                    payerProjection(s, a.id, false).effective.state ===
                    "active",
                  applicationId: a.id,
                },
              ]
            : []),
        ])
      : [],
    history,
    tasks: s.tasks
      .filter(
        (t) =>
          t.practiceId === practiceId &&
          (wholePractice || coveredTasks.some((c) => c.id === t.id)) &&
          (actor.role !== "client" ||
            ![
              "followup",
              "activation",
              "resolution",
              "supplemental",
              "renewal",
            ].includes(t.kind)),
      )
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        kind: t.kind,
      })),
    threads: s.threads
      .filter(
        (t) =>
          t.practiceId === practiceId &&
          (wholePractice || coveredTasks.some((c) => c.threadId === t.id)),
      )
      .map((t) => ({
        id: t.id,
        subject: t.subject,
        status: t.status,
        ...(t.applicationId ? { applicationId: t.applicationId } : {}),
        actionLinks: visibleActionLinks(s, actor, t, operationsContext()),
        messages: t.messages.map((m) => ({
          id: m.id,
          actorName: actorFor(s, m.actorId).name,
          text: m.text,
          at: m.at,
        })),
      })),
    notifications: s.notices
      .filter(
        (n) =>
          n.practiceId === practiceId &&
          (wholePractice ||
            visibleRequirements.some((r) => r.id === n.requirementId)),
      )
      .map((n) => ({
        id: n.id,
        kind: n.kind,
        state: n.state,
        channels: n.channels,
        requirementId: n.requirementId,
        at: n.at,
      })),
    revision: s.revision,
  };
  if (actor.role === "client") return base;
  const creditedEvents = events.filter((e) => e.actorId === actor.id);
  return {
    ...base,
    internalHistory: events,
    credit: {
      review: creditedEvents.filter((e) => e.credit === "review").length,
      followup: creditedEvents.filter((e) => e.credit === "followup").length,
      submission: creditedEvents.filter((e) => e.credit === "submission")
        .length,
      reportingTimeZone: "Asia/Karachi",
    },
    operations: {
      ...responsibilitiesProjection(
        s,
        actor,
        practiceId,
        wholePractice,
        coveredTasks.map((t) => t.id),
      ),
      ...(wholePractice
        ? renewalProjection(s, practiceId, true, actor.role === "admin")
        : {}),
    },
    settings: s.settings,
    ...(actor.role === "admin"
      ? {
          effects: s.effects.filter((j) => j.practiceId === practiceId),
          failureReports: s.failureReports.filter((f) =>
            s.effects.some(
              (j) => j.id === f.jobId && j.practiceId === practiceId,
            ),
          ),
        }
      : {}),
  };
}

function lifecycleContext(): LifecycleContext {
  return { authorize, readiness, event, nextId, requestNotice };
}
function operationsContext(): OperationsContext {
  return { authorize, event, nextId, approvedVersion };
}
function renewalContext(): RenewalContext {
  return {
    authorize,
    event,
    nextId,
    approvedEvidence(s, app, versionId) {
      const sent = approvedEvidence(s, app, versionId),
        r = s.requirements.find((r) => r.id === sent.requirementId);
      if (
        r?.purpose === "written-proof" &&
        currentWrittenProofVersion(s, r.id)?.id !== versionId
      )
        fail(
          "INVALID_EVIDENCE",
          "Renewal reliance requires the accepted current written-proof match, not a file approval or superseded match.",
        );
      return sent;
    },
  };
}
export function resolveActionLink(
  s: State,
  actorId: string,
  threadId: string,
  linkId: string,
) {
  return resolveLinkedAction(
    s,
    actorFor(s, actorId),
    threadId,
    linkId,
    operationsContext(),
  );
}
export function advanceLocalClock(s: State, rt: Runtime) {
  const advanced = advancePayerClock(s, rt, lifecycleContext());
  const state = structuredClone(advanced.state),
    changed = tickRenewalAdminNotices(state, rt, renewalContext());
  if (changed) state.revision++;
  return {
    state: changed ? state : advanced.state,
    changed: advanced.changed || changed,
  };
}
