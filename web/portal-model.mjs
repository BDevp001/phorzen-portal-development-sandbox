export const escapeHtml = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const newestHistory = (history) =>
  history
    .map((event, index) => ({ event, index }))
    .sort(
      (a, b) =>
        b.event.at.localeCompare(a.event.at) ||
        (b.event.recordedAt ?? b.event.at).localeCompare(
          a.event.recordedAt ?? a.event.at,
        ) ||
        b.index - a.index,
    )
    .map((x) => x.event);
export function portalModel(workspace) {
  if (
    workspace?.contractVersion !== 1 ||
    !workspace.data?.actor ||
    !workspace.data?.practice ||
    !Array.isArray(workspace.data.requirements) ||
    !Array.isArray(workspace.data.applications)
  )
    throw Error("WORKSPACE_UNCONFIRMED");
  const d = workspace.data,
    requirements = d.requirements,
    applications = d.applications;
  const approved = requirements.filter(
    (r) => r.status === "approved" && r.approvedVersionId,
  ).length;
  const providers = [];
  for (const a of applications) {
    const id = a.providerId ?? `unresolved-${a.id}`;
    let p = providers.find((x) => x.id === id);
    if (!p) {
      p = {
        id,
        name: a.provider,
        type: a.providerType ?? "individual",
        scopeKnown: !!a.providerId,
        applications: [],
      };
      providers.push(p);
    }
    p.applications.push(a);
  }
  const milestones = {
    ...Object.fromEntries(
      Object.keys(milestoneLabels).map((key) => [
        key,
        milestoneApplications(applications, key).length,
      ]),
    ),
    total: applications.length,
  };
  const latest =
    newestHistory(
      (d.history ?? []).filter(
        (e) => e.at && Number.isFinite(Date.parse(e.at)),
      ),
    )[0] ?? null;
  return {
    actor: d.actor,
    practice: d.practice,
    requirements,
    applications,
    providers,
    checks: {
      approved,
      total: requirements.length,
      percent: requirements.length
        ? Math.round((100 * approved) / requirements.length)
        : 0,
    },
    milestones,
    latest,
    actions: workspace.actions.filter(
      (a) => !a.kind.startsWith("effect.") && !a.kind.startsWith("local."),
    ),
    history: d.history ?? [],
    threads: d.threads ?? [],
    tasks: d.tasks ?? [],
    revision: d.revision,
  };
}
export function workspaceHash(hash, role) {
  const namespace = hash.match(/^#\/?(client|internal)(?:[/\?]|$)/)?.[1];
  if (role === "client" && namespace === "internal") return "#/client/home";
  if (
    ["staff", "supervisor", "admin"].includes(role) &&
    namespace === "client"
  )
    return "#/internal/dashboard";
  return hash;
}
export function route(hash) {
  const [path, query, ...extra] = hash.split("?");
  if (extra.length) throw Error("ROUTE_UNAVAILABLE");
  const params = new URLSearchParams(query ?? "");
  if (
    [...params.keys()].some((k) => k !== "milestone") ||
    params.getAll("milestone").length > 1
  )
    throw Error("ROUTE_UNAVAILABLE");
  const filter = params.get("milestone") ?? undefined;
  const parts = path.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "client") parts.shift();
  const page = parts[0] ?? "home";
  if (
    ![
      "home",
      "providers",
      "provider",
      "documents",
      "applications",
      "application",
      "activity",
      "support",
      "tasks",
      "configuration",
      "menu",
      "settings",
    ].includes(page) ||
    parts.length > 2
  )
    throw Error("ROUTE_UNAVAILABLE");
  if (parts[1] && !/^[A-Za-z0-9_.:-]{1,150}$/.test(parts[1]))
    throw Error("ROUTE_UNAVAILABLE");
  if (
    filter &&
    (!["applications", "application"].includes(page) ||
      !Object.hasOwn(milestoneLabels, filter))
  )
    throw Error("ROUTE_UNAVAILABLE");
  if (params.has("milestone") && !filter) throw Error("ROUTE_UNAVAILABLE");
  return { page, id: parts[1], ...(filter ? { filter } : {}) };
}
export function screenFor(page, role) {
  const m = {
    home: role === "client" ? "documents" : "tasks",
    providers: "applications",
    provider: "applications",
    applications: "applications",
    application: "applications",
    documents: "documents",
    activity: role === "client" ? "activity" : "tasks",
    support: "support",
    tasks: "tasks",
    configuration: "configuration",
    menu: role === "client" ? "documents" : "tasks",
    settings: "documents",
  };
  return m[page];
}

export const milestoneLabels = Object.freeze({
  sent: "Sent",
  confirmed: "Confirmed",
  effective: "In network",
});
export function milestoneApplications(applications, filter) {
  if (!filter) return applications;
  const predicates = {
    sent: (a) => !!a.lifecycle?.submission,
    confirmed: (a) =>
      ["verified-future", "active"].includes(a.lifecycle?.effective?.state),
    effective: (a) => a.lifecycle?.effective?.state === "active",
  };
  if (!Object.hasOwn(predicates, filter)) throw Error("MILESTONE_UNAVAILABLE");
  return applications.filter(predicates[filter]);
}
export function requestedDocumentAction(model) {
  return (
    model.actions.find(
      (a) =>
        a.kind === "document.upload" &&
        model.requirements.some(
          (r) =>
            r.id === a.requirementId &&
            documentRequestState(model, r).needsClient,
        ),
    ) ?? null
  );
}
export function documentRequestState(model, requirement) {
  const current = requirement.versions.find(
    (v) => v.id === requirement.currentVersionId && v.status !== "void",
  );
  const pending = current?.status === "pending";
  const openTask =
    model.tasks?.some(
      (t) =>
        t.id === requirement.taskId &&
        t.kind === "document" &&
        t.status === "open",
    ) === true;
  const needsClient =
    !pending &&
    (openTask ||
      (!requirement.approvedVersionId &&
        ["requested", "needs-update"].includes(requirement.status)));
  const optional = !pending && !needsClient && !!requirement.approvedVersionId;
  return {
    current,
    pending,
    openTask,
    needsClient,
    optional,
    phase: pending
      ? "pending-review"
      : needsClient
        ? current?.status === "returned" ||
          requirement.status === "needs-update"
          ? "needs-update"
          : "requested"
        : requirement.approvedVersionId
          ? "approved"
          : requirement.status,
  };
}
export function authorizedRoute(hash, role) {
  let current;
  try {
    current = route(hash);
  } catch {
    return { page: "home" };
  }
  if (
    (current.page === "configuration" && role !== "admin") ||
    (["tasks", "menu"].includes(current.page) && role === "client")
  )
    return { page: "home" };
  return current;
}
export function routeHash({ page, id, filter }) {
  return `#/client/${page}${id ? "/" + encodeURIComponent(id) : ""}${filter ? "?milestone=" + filter : ""}`;
}
