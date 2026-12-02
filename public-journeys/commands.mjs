// Fixed transport mapping only. Availability and every business gate belong to the server.
export function buildCommand(action, values, context) {
  const { actorId, key } = context;
  const base = { actorId, key };
  const target = action.targetId;
  const task = action.taskId ? { taskId: action.taskId } : {};
  const value = (name) => String(values[name] ?? "");
  const instant = (name) => {
    const source = value(name);
    if (!source || !Number.isFinite(Date.parse(source)))
      throw new Error(
        `${name} needs an explicit ISO timestamp with UTC Z or offset.`,
      );
    if (!/(Z|[+-]\d\d:\d\d)$/.test(source))
      throw new Error(`${name} needs an explicit UTC Z or offset.`);
    return source;
  };
  switch (action.kind) {
    case "document.upload":
    case "document.external-upload":
      return {
        ...base,
        ...task,
        type: "upload",
        requirementId: action.requirementId ?? target,
        source: action.kind === "document.upload" ? "portal" : "email",
        fileName: "synthetic-journey-sample.txt",
        receivedAt: instant("receivedAt"),
        syntheticContent: `SYNTHETIC LOCAL JOURNEY FIXTURE ONLY\n${value("sampleText")}\nFixture identity: ${value("fixtureId")}\nNo real document data.\n`,
      };
    case "document.request":
      return {
        ...base,
        ...task,
        type: "request",
        requirementId: action.requirementId ?? target,
      };
    case "document.approve":
    case "document.return":
      return {
        ...base,
        ...task,
        type: "review",
        requirementId: action.requirementId,
        versionId: target,
        decision: action.kind === "document.approve" ? "approved" : "returned",
        ...(value("reason") ? { reason: value("reason") } : {}),
      };
    case "application.submit":
      return {
        ...base,
        ...task,
        type: "payer.submit",
        applicationId: action.applicationId ?? target,
        occurredAt: instant("occurredAt"),
        method: value("method"),
        reference: value("reference"),
      };
    case "application.followup":
      return {
        ...base,
        ...task,
        type: "payer.followup.record",
        applicationId: action.applicationId ?? target,
        externalEventId: value("externalEventId"),
        occurredAt: instant("occurredAt"),
        channel: value("channel"),
        reference: value("reference"),
        summary: value("summary"),
        sourceSummary: value("sourceSummary"),
        nextAction: value("nextAction"),
        ...(value("nextFollowupAt")
          ? { nextFollowupAt: instant("nextFollowupAt") }
          : {}),
      };
    case "support.open":
      return {
        ...base,
        type: "support.open",
        practiceId: target,
        subject: value("subject"),
        text: value("text"),
        ...(value("applicationId")
          ? { applicationId: value("applicationId") }
          : {}),
      };
    case "support.reply":
      return {
        ...base,
        ...task,
        type: "support.reply",
        threadId: action.threadId ?? target,
        text: value("text"),
      };
    case "support.resolve":
      return {
        ...base,
        ...task,
        type: "support.resolve",
        threadId: action.threadId ?? target,
        reason: value("reason"),
      };
    case "support.reopen":
      return {
        ...base,
        type: "support.reopen",
        threadId: action.threadId ?? target,
      };
    case "effect.fail":
    case "effect.retry":
      return {
        ...base,
        type: "effect.run",
        jobId: action.jobId ?? target,
        simulateFailure: action.kind === "effect.fail",
      };
    case "local.audit-retry":
      return { ...base, type: "local.retry-activation", practiceId: target };
    default:
      throw new Error("This action has no enabled local transport mapping.");
  }
}
export const fieldsFor = (action, data) => {
  const field = (name, label, options = {}) => ({
    name,
    label,
    required: true,
    ...options,
  });
  const now = () => new Date().toISOString();
  switch (action.kind) {
    case "document.upload":
    case "document.external-upload":
      return [
        field("fixtureId", "Synthetic fixture identity", {
          value: crypto.randomUUID(),
          hidden: true,
        }),
        field("sampleText", "Synthetic sample text only", {
          value: "SYNTHETIC sample provided for local document review.",
          multiline: true,
          max: 1000,
        }),
        field("receivedAt", "Actual sample receipt time (explicit UTC ISO)", {
          value: now(),
          max: 40,
        }),
      ];
    case "document.approve":
    case "document.return":
      return [
        field("reason", "Synthetic review reason", {
          multiline: true,
          max: 500,
          required: action.kind === "document.return",
        }),
      ];
    case "application.submit":
      return [
        field("occurredAt", "Actual sent time (explicit UTC ISO)", {
          value: now(),
          max: 40,
        }),
        field("method", "Actual sending method", {
          choices: ["portal", "email", "phone", "mail"],
        }),
        field("reference", "Actual synthetic sending reference", { max: 200 }),
      ];
    case "application.followup":
      return [
        field("externalEventId", "Actual synthetic payer event identity", {
          max: 160,
        }),
        field("occurredAt", "Actual interaction time (explicit UTC ISO)", {
          value: now(),
          max: 40,
        }),
        field("channel", "Actual contact channel", {
          choices: ["phone", "email", "portal", "mail"],
        }),
        field("reference", "Actual synthetic payer reference", { max: 200 }),
        field("summary", "Client-safe completed update summary", {
          required: false,
          multiline: true,
          max: 300,
        }),
        field("sourceSummary", "Synthetic source context (internal)", {
          multiline: true,
          max: 300,
        }),
        field("nextAction", "Specific next action (internal)", {
          multiline: true,
          max: 300,
        }),
        field(
          "nextFollowupAt",
          "Explicit next date (internal, UTC ISO, optional)",
          { required: false, max: 40 },
        ),
      ];
    case "support.open":
      return [
        field("subject", "Synthetic conversation subject", { max: 160 }),
        field("applicationId", "Application context (optional)", {
          required: false,
          choices: [
            { value: "", label: "Practice question" },
            ...(data.applications ?? []).map((app) => ({
              value: app.id,
              label: `${app.provider} / ${app.payer}`,
            })),
          ],
        }),
        field("text", "Synthetic message", { multiline: true, max: 2000 }),
      ];
    case "support.reply":
      return [field("text", "Synthetic reply", { multiline: true, max: 2000 })];
    case "support.resolve":
      return [
        field("reason", "Explicit resolution reason", {
          multiline: true,
          max: 500,
        }),
      ];
    default:
      return [];
  }
};
