import {
  DomainError,
  type Application,
  type Command,
  type Event,
  type Identity,
  type Runtime,
  type State,
  type Task,
} from "./model.js";
import {
  emptyOperationsState,
  type RenewalEpisode,
  type RenewalWork,
} from "./operations-model.js";
import type { SentVersion } from "./lifecycle-model.js";
import { instant, staffCreditDay } from "./time.js";

/** In-memory domain operations only. The caller owns transaction/clone, persistence and revision. */
export interface RenewalContext {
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
  approvedEvidence(s: State, app: Application, versionId: string): SentVersion;
}
function fail(code: string, message: string): never {
  throw new DomainError(code, message);
}
function text(c: Command, key: string, max = 300): string {
  const value = c[key];
  if (typeof value !== "string" || !value.trim() || value.length > max)
    fail("INVALID_INPUT", `${key} is required (max ${max}).`);
  return value.trim();
}
function optional(c: Command, key: string, max = 300): string | undefined {
  return c[key] === undefined || c[key] === null || c[key] === ""
    ? undefined
    : text(c, key, max);
}
function optionalInstant(c: Command, key: string): string | undefined {
  return c[key] === undefined || c[key] === null || c[key] === ""
    ? undefined
    : instant(c[key], key);
}
function appFor(s: State, id: string): Application {
  return (
    s.applications.find((app) => app.id === id) ??
    fail("NOT_FOUND", "Application not found.")
  );
}
function practiceFor(s: State, id: string) {
  return (
    s.practices.find((practice) => practice.id === id) ??
    fail("NOT_FOUND", "Practice not found.")
  );
}
function episodeFor(s: State, id: string): RenewalEpisode {
  return (
    s.operations?.renewals.find((episode) => episode.id === id) ??
    fail("NOT_FOUND", "Renewal episode not found.")
  );
}
function enabled(s: State, practiceId: string): boolean {
  return s.operations?.maintenanceByPractice[practiceId]?.enabled === true;
}
function store(s: State) {
  return (s.operations ??= emptyOperationsState());
}
function evidence(s: State, c: Command, app: Application, ctx: RenewalContext) {
  const reference = optional(c, "reference", 200),
    versionId = optional(c, "versionId", 100);
  if (!reference && !versionId)
    fail(
      "PROOF_REQUIRED",
      "Renewal facts and work need an actual reference or valid reviewed document in this application scope.",
    );
  const proofSnapshot = versionId
    ? structuredClone(ctx.approvedEvidence(s, app, versionId))
    : undefined;
  return {
    ...(reference ? { reference } : {}),
    ...(versionId ? { versionId } : {}),
    ...(proofSnapshot ? { proofSnapshot } : {}),
  };
}
/** Calendar months retain the exact UTC day and clock time; no end-of-month substitution. */
function monthDue(sourceAt: string, cycleMonths: number): string {
  const source = new Date(sourceAt),
    targetMonth = source.getUTCMonth() + cycleMonths;
  const expectedYear = source.getUTCFullYear() + Math.floor(targetMonth / 12);
  const expectedMonth = targetMonth % 12;
  const due = new Date(sourceAt);
  due.setUTCFullYear(expectedYear, expectedMonth, source.getUTCDate());
  if (
    !Number.isFinite(due.getTime()) ||
    expectedYear > 9999 ||
    due.getUTCFullYear() !== expectedYear ||
    due.getUTCMonth() !== expectedMonth ||
    due.getUTCDate() !== source.getUTCDate()
  ) {
    fail(
      "DATE_BASIS_REQUIRED",
      "The supplied month cycle has no exact same UTC day. Supply the evidenced explicit due date; do not assume an end-of-month rule.",
    );
  }
  return due.toISOString();
}
function taskForEpisode(
  s: State,
  episode: RenewalEpisode,
  taskId?: string,
): Task {
  const id = taskId ?? episode.taskId;
  const task = s.tasks.find(
    (task) =>
      task.id === id &&
      task.kind === "renewal" &&
      task.episodeId === episode.id &&
      task.practiceId === episode.practiceId &&
      task.applicationId === episode.applicationId,
  );
  return (
    task ??
    fail(
      "TASK_REQUIRED",
      "Start the renewal episode and use its exact renewal task.",
    )
  );
}
function sameWork(
  work: RenewalWork,
  when: string,
  summary: string,
  proof: { reference?: string; versionId?: string },
): boolean {
  return (
    work.occurredAt === when &&
    work.summary === summary &&
    work.reference === proof.reference &&
    work.versionId === proof.versionId
  );
}

export function executeRenewal(
  s: State,
  c: Command,
  rt: Runtime,
  actor: Identity,
  ctx: RenewalContext,
): Record<string, unknown> {
  if (c.type === "maintenance.set") {
    const practiceId = text(c, "practiceId", 100);
    practiceFor(s, practiceId);
    ctx.authorize(s, actor, practiceId, undefined, true);
    if (actor.role !== "admin")
      fail(
        "FORBIDDEN",
        "Only an authorized administrator may enable or disable maintenance.",
      );
    if (typeof c.enabled !== "boolean")
      fail("INVALID_INPUT", "enabled must be explicitly true or false.");
    const reason = text(c, "reason"),
      prior = s.operations?.maintenanceByPractice[practiceId];
    if (prior?.enabled === c.enabled && prior.reason === reason)
      return { practiceId, state: c.enabled ? "enabled" : "disabled" };
    store(s).maintenanceByPractice[practiceId] = {
      enabled: c.enabled,
      changedAt: instant(rt.now(), "now"),
      changedBy: actor.id,
      reason,
    };
    ctx.event(
      s,
      rt,
      actor,
      practiceId,
      "maintenance.changed",
      c.enabled
        ? "Maintenance work enabled for this practice."
        : "Maintenance work held for this practice.",
      {
        clientVisible: false,
        credit: null,
        details: {
          enabled: c.enabled,
          reason,
          previousEnabled: prior?.enabled ?? false,
          pendingTasksPreserved: true,
        },
      },
    );
    return { practiceId, state: c.enabled ? "enabled" : "disabled" };
  }
  if (c.type === "renewal.record") {
    const app = appFor(s, text(c, "applicationId", 100));
    ctx.authorize(s, actor, app.practiceId, undefined, true);
    const episodeKey = text(c, "episodeKey", 160),
      proof = evidence(s, c, app, ctx);
    const sourceAt = optionalInstant(c, "sourceAt"),
      explicitDue = optionalInstant(c, "dueAt"),
      remindAdminAt = optionalInstant(c, "remindAdminAt");
    let cycleMonths: number | undefined;
    if (c.cycleMonths !== undefined) {
      if (
        typeof c.cycleMonths !== "number" ||
        !Number.isSafeInteger(c.cycleMonths) ||
        c.cycleMonths <= 0
      )
        fail(
          "INVALID_INPUT",
          "cycleMonths must be a supplied positive whole number; no default cycle is inferred.",
        );
      cycleMonths = c.cycleMonths;
    }
    let calculationBasis: "utc-calendar-months" | undefined;
    if (c.calculationBasis !== undefined) {
      if (c.calculationBasis !== "utc-calendar-months")
        fail(
          "DATE_BASIS_REQUIRED",
          "Declare the supported evidenced calculation basis explicitly; no calendar policy is inferred.",
        );
      calculationBasis = c.calculationBasis;
    }
    if (
      !explicitDue &&
      sourceAt &&
      cycleMonths !== undefined &&
      calculationBasis !== "utc-calendar-months"
    )
      fail(
        "DATE_BASIS_REQUIRED",
        "Month calculation needs an explicit evidenced utc-calendar-months declaration or a supplied explicit due date.",
      );
    const dueAt =
      explicitDue ??
      (sourceAt && cycleMonths !== undefined
        ? monthDue(sourceAt, cycleMonths)
        : undefined);
    const dateBasis = explicitDue
      ? "explicit"
      : dueAt
        ? "calendar-months"
        : "unknown";
    const prior = s.operations?.renewals.find(
      (episode) =>
        episode.applicationId === app.id && episode.episodeKey === episodeKey,
    );
    if (prior) {
      if (
        prior.reference !== proof.reference ||
        prior.versionId !== proof.versionId ||
        prior.sourceAt !== sourceAt ||
        prior.cycleMonths !== cycleMonths ||
        prior.dueAt !== dueAt ||
        prior.remindAdminAt !== remindAdminAt ||
        prior.dateBasis !== dateBasis ||
        prior.calculationBasis !== calculationBasis
      )
        fail(
          "SOURCE_EVENT_CONFLICT",
          "This renewal episode already has different recorded facts. Preserve the original; do not rewrite historical renewal data.",
        );
      return {
        practiceId: app.practiceId,
        episodeId: prior.id,
        state: "already-recorded",
      };
    }
    if (remindAdminAt && actor.role !== "admin")
      fail(
        "FORBIDDEN",
        "Only admin may configure an automated admin reminder. Staff may record supported renewal facts without scheduling delivery.",
      );
    const episode: RenewalEpisode = {
      id: ctx.nextId(s, "renewal"),
      practiceId: app.practiceId,
      applicationId: app.id,
      episodeKey,
      recordedAt: instant(rt.now(), "now"),
      recordedBy: actor.id,
      ...proof,
      ...(sourceAt ? { sourceAt } : {}),
      ...(cycleMonths !== undefined ? { cycleMonths } : {}),
      ...(calculationBasis ? { calculationBasis } : {}),
      ...(dueAt ? { dueAt } : {}),
      ...(remindAdminAt ? { remindAdminAt } : {}),
      dateBasis,
      workCycle: 0,
      workLog: [],
      originalEnrollment: {
        status: app.status,
        ...(app.submittedAt ? { submittedAt: app.submittedAt } : {}),
      },
    };
    store(s).renewals.push(episode);
    ctx.event(
      s,
      rt,
      actor,
      app.practiceId,
      "renewal.recorded",
      "Evidence-supported renewal episode recorded.",
      {
        applicationId: app.id,
        clientVisible: false,
        credit: null,
        ...(proof.reference ? { reference: proof.reference } : {}),
        details: {
          episodeId: episode.id,
          dateBasis,
          calculationBasis: calculationBasis ?? null,
          sourceAt: sourceAt ?? null,
          cycleMonths: cycleMonths ?? null,
          dueAt: dueAt ?? null,
          remindAdminAt: remindAdminAt ?? null,
          originalEnrollment: structuredClone(episode.originalEnrollment),
          ...proof,
        },
      },
    );
    return {
      practiceId: app.practiceId,
      episodeId: episode.id,
      state: "recorded",
    };
  }
  if (c.type === "renewal.schedule-admin-reminder") {
    const episode = episodeFor(s, text(c, "episodeId", 100));
    ctx.authorize(s, actor, episode.practiceId, undefined, true);
    if (actor.role !== "admin")
      fail(
        "FORBIDDEN",
        "Only an authorized administrator may configure automated renewal reminders.",
      );
    const at = instant(c.remindAdminAt, "remindAdminAt"),
      reason = text(c, "reason"),
      previous = episode.adminReminderSchedule;
    if (previous?.at === at && previous.reason === reason)
      return {
        practiceId: episode.practiceId,
        episodeId: episode.id,
        state: "scheduled",
      };
    if (
      s.operations?.adminNotices.some(
        (notice) => notice.episodeId === episode.id,
      )
    )
      fail(
        "REMINDER_ALREADY_RECORDED",
        "This episode already has its admin reminder. A repeat cadence or new notice cycle is not inferred.",
      );
    episode.adminReminderSchedule = {
      at,
      changedAt: instant(rt.now(), "now"),
      changedBy: actor.id,
      reason,
    };
    ctx.event(
      s,
      rt,
      actor,
      episode.practiceId,
      "renewal.admin-reminder-scheduled",
      "Local admin renewal reminder schedule configured.",
      {
        applicationId: episode.applicationId,
        clientVisible: false,
        credit: null,
        details: {
          episodeId: episode.id,
          at,
          previousAt: previous?.at ?? episode.remindAdminAt ?? null,
          reason,
          delivery: "local-simulation",
        },
      },
    );
    return {
      practiceId: episode.practiceId,
      episodeId: episode.id,
      state: "scheduled",
    };
  }
  if (c.type === "renewal.start") {
    const episode = episodeFor(s, text(c, "episodeId", 100));
    ctx.authorize(s, actor, episode.practiceId, undefined, true);
    if (!enabled(s, episode.practiceId))
      fail(
        "MAINTENANCE_DISABLED",
        "Tracking and admin reminders may continue, but staff renewal work requires explicit per-practice maintenance enablement.",
      );
    const open = s.tasks.filter(
      (task) =>
        task.kind === "renewal" &&
        task.episodeId === episode.id &&
        task.status === "open",
    );
    if (open.length > 1)
      fail(
        "TASK_CONFLICT",
        "Multiple pending renewal tasks require an explicit correction; historical tasks are not silently merged.",
      );
    const existing = open[0];
    if (existing)
      return {
        practiceId: episode.practiceId,
        episodeId: episode.id,
        taskId: existing.id,
        state: "pending",
      };
    const practice = practiceFor(s, episode.practiceId),
      app = appFor(s, episode.applicationId);
    if (app.pause)
      fail(
        "WORK_PAUSED",
        "Future renewal work is paused for this application scope.",
      );
    episode.workCycle++;
    const task: Task = {
      id: ctx.nextId(s, "task-renewal"),
      practiceId: episode.practiceId,
      applicationId: episode.applicationId,
      episodeId: episode.id,
      maintenanceRequired: true,
      kind: "renewal",
      title: `Renewal work · ${app.provider} · ${app.payer}`,
      ownerId: practice.ownerId,
      status: "open",
      ...(episode.dueAt ? { dueAt: episode.dueAt } : {}),
    };
    s.tasks.push(task);
    episode.taskId = task.id;
    ctx.event(
      s,
      rt,
      actor,
      episode.practiceId,
      "renewal.started",
      "A specific renewal work cycle was started.",
      {
        applicationId: episode.applicationId,
        clientVisible: false,
        credit: null,
        details: {
          episodeId: episode.id,
          taskId: task.id,
          workCycle: episode.workCycle,
          dueAt: episode.dueAt ?? null,
        },
      },
    );
    return {
      practiceId: episode.practiceId,
      episodeId: episode.id,
      taskId: task.id,
      state: "pending",
    };
  }
  if (c.type === "renewal.record-work") {
    const episode = episodeFor(s, text(c, "episodeId", 100)),
      task = taskForEpisode(s, episode, optional(c, "taskId", 100));
    ctx.authorize(s, actor, episode.practiceId, task.id, true);
    if (!enabled(s, episode.practiceId))
      fail(
        "MAINTENANCE_DISABLED",
        "Maintenance is disabled. Pending work, deadlines and history remain held and intact.",
      );
    const app = appFor(s, episode.applicationId),
      when = instant(c.occurredAt, "occurredAt");
    if (app.pause)
      fail(
        "WORK_PAUSED",
        "Future renewal work is paused for this application scope.",
      );
    if (Date.parse(when) > Date.parse(instant(rt.now(), "now")))
      fail(
        "INVALID_TIME",
        "Actual renewal work cannot be recorded in the future.",
      );
    const summary = text(c, "summary"),
      proof = evidence(s, c, app, ctx);
    const prior = episode.workLog.find((work) => work.taskId === task.id);
    if (prior) {
      if (!sameWork(prior, when, summary, proof))
        fail(
          "SOURCE_EVENT_CONFLICT",
          "This renewal task already has different completed work facts. Start an explicit new work cycle for new actual work.",
        );
      return {
        practiceId: episode.practiceId,
        episodeId: episode.id,
        taskId: task.id,
        workId: prior.id,
        state: "already-recorded",
      };
    }
    if (task.status !== "open" || task.id !== episode.taskId)
      fail(
        "TASK_COMPLETE",
        "Use the pending task from an explicitly started current renewal work cycle.",
      );
    const work: RenewalWork = {
      id: ctx.nextId(s, "renewal-work"),
      taskId: task.id,
      cycle: episode.workCycle,
      actorId: actor.id,
      occurredAt: when,
      recordedAt: instant(rt.now(), "now"),
      summary,
      ...proof,
    };
    episode.workLog.push(work);
    task.status = "complete";
    task.completedBy = actor.id;
    task.completedAt = when;
    ctx.event(
      s,
      rt,
      actor,
      episode.practiceId,
      "renewal.work-recorded",
      summary,
      {
        applicationId: episode.applicationId,
        occurredAt: when,
        clientVisible: false,
        credit: null,
        ...(proof.reference ? { reference: proof.reference } : {}),
        details: {
          episodeId: episode.id,
          workId: work.id,
          taskId: task.id,
          workCycle: work.cycle,
          staffCreditDay: staffCreditDay(when),
          ...proof,
        },
      },
    );
    return {
      practiceId: episode.practiceId,
      episodeId: episode.id,
      taskId: task.id,
      workId: work.id,
      state: "completed",
    };
  }
  return fail("UNKNOWN_COMMAND", "Unknown renewal operation.");
}

/** Derived visibility only; no maintenance, proof, scheduling or business facts are altered. */
export function renewalProjection(
  s: State,
  practiceId: string,
  staff: boolean,
  admin = false,
) {
  if (!staff) return undefined;
  const maintenanceEnabled = enabled(s, practiceId),
    config = s.operations?.maintenanceByPractice[practiceId];
  return {
    maintenanceEnabled,
    ...(config ? { maintenance: structuredClone(config) } : {}),
    renewals: (s.operations?.renewals ?? [])
      .filter((episode) => episode.practiceId === practiceId)
      .map((episode) => ({
        ...structuredClone(episode),
        maintenanceHeld:
          !maintenanceEnabled &&
          s.tasks.some(
            (task) => task.episodeId === episode.id && task.status === "open",
          ),
      })),
    ...(admin
      ? {
          adminNotices: structuredClone(
            (s.operations?.adminNotices ?? []).filter(
              (notice) => notice.practiceId === practiceId,
            ),
          ),
        }
      : {}),
  };
}

/** Explicit local admin reminder only. Does not create staff tasks, effects, outreach or sales. */
export function tickRenewalAdminNotices(
  s: State,
  rt: Runtime,
  ctx: RenewalContext,
): boolean {
  if (!s.operations) return false;
  const now = instant(rt.now(), "now");
  let changed = false;
  for (const episode of s.operations.renewals) {
    const reminderAt =
      episode.adminReminderSchedule?.at ?? episode.remindAdminAt;
    if (
      !episode.dueAt ||
      !reminderAt ||
      Date.parse(instant(reminderAt, "remindAdminAt")) > Date.parse(now) ||
      s.operations.adminNotices.some(
        (notice) => notice.episodeId === episode.id,
      )
    )
      continue;
    // The due date must be an actual known valid instant, including overdue cases.
    instant(episode.dueAt, "dueAt");
    s.operations.adminNotices.push({
      id: ctx.nextId(s, "renewal-admin-notice"),
      episodeId: episode.id,
      practiceId: episode.practiceId,
      applicationId: episode.applicationId,
      at: now,
      kind: "renewal-admin",
      state: "simulated",
    });
    let system = s.identities.find(
      (actor) => actor.id === "system-local-renewal",
    );
    if (system && system.role !== "system")
      fail(
        "SYSTEM_CONTEXT_REQUIRED",
        "The local reminder audit actor has invalid authority.",
      );
    if (!system) {
      system = {
        id: "system-local-renewal",
        name: "Local renewal reminder service",
        role: "system",
        practiceIds: [],
      };
      s.identities.push(system);
    }
    ctx.event(
      s,
      rt,
      system,
      episode.practiceId,
      "renewal.admin-reminder-simulated",
      "Local admin renewal reminder recorded.",
      {
        applicationId: episode.applicationId,
        clientVisible: false,
        credit: null,
        details: {
          episodeId: episode.id,
          dueAt: episode.dueAt,
          remindAdminAt: reminderAt,
          delivery: "local-simulation",
        },
      },
    );
    changed = true;
  }
  return changed;
}
