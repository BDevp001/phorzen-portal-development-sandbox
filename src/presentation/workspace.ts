import { DomainError, type State, type Identity } from "../domain/model.js";
import { actorFor, authorize, view } from "../domain/service.js";

export type Screen =
  | "tasks"
  | "documents"
  | "applications"
  | "activity"
  | "support"
  | "outbox"
  | "configuration";
export interface WorkspaceOptions {
  practiceId?: string;
  screen?: string;
  auditBlocked?: boolean;
}
export interface JourneyAction {
  id: string;
  kind: string;
  label: string;
  targetId: string;
  requirementId?: string;
  applicationId?: string;
  threadId?: string;
  jobId?: string;
  taskId?: string;
}
const screenTitles: Record<Screen, string> = {
  tasks: "Current work",
  documents: "Documents",
  applications: "Applications",
  activity: "Activity history",
  support: "Support conversations",
  outbox: "Simulated notification outbox",
  configuration: "Local configuration",
};
const policyGates = ["N02", "O03", "Q06", "R06", "T07"];
function permitted(
  s: State,
  actor: Identity,
  practiceId: string,
  taskId?: string,
  staffOnly = false,
) {
  try {
    authorize(s, actor, practiceId, taskId, staffOnly);
    return true;
  } catch (error) {
    if (error instanceof DomainError && error.code === "FORBIDDEN")
      return false;
    throw error;
  }
}
/** A disposable presentation projection. Domain commands remain the authority. */
export function workspace(
  s: State,
  actorId: string,
  options: WorkspaceOptions = {},
) {
  const actor = actorFor(s, actorId);
  if (actor.role === "system")
    throw new DomainError(
      "FORBIDDEN",
      "System services are not public local workspaces.",
    );
  const authorizedPracticeChoices = s.practices.flatMap((practice) => {
    try {
      view(s, actor.id, practice.id);
      return [{ id: practice.id, name: practice.name }];
    } catch (error) {
      if (error instanceof DomainError && error.code === "FORBIDDEN") return [];
      throw error;
    }
  });
  const practiceId = options.practiceId ?? authorizedPracticeChoices[0]?.id;
  if (
    !practiceId ||
    !authorizedPracticeChoices.some((practice) => practice.id === practiceId)
  )
    throw new DomainError(
      "FORBIDDEN",
      "Select a currently authorized local practice.",
    );
  const screens: Screen[] =
    actor.role === "client"
      ? ["documents", "applications", "activity", "support"]
      : [
          "tasks",
          "documents",
          "applications",
          "support",
          ...(actor.role === "admin"
            ? (["outbox", "configuration"] as Screen[])
            : []),
        ];
  const requested = options.screen ?? screens[0]!;
  if (!screens.includes(requested as Screen))
    throw new DomainError(
      "FORBIDDEN",
      "This screen is unavailable to the current role.",
    );
  const screen = requested as Screen,
    data = view(s, actor.id, practiceId),
    actions: JourneyAction[] = [];
  const wholeStaff = permitted(s, actor, practiceId, undefined, true);
  function add(
    kind: string,
    label: string,
    targetId: string,
    context: Omit<JourneyAction, "id" | "kind" | "label" | "targetId"> = {},
  ) {
    actions.push({
      id: `${kind}:${targetId}`,
      kind,
      label,
      targetId,
      ...context,
    });
  }
  if (screen === "documents" || screen === "tasks")
    for (const r of data.requirements) {
      const current = s.versions.find(
          (version) => version.id === r.currentVersionId,
        ),
        pending = current?.status === "pending";
      const paused =
        r.applicationIds.length > 0 &&
        r.applicationIds.every(
          (id) => !!s.applications.find((app) => app.id === id)?.pause,
        );
      if (!pending && !paused && permitted(s, actor, practiceId, r.taskId)) {
        if (actor.role === "client")
          add("document.upload", "Add synthetic document", r.id, {
            requirementId: r.id,
            taskId: r.taskId,
          });
        else
          add(
            "document.external-upload",
            "Add externally received synthetic document",
            r.id,
            { requirementId: r.id, taskId: r.taskId },
          );
      }
      if (permitted(s, actor, practiceId, r.taskId, true) && !paused) {
        if (!pending)
          add("document.request", "Request this document", r.id, {
            requirementId: r.id,
            taskId: r.taskId,
          });
        if (pending && current) {
          add("document.approve", "Approve this exact version", current.id, {
            requirementId: r.id,
            taskId: r.taskId,
          });
          add("document.return", "Return this exact version", current.id, {
            requirementId: r.id,
            taskId: r.taskId,
          });
        }
      }
    }
  if ((screen === "applications" || screen === "tasks") && wholeStaff)
    for (const app of data.applications) {
      const actual = s.applications.find((item) => item.id === app.id)!;
      if (actual.pause) continue;
      if (
        app.readiness.ready &&
        actual.status === "Pending" &&
        !actual.submittedAt
      )
        add("application.submit", "Record actual first submission", app.id, {
          applicationId: app.id,
        });
      const followupTask = s.tasks.find(
        (task) =>
          task.practiceId === practiceId &&
          task.applicationId === app.id &&
          task.kind === "followup" &&
          task.status === "open",
      );
      add(
        "application.followup",
        "Record an actual proof-supported follow-up",
        app.id,
        {
          applicationId: app.id,
          ...(followupTask ? { taskId: followupTask.id } : {}),
        },
      );
    }
  if (screen === "tasks" && !wholeStaff && actor.role === "staff")
    for (const task of s.tasks.filter(
      (task) =>
        task.practiceId === practiceId &&
        task.kind === "followup" &&
        task.status === "open",
    )) {
      if (
        task.applicationId &&
        permitted(s, actor, practiceId, task.id, true) &&
        !s.applications.find((app) => app.id === task.applicationId)?.pause
      )
        add(
          "application.followup",
          "Record the covered task’s actual follow-up",
          task.applicationId,
          { applicationId: task.applicationId, taskId: task.id },
        );
    }
  if (screen === "support") {
    if (permitted(s, actor, practiceId))
      add("support.open", "Start a support conversation", practiceId);
    for (const thread of data.threads) {
      const actual = s.threads.find((item) => item.id === thread.id)!;
      if (thread.status === "resolved") {
        if (permitted(s, actor, practiceId))
          add("support.reopen", "Reopen this conversation", thread.id, {
            threadId: thread.id,
          });
      } else {
        if (permitted(s, actor, practiceId, actual.taskId))
          add("support.reply", "Reply in this conversation", thread.id, {
            threadId: thread.id,
            taskId: actual.taskId,
          });
        if (permitted(s, actor, practiceId, actual.taskId, true))
          add("support.resolve", "Resolve this conversation", thread.id, {
            threadId: thread.id,
            taskId: actual.taskId,
          });
      }
    }
  }
  if (screen === "outbox" && actor.role === "admin" && wholeStaff) {
    for (const job of s.effects.filter(
      (job) => job.practiceId === practiceId && job.state === "pending",
    )) {
      add("effect.fail", "Rehearse a local delivery failure", job.id, {
        jobId: job.id,
      });
      add("effect.retry", "Retry this simulated effect only", job.id, {
        jobId: job.id,
      });
    }
    if (options.auditBlocked)
      add(
        "local.audit-retry",
        "Retry eligible local jobs after persistence repair",
        practiceId,
      );
  }
  return {
    contractVersion: 1 as const,
    environment: {
      mode: "synthetic-local-only" as const,
      local: true,
      simulatedDelivery: true,
      productionConnections: false,
      realAuthentication: false,
      taskDistribution: false,
      policyGates: [...policyGates],
    },
    authorizedPracticeChoices,
    navigation: screens.map((id) => ({ id, label: screenTitles[id] })),
    screen: { id: screen, title: screenTitles[screen] },
    data,
    actions,
    ...(actor.role === "admin"
      ? { recovery: { auditBlocked: options.auditBlocked === true } }
      : {}),
  };
}
