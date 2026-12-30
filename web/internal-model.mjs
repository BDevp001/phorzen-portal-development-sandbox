const roles = new Set(["staff", "supervisor", "admin"]);
export const internalSegments = Object.freeze({
  overall: "Overall",
  document_approval: "Document Approval",
  submissions: "Submissions",
  provider_followups: "Provider Follow-Ups",
});
export const internalStatuses = Object.freeze({
  needs_action: "Needs Staff Action",
  waiting: "Waiting",
  completed: "Completed",
});
export const internalPriorities = Object.freeze({
  overdue: "Overdue",
  due_today: "Due today",
  waiting_on_client: "Waiting on client",
});

const pages = new Set([
  "dashboard",
  "performance",
  "practices",
  "actions",
  "documents",
  "submissions",
  "followups",
  "reporting",
  "lead-queue",
  "support",
  "insurance-taxonomy",
  "two-factor",
  "staff-management",
  "task-controls",
  "reminders-audit",
  "configuration",
  "settings",
  "application",
]);
const managementRoles = new Set(["supervisor", "admin"]);
const supervisorPages = new Set([
  "performance",
  "lead-queue",
  "insurance-taxonomy",
  "staff-management",
  "task-controls",
  "reminders-audit",
]);
const adminPages = new Set(["two-factor", "settings"]);
const allowedPage = (role, page) =>
  adminPages.has(page)
    ? role === "admin"
    : supervisorPages.has(page)
      ? managementRoles.has(role)
      : true;
const navigationFor = (role, canReassignLocally = false) =>
  role === "staff"
    ? [
        { page: "dashboard", label: "Dashboard" },
        { page: "practices", label: "My practices" },
        { page: "actions", label: "Action Tracker" },
        { page: "documents", label: "Documents" },
        { page: "submissions", label: "Submissions" },
        { page: "followups", label: "Follow-Ups" },
        { page: "reporting", label: "My reporting" },
        { page: "support", label: "Support" },
      ]
    : [
        { page: "dashboard", label: "Dashboard" },
        { page: "performance", label: "Performance" },
        { page: "practices", label: "Practices" },
        { page: "actions", label: "Action Tracker" },
        { page: "reporting", label: "Reporting" },
        { page: "lead-queue", label: "Lead Queue" },
        { page: "support", label: "Support" },
        { page: "insurance-taxonomy", label: "Insurances / Taxonomy" },
        { page: "staff-management", label: "Staff Management" },
        { page: "task-controls", label: "Task Controls" },
        { page: "reminders-audit", label: "Reminders / Audit" },
        ...(role === "admin"
          ? [
              { page: "two-factor", label: "2FA Requests" },
              { page: "configuration", label: "Staff & practice allocation" },
              { page: "settings", label: "Settings" },
            ]
          : canReassignLocally
            ? [{ page: "configuration", label: "Practice responsibility" }]
            : []),
      ];
const idPattern = /^[A-Za-z0-9_.:-]{1,150}$/;
export function internalRoute(hash, role) {
  if (!roles.has(role)) throw Error("INTERNAL_ROLE_REQUIRED");
  try {
    const [path, query, ...extra] = String(hash ?? "").split("?");
    if (extra.length) throw Error();
    const parts = path.replace(/^#\/?/, "").split("/").filter(Boolean),
      p = new URLSearchParams(query ?? "");
    if (parts[0] !== "internal") {
      if (parts[0] === "client") parts.shift();
      const legacy = {
        home: "dashboard",
        tasks: "actions",
        providers: "practices",
        documents: "documents",
        applications: "submissions",
        application: "application",
        activity: "reporting",
        support: "support",
        configuration: "configuration",
        menu: "dashboard",
      };
      const page = legacy[parts[0]] ?? "dashboard";
      return {
        page:
          !allowedPage(role, page) ||
          (page === "configuration" && !managementRoles.has(role))
            ? "dashboard"
            : page,
        ...(page === "application" && idPattern.test(parts[1] ?? "")
          ? { id: parts[1] }
          : {}),
      };
    }
    parts.shift();
    let page = parts[0] ?? "dashboard";
    if (!pages.has(page) || parts.length > 2) throw Error();
    if (
      !allowedPage(role, page) ||
      (page === "configuration" && !managementRoles.has(role))
    )
      page = "dashboard";
    if (
      [...p.keys()].some(
        (k) =>
          ![
            "practice",
            "segment",
            "status",
            "priority",
            "requirement",
            "view",
          ].includes(k),
      ) ||
      [...p.keys()].some((k) => p.getAll(k).length !== 1)
    )
      throw Error();
    const practiceId = p.get("practice") ?? undefined,
      segment = p.get("segment") ?? undefined,
      status = p.get("status") ?? undefined,
      priority = p.get("priority") ?? undefined,
      requirementId = p.get("requirement") ?? undefined,
      view = p.get("view") ?? undefined;
    if (
      view &&
      (!["practices", "providers", "details"].includes(view) ||
        page !== "practices")
    )
      throw Error();
    if (
      [practiceId, requirementId, parts[1]].some(
        (v) => v !== undefined && !idPattern.test(v),
      ) ||
      (segment && !Object.hasOwn(internalSegments, segment)) ||
      (status && !Object.hasOwn(internalStatuses, status)) ||
      (priority &&
        !(role === "staff" && page === "actions" && Object.hasOwn(internalPriorities, priority)) &&
        !(role === "supervisor" && page === "dashboard" && ["pending", "due_today", "overdue"].includes(priority))) ||
      (parts[1] && !["application", "support"].includes(page))
    )
      throw Error();
    return {
      page,
      ...(practiceId ? { practiceId } : {}),
      ...(parts[1] ? { id: parts[1] } : {}),
      ...(segment ? { segment } : {}),
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(requirementId ? { requirementId } : {}),
      ...(view ? { view } : {}),
    };
  } catch {
    return { page: "dashboard" };
  }
}
export function internalHash(r) {
  if (!pages.has(r.page)) throw Error("INTERNAL_ROUTE_UNAVAILABLE");
  const params = new URLSearchParams();
  for (const [key, value] of [
    ["practice", r.practiceId],
    ["segment", r.segment],
    ["status", r.status],
    ["priority", ["actions", "dashboard"].includes(r.page) ? r.priority : undefined],
    ["requirement", r.requirementId],
    ["view", r.view],
  ])
    if (value !== undefined) params.set(key, value);
  return (
    "#/internal/" +
    r.page +
    (r.id ? "/" + encodeURIComponent(r.id) : "") +
    (params.size ? "?" + params : "")
  );
}
export const internalScreen = (r) =>
  r.page === "support"
    ? "support"
    : r.page === "configuration"
      ? "configuration"
      : "tasks";
const creditTypes = Object.freeze({
  "document.reviewed": "review",
  "document.returned": "review",
  "payer.submitted": "submission",
  "payer.followup-completed": "followup",
  "followup.completed": "followup",
});
export function internalWorkDay(instant, timeZone = "Asia/Karachi") {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(instant));
  } catch {
    return "Unknown";
  }
}
function providersFromApplications(applications) {
  return [...new Set(applications.map((application) => application.provider))]
    .filter((name) => typeof name === "string" && name.trim())
    .map((name) => ({ full_name: name }));
}

/** Projection only. Inputs must be the server-authorized workspace, never raw state. */
export function internalModel(w) {
  const d = w?.data;
  if (
    w?.contractVersion !== 1 ||
    !roles.has(d?.actor?.role) ||
    !d.practice ||
    !Array.isArray(w.actions)
  )
    throw Error("INTERNAL_WORKSPACE_REQUIRED");
  if (d.staffWorkspace) {
    const s = d.staffWorkspace;
    if (
      !Array.isArray(s.rows) ||
      !Array.isArray(s.ledger) ||
      !Array.isArray(s.documents) ||
      !Array.isArray(s.tickets)
    )
      throw Error("INTERNAL_WORKSPACE_REQUIRED");
    const hasProviderDirectory = Array.isArray(s.providers);
    return {
      actor: d.actor,
      practice: d.practice,
      choices: (w.authorizedPracticeChoices ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        contactName: p.contactName ?? "",
        email: p.email ?? "",
        providerCount: p.providerCount,
        payerCount: p.payerCount ?? 0,
        ownerName: p.ownerName ?? "Unassigned",
        ownerId: p.ownerId ?? null,
      })),
      rows: s.rows,
      ledger: s.ledger,
      actions: [],
      requirements: [],
      applications: d.applications ?? [],
      threads: d.threads ?? [],
      operations: {},
      counts: s.counts,
      credits: { review: 0, followup: 0, submission: 0 },
      navigation: navigationFor(d.actor.role, s.management?.canReassignPractice === true),
      databaseRecords: true,
      providers: hasProviderDirectory
        ? s.providers
        : providersFromApplications(d.applications ?? []),
      providerDirectoryPartial: !hasProviderDirectory,
      documents: s.documents,
      tickets: s.tickets,
      workItems: s.workItems ?? [],
      management: s.management ?? null,
    };
  }
  if (!Array.isArray(d.requirements) || !Array.isArray(d.applications))
    throw Error("INTERNAL_WORKSPACE_REQUIRED");
  const actions = w.actions.filter(
    (a) => !a.kind.startsWith("effect.") && !a.kind.startsWith("local."),
  );
  const apps = d.applications,
    requirements = d.requirements,
    rows = [];
  const scope = (r) =>
    apps
      .filter((a) => r.applicationIds.includes(a.id))
      .map((a) => ({
        id: a.id,
        provider: a.provider,
        payer: a.payer,
        state: a.state,
      }));
  const ledger = (d.internalHistory ?? [])
    .filter(
      (e) =>
        creditTypes[e.type] &&
        creditTypes[e.type] === e.credit &&
        typeof e.actorId === "string" &&
        e.actorId.length > 0 &&
        typeof e.occurredAt === "string" &&
        /(?:Z|[+-]\d\d:\d\d)$/.test(e.occurredAt) &&
        Number.isFinite(Date.parse(e.occurredAt)),
    )
    .map((e) => ({
      id: e.id,
      type: e.type,
      kind: e.credit,
      actorId: e.actorId,
      occurredAt: e.occurredAt,
      recordedAt: e.recordedAt,
      staffCreditDay: internalWorkDay(e.occurredAt),
      summary: e.summary,
      ...(e.requirementId ? { requirementId: e.requirementId } : {}),
      ...(e.applicationId ? { applicationId: e.applicationId } : {}),
      ...(e.reference ? { reference: e.reference } : {}),
      ...(typeof e.details?.versionId === "string"
        ? { versionId: e.details.versionId }
        : {}),
    }));
  for (const r of requirements) {
    const current = r.versions.find((v) => v.id === r.currentVersionId),
      related = scope(r),
      paused =
        related.length > 0 &&
        apps
          .filter((a) => r.applicationIds.includes(a.id))
          .every((a) => a.paused);
    const pending = current?.status === "pending" && current.valid !== false;
    // Readiness may rely on an older approved version while a newer request is open.
    // The current task/version owns queue state; earned review history stays separate.
    const requestOpen = (d.tasks ?? []).some(
      (t) => t.id === r.taskId && t.status === "open" && t.kind === "document",
    );
    const currentApproved =
      current?.id === r.approvedVersionId &&
      current?.status === "approved" &&
      current.valid !== false;
    if (
      !requestOpen &&
      currentApproved &&
      ledger.some(
        (e) => e.type === "document.reviewed" && e.versionId === current.id,
      )
    )
      continue;
    const matchingProof =
      r.purpose === "written-proof" &&
      current?.status === "approved" &&
      !r.approvedVersionId;
    const group =
      pending && !paused
        ? "needs_action"
        : requestOpen || !currentApproved
          ? "waiting"
          : "completed";
    const allowed = actions.filter(
      (a) =>
        a.requirementId === r.id &&
        a.kind.startsWith("document.") &&
        !matchingProof,
    );
    rows.push({
      id: "requirement:" + r.id,
      segment: "document_approval",
      group,
      title: r.title,
      requirementId: r.id,
      taskId: r.taskId,
      purpose: r.purpose ?? "prerequisite",
      waitingOnClient:
        group === "waiting" &&
        !paused &&
        !matchingProof &&
        (requestOpen || !currentApproved),
      status: paused
        ? "Paused for this scope"
        : matchingProof
          ? "Version approved · outcome matching pending"
          : pending
            ? "Received · review this version"
            : current?.status === "returned"
              ? "Updated document requested"
              : requestOpen && r.approvedVersionId
                ? "Replacement document requested"
                : currentApproved
                  ? "Approved exact version"
                  : "Waiting for document",
      scope: related,
      ...(current ? { version: { ...current } } : {}),
      actions: allowed,
      paused,
    });
  }
  for (const a of apps) {
    const submit = actions.find(
        (x) => x.kind === "application.submit" && x.applicationId === a.id,
      ),
      sent = a.lifecycle?.submission;
    rows.push({
      id: "submission:" + a.id,
      segment: "submissions",
      group: submit ? "needs_action" : sent ? "completed" : "waiting",
      title: a.payer,
      applicationId: a.id,
      status: a.paused
        ? "Paused for this application"
        : sent
          ? "Actual submission recorded"
          : a.readiness.ready
            ? "Reviewed prerequisites ready"
            : "Awaiting prerequisites",
      scope: [
        { id: a.id, provider: a.provider, payer: a.payer, state: a.state },
      ],
      actions: submit ? [submit] : [],
      blockers: a.readiness.blockers ?? [],
      paused: a.paused === true,
    });
  }
  for (const action of actions.filter(
    (a) =>
      a.kind === "application.followup" &&
      a.taskId &&
      (d.tasks ?? []).some(
        (t) =>
          t.id === a.taskId && t.kind === "followup" && t.status === "open",
      ),
  )) {
    const a = apps.find((a) => a.id === action.applicationId);
    if (a)
      rows.push({
        id: "followup:" + action.taskId,
        segment: "provider_followups",
        group: "needs_action",
        title: "Record actual payer follow-up",
        taskId: action.taskId,
        applicationId: a.id,
        status: "Pending actual contact",
        scope: [
          { id: a.id, provider: a.provider, payer: a.payer, state: a.state },
        ],
        actions: [action],
        paused: a.paused === true,
      });
  }
  for (const e of ledger) {
    if (e.kind !== "review") continue;
    const r = requirements.find((r) => r.id === e.requirementId);
    if (!r) continue;
    const version = r.versions.find((v) => v.id === e.versionId),
      historicState =
        version?.valid === false
          ? " · evidence invalidated"
          : version && version.id !== r.currentVersionId
            ? " · prior version"
            : "";
    rows.push({
      id: "event:" + e.id,
      segment: "document_approval",
      group: "completed",
      title: r.title,
      requirementId: r.id,
      status:
        (e.type === "document.returned"
          ? "Review returned for correction"
          : "Review approved") + historicState,
      scope: scope(r),
      version,
      actions: [],
      completedBy: e.actorId,
      completedAt: e.occurredAt,
      recordedAt: e.recordedAt,
      eventId: e.id,
    });
  }
  const choices = (w.authorizedPracticeChoices ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    ownerName: p.ownerName ?? "Unassigned",
  }));
  return {
    actor: d.actor,
    practice: d.practice,
    choices,
    rows,
    ledger,
    actions,
    requirements,
    applications: apps,
    threads: d.threads ?? [],
    operations: d.operations ?? {},
    counts: Object.fromEntries(
      Object.keys(internalStatuses).map((key) => [
        key,
        rows.filter((r) => r.group === key).length,
      ]),
    ),
    credits: {
      review: ledger.filter((e) => e.kind === "review").length,
      followup: ledger.filter((e) => e.kind === "followup").length,
      submission: ledger.filter((e) => e.kind === "submission").length,
    },
    navigation: navigationFor(d.actor.role),
    providers: providersFromApplications(apps),
    providerDirectoryPartial: true,
    management: null,
  };
}
export function internalQueueTiming(row, today) {
  if (
    row.paused ||
    row.group === "completed" ||
    row.completedAt ||
    ["cancelled", "canceled", "resolved", "rejected"].includes(
      String(row.status ?? "").toLowerCase(),
    )
  )
    return null;
  const due = row.hardDueDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due ?? "")) return null;
  if (today === "Unknown") return null;
  return due < today ? "overdue" : due === today ? "due_today" : null;
}

export function internalRows(m, r) {
  const segment =
    r.page === "documents"
      ? "document_approval"
      : r.page === "submissions"
        ? "submissions"
        : r.page === "followups"
          ? "provider_followups"
          : (r.segment ?? "overall");
  const status = r.status ?? "all";
  return m.rows.filter(
    (x) =>
      (segment === "overall" || x.segment === segment) &&
      (status === "all" || x.group === status) &&
      (!r.requirementId || x.requirementId === r.requirementId),
  );
}
