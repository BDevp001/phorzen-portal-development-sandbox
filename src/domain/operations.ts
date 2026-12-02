import {
  DomainError,
  type State,
  type Command,
  type Runtime,
  type Identity,
  type Event,
  type Thread,
  type DocumentVersion,
} from "./model.js";
import type { SupportActionLink } from "./operations-model.js";
export interface OperationsContext {
  authorize(
    s: State,
    actor: Identity,
    practiceId: string,
    taskId?: string,
    staffOnly?: boolean,
  ): void;
  event(
    s: State,
    rt: Runtime,
    actor: Identity,
    practiceId: string,
    type: string,
    summary: string,
    extra?: Partial<Event>,
  ): Event;
  nextId(s: State, prefix: string): string;
  approvedVersion(s: State, requirementId: string): DocumentVersion | undefined;
}
const gates = [
  {
    code: "N02",
    state: "unimplemented",
    detail: "Waiting/staff-time policy is not inferred.",
  },
  {
    code: "O03",
    state: "unimplemented",
    detail: "Support follow-up mode is not inferred.",
  },
  {
    code: "Q06",
    state: "unimplemented",
    detail: "Activity-correction authority is not inferred.",
  },
  {
    code: "R06",
    state: "unimplemented",
    detail: "Ambiguous legacy-scope response is not inferred.",
  },
  {
    code: "T07",
    state: "unimplemented",
    detail: "Credential reveal remains unavailable.",
  },
];
function fail(code: string, message: string): never {
  throw new DomainError(code, message);
}
function text(c: Command, key: string, max = 500) {
  const v = c[key];
  if (typeof v !== "string" || !v.trim() || v.length > max)
    fail("INVALID_INPUT", `${key} is required.`);
  return v.trim();
}
function thread(s: State, id: string) {
  return (
    s.threads.find((t) => t.id === id) ??
    fail("NOT_FOUND", "Support thread not found.")
  );
}
function target(s: State, t: Thread, type: "requirement" | "task", id: string) {
  const item =
    type === "requirement"
      ? s.requirements.find((r) => r.id === id)
      : s.tasks.find((r) => r.id === id);
  if (!item || item.practiceId !== t.practiceId)
    fail("FORBIDDEN", "Action target is outside this thread’s practice.");
  const appIds =
    "applicationIds" in item
      ? item.applicationIds
      : item.applicationId
        ? [item.applicationId]
        : item.requirementId
          ? (s.requirements.find((r) => r.id === item.requirementId)
              ?.applicationIds ?? [])
          : [];
  if (t.applicationId && !appIds.includes(t.applicationId))
    fail(
      "CONTEXT_MISMATCH",
      "Action target does not match the thread’s application.",
    );
  return item;
}
export function executeOperations(
  s: State,
  c: Command,
  rt: Runtime,
  actor: Identity,
  ctx: OperationsContext,
): Record<string, unknown> {
  if (c.type !== "support.link-action")
    fail("COMMAND_DISABLED", "Operations command is not enabled.");
  const t = thread(s, text(c, "threadId", 100));
  ctx.authorize(s, actor, t.practiceId, t.taskId);
  const requested = text(c, "targetType", 30);
  if (requested !== "requirement" && requested !== "task")
    fail("INVALID_INPUT", "Only typed requirement/task targets are supported.");
  if (actor.role === "client" && requested === "task")
    fail(
      "FORBIDDEN",
      "Clients link their own document requirement, not internal staff tasks.",
    );
  let type: "requirement" | "task" = requested,
    id = text(c, "targetId", 100);
  const item = target(s, t, type, id);
  const taskId = "taskId" in item ? item.taskId : item.id;
  ctx.authorize(s, actor, t.practiceId, taskId);
  // A document-request task changes to review after receipt. Bind a client action
  // to its stable requirement so the saved link still opens the correct current state.
  if (
    type === "task" &&
    "kind" in item &&
    item.kind === "document" &&
    item.requirementId
  ) {
    type = "requirement";
    id = item.requirementId;
  }
  const normalized = target(s, t, type, id);
  ctx.authorize(
    s,
    actor,
    t.practiceId,
    "taskId" in normalized ? normalized.taskId : normalized.id,
  );
  const reason = text(c, "reason");
  const previous = t.actionLinks?.find(
    (l) => l.targetType === type && l.targetId === id,
  );
  if (previous) {
    if (previous.reason !== reason)
      fail(
        "SOURCE_EVENT_CONFLICT",
        "This link already has a different recorded reason; no implicit correction authority.",
      );
    return {
      practiceId: t.practiceId,
      threadId: t.id,
      linkId: previous.id,
      state: "linked",
    };
  }
  const link: SupportActionLink = {
    id: ctx.nextId(s, "action-link"),
    practiceId: t.practiceId,
    targetType: type,
    targetId: id,
    createdBy: actor.id,
    createdAt: rt.now(),
    reason,
  };
  (t.actionLinks ??= []).push(link);
  ctx.event(
    s,
    rt,
    actor,
    t.practiceId,
    "support.action-linked",
    "A support conversation was linked to its authorized action.",
    {
      details: {
        threadId: t.id,
        linkId: link.id,
        targetType: type,
        targetId: id,
        reason,
        requestedTargetType: requested,
        requestedTargetId: c.targetId,
      },
    },
  );
  return {
    practiceId: t.practiceId,
    threadId: t.id,
    linkId: link.id,
    state: "linked",
  };
}
export function resolveLinkedAction(
  s: State,
  actor: Identity,
  threadId: string,
  linkId: string,
  ctx: OperationsContext,
) {
  const t = thread(s, threadId);
  ctx.authorize(s, actor, t.practiceId, t.taskId);
  const link =
    t.actionLinks?.find((l) => l.id === linkId) ??
    fail("NOT_FOUND", "Action link not found in this conversation.");
  const item = target(s, t, link.targetType, link.targetId);
  if (link.targetType === "requirement" && "applicationIds" in item) {
    ctx.authorize(s, actor, t.practiceId, item.taskId);
    const task = s.tasks.find((x) => x.id === item.taskId);
    if (
      !task ||
      task.practiceId !== item.practiceId ||
      task.requirementId !== item.id
    )
      fail(
        "CONTEXT_MISMATCH",
        "Current document task does not match this requirement.",
      );
    const complete =
      !!ctx.approvedVersion(s, item.id) && task.status === "complete";
    const action =
      task.status !== "open"
        ? "view"
        : actor.role === "client"
          ? task.kind === "document"
            ? "upload"
            : "view"
          : task.kind === "review"
            ? "review"
            : "view";
    return {
      practiceId: t.practiceId,
      state: complete ? "complete" : "open",
      route: { screen: "documents", action, requirementId: item.id },
    };
  }
  if (!("kind" in item)) return fail("INVALID_INPUT", "Invalid task target.");
  if (actor.role === "client")
    fail("FORBIDDEN", "Internal staff actions are not client action links.");
  ctx.authorize(s, actor, t.practiceId, item.id, true);
  if (
    item.maintenanceRequired &&
    s.operations?.maintenanceByPractice[t.practiceId]?.enabled !== true
  )
    fail(
      "MAINTENANCE_DISABLED",
      "Maintenance work is not enabled for this practice.",
    );
  return {
    practiceId: t.practiceId,
    state: item.status,
    route: {
      screen: item.kind === "support" ? "support" : "staff-task",
      action: "view",
      taskId: item.id,
    },
  };
}
export function visibleActionLinks(
  s: State,
  actor: Identity,
  t: Thread,
  ctx: OperationsContext,
) {
  return (t.actionLinks ?? []).flatMap((link) => {
    try {
      resolveLinkedAction(s, actor, t.id, link.id, ctx);
      return [
        {
          id: link.id,
          targetType: link.targetType,
          targetId: link.targetId,
          ...(actor.role !== "client" ? { reason: link.reason } : {}),
        },
      ];
    } catch {
      return [];
    }
  });
}
export function responsibilitiesProjection(
  s: State,
  actor: Identity,
  practiceId: string,
  wholePractice: boolean,
  coveredTaskIds: string[],
) {
  const p = s.practices.find((p) => p.id === practiceId)!;
  const tasks = s.tasks.filter(
    (t) =>
      t.practiceId === practiceId &&
      (wholePractice || coveredTaskIds.includes(t.id)),
  );
  const events = s.events.filter(
    (e) =>
      e.practiceId === practiceId && (wholePractice || e.actorId === actor.id),
  );
  const maintenance =
    s.operations?.maintenanceByPractice[practiceId]?.enabled === true;
  const byActor = Object.fromEntries(
    s.identities
      .filter(
        (i) =>
          i.role === "staff" || i.role === "supervisor" || i.role === "admin",
      )
      .map((i) => [
        i.id,
        {
          review: events.filter(
            (e) => e.actorId === i.id && e.credit === "review",
          ).length,
          followup: events.filter(
            (e) => e.actorId === i.id && e.credit === "followup",
          ).length,
          submission: events.filter(
            (e) => e.actorId === i.id && e.credit === "submission",
          ).length,
          renewalActions:
            s.operations?.renewals
              .filter((r) => r.practiceId === practiceId)
              .flatMap((r) => r.workLog)
              .filter((w) => w.actorId === i.id).length ?? 0,
        },
      ]),
  );
  return {
    responsibilities: {
      ownerId: p.ownerId,
      openTasks: tasks
        .filter((t) => t.status === "open")
        .map((t) => ({
          id: t.id,
          kind: t.kind,
          ownerId: t.ownerId,
          maintenanceHeld: !!t.maintenanceRequired && !maintenance,
          ...(t.dueAt ? { dueAt: t.dueAt } : {}),
          ...(t.applicationId ? { applicationId: t.applicationId } : {}),
        })),
      myCompletedTaskIds: tasks
        .filter((t) => t.status === "complete" && t.completedBy === actor.id)
        .map((t) => t.id),
      actualCreditsByActor: wholePractice ? byActor : {},
    },
    policyGates: gates.map((g) => ({ ...g })),
    futureTaskDistribution: false,
  };
}
