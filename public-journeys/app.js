import { buildCommand, fieldsFor } from "/commands.mjs";
import { createDocumentFeedbackObserver } from "/feedback.mjs";
import { createWorkspaceRouter } from "/routes.mjs";
const byId = (id) => document.getElementById(id),
  main = byId("workspace"),
  dialog = byId("action-dialog"),
  status = byId("status");
const state = {
  identities: [],
  actorId: "",
  practiceId: "",
  screen: "",
  workspace: null,
  drafts: new Map(),
  pending: {},
  busy: false,
};
let routeRouter;
const pendingStorage = "phorzen-synthetic-journey-pending-v1";
// Only immutable synthetic commands awaiting confirmation survive this tab's reload.
// Editable drafts remain in memory. The separate feedback observer may retain
// opaque scoped cursor/event IDs only; never credentials, drafts or real files.
try {
  state.pending = JSON.parse(sessionStorage.getItem(pendingStorage) || "{}");
} catch {}
function persistPending() {
  try {
    sessionStorage.setItem(pendingStorage, JSON.stringify(state.pending));
  } catch {}
}
function node(tag, text = "", className = "") {
  const n = document.createElement(tag);
  if (text !== "") n.textContent = String(text);
  if (className) n.className = className;
  return n;
}
function btn(text, fn) {
  const n = node("button", text);
  n.type = "button";
  n.addEventListener("click", fn);
  n.disabled = state.busy;
  return n;
}
function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle("error", error);
}
function displayDate(instant) {
  if (!instant || !Number.isFinite(Date.parse(instant))) return "Not recorded";
  const zone =
    state.workspace?.data?.actor?.role === "client"
      ? state.workspace?.data?.practice?.timeZone
      : "Asia/Karachi";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone || "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(instant));
}
function details(label, text) {
  const n = node("details");
  n.append(node("summary", label), node("p", text));
  return n;
}
async function api(path, options = {}) {
  const response = await fetch(path, {
    cache: "no-store",
    credentials: "same-origin",
    ...options,
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The local response could not be confirmed.");
  }
  const object =
    data !== null && typeof data === "object" && !Array.isArray(data);
  if (!response.ok || !object || data.ok === false) {
    const explicitError =
      object &&
      data.ok === false &&
      typeof data.error === "string" &&
      data.error.trim().length > 0;
    const e = new Error(
      explicitError
        ? data.error
        : `The local response could not be confirmed (${response.status}).`,
    );
    let matchingError = true;
    if (object && data.operation !== undefined && path === "/api/command") {
      try {
        matchingError = matchingOperation(
          { acknowledgementVersion: 1, command: JSON.parse(options.body) },
          data,
        );
      } catch {
        matchingError = false;
      }
    }
    e.knownRejected =
      response.status >= 400 &&
      response.status < 500 &&
      explicitError &&
      matchingError;
    throw e;
  }
  return data;
}
function acknowledgementRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function acknowledgementId(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function matchingOperation(pending, data) {
  if (
    !acknowledgementRecord(pending) ||
    !acknowledgementRecord(pending.command) ||
    !acknowledgementId(pending.command.actorId) ||
    !acknowledgementId(pending.command.key)
  )
    return false;
  if (
    pending.acknowledgementVersion !== undefined &&
    pending.acknowledgementVersion !== 1
  )
    return false;
  const operation = data.operation;
  if (operation === undefined)
    return pending.acknowledgementVersion === undefined;
  return (
    acknowledgementRecord(operation) &&
    operation.version === 1 &&
    operation.actorId === pending.command.actorId &&
    operation.key === pending.command.key
  );
}
function matchingResult(pending, result) {
  if (!acknowledgementRecord(result) || !acknowledgementId(result.practiceId))
    return false;
  const c = pending.command,
    practice = pending.practiceId ?? c.practiceId;
  if (practice !== undefined && result.practiceId !== practice) return false;
  if (c.practiceId !== undefined && result.practiceId !== c.practiceId)
    return false;
  if (
    result.requirementId !== undefined &&
    c.requirementId !== undefined &&
    result.requirementId !== c.requirementId
  )
    return false;
  if (
    result.applicationId !== undefined &&
    c.applicationId !== undefined &&
    result.applicationId !== c.applicationId
  )
    return false;
  const task = acknowledgementId(result.taskId),
    version = acknowledgementId(result.versionId);
  switch (c.type) {
    case "upload":
      return result.state === "confirmed" && task && version;
    case "request":
      return (
        task &&
        (result.state === "requested" ||
          (result.state === "awaiting-review" && version))
      );
    case "review":
      return (
        task &&
        version &&
        result.versionId === c.versionId &&
        result.state === c.decision &&
        ["approved", "returned"].includes(result.state)
      );
    case "payer.submit":
      return (
        acknowledgementId(result.submissionId) &&
        ["Application Submitted", "already-recorded"].includes(result.state)
      );
    case "payer.followup.record":
      return (
        result.state === "completed" &&
        (c.taskId !== undefined
          ? task && result.taskId === c.taskId
          : acknowledgementId(result.followupId))
      );
    case "support.open":
      return task && acknowledgementId(result.threadId);
    case "support.reply":
    case "support.resolve":
    case "support.reopen":
      return (
        task &&
        result.threadId === c.threadId &&
        acknowledgementId(result.threadId)
      );
    case "effect.run":
      return (
        result.jobId === c.jobId &&
        acknowledgementId(result.jobId) &&
        ["pending", "complete"].includes(result.state)
      );
    case "local.retry-activation":
      return (
        result.state === "retry-recorded" && result.practiceId === c.practiceId
      );
    default:
      return false;
  }
}
function commandAcknowledged(pending, data) {
  return (
    acknowledgementRecord(data) &&
    data.ok === true &&
    data.error === undefined &&
    typeof data.replayed === "boolean" &&
    matchingOperation(pending, data) &&
    matchingResult(pending, data.result)
  );
}
function classifyRecovery(pending, data) {
  if (
    !acknowledgementRecord(data) ||
    data.error !== undefined ||
    (data.ok !== undefined && data.ok !== true) ||
    !matchingOperation(pending, data)
  )
    return "uncertain";
  if (data.state === "confirmed")
    return matchingResult(pending, data.result) ? "confirmed" : "uncertain";
  if (
    (data.state === "unknown" || data.state === "pending-finalization") &&
    data.result === undefined
  )
    return data.state;
  return "uncertain";
}
function finishConfirmedOperation(pending) {
  clearPending(pending.command.actorId);
  if (pending.draftId) state.drafts?.delete(pending.draftId);
}
function controlsBusy(busy) {
  state.busy = busy;
  for (const el of document.querySelectorAll("button, #identity, #practice"))
    el.disabled = busy;
}
let feedbackContext;
async function synchronizeDocumentFeedback(workspace) {
  const actorId = workspace.data.actor.id,
    practiceId = workspace.data.practice.id;
  if (
    workspace.data.actor.role !== "client" ||
    workspace.documentFeedback?.available !== true
  ) {
    feedbackContext?.observer.dispose();
    feedbackContext = undefined;
    return;
  }
  const key = JSON.stringify([actorId, practiceId, 1]);
  if (feedbackContext?.key !== key) {
    feedbackContext?.observer.dispose();
    let storage;
    try {
      storage = localStorage;
    } catch {}
    const observer = createDocumentFeedbackObserver({
      actorId,
      practiceId,
      storage,
      isCurrent: () =>
        state.actorId === actorId &&
        state.practiceId === practiceId &&
        state.workspace?.data?.actor?.role === "client",
      readPage: async (query) => {
        const response = await fetch(
          `/api/document-interactions?${new URLSearchParams(query)}`,
          { cache: "no-store", credentials: "same-origin" },
        );
        const body = await response.json();
        if (!response.ok) {
          const error = new Error("Document feedback is unavailable.");
          error.code = body?.code;
          throw error;
        }
        return body;
      },
      handle: async (detail) => {
        document.dispatchEvent(
          new CustomEvent("phorzen:document-interaction", { detail }),
        );
      },
    });
    feedbackContext = { key, observer };
  }
  try {
    await feedbackContext.observer.synchronize();
  } catch {
    /* Read-only feedback failure cannot alter a saved command or its confirmation. */
  }
}
async function refresh(focus = false) {
  if (!routeRouter) throw new Error("The local portal route is unavailable.");
  return routeRouter.fromLocation({ mode: "refresh", focus });
}
function configureRoutes(defaultActorId) {
  return createWorkspaceRouter({
    history: window.history,
    location: window.location,
    defaultActorId,
    onTransition: (requested) => {
      if (
        requested.actorId !== state.actorId ||
        requested.practiceId !== state.practiceId
      ) {
        feedbackContext?.observer.dispose();
        feedbackContext = undefined;
      }
      state.actorId = requested.actorId;
      state.practiceId = requested.practiceId;
      state.screen = requested.screen;
      state.workspace = null;
      dialog.close();
      main.replaceChildren(node("p", "Loading authorized scope…"));
      byId("navigation").replaceChildren();
      byId("recovery").replaceChildren();
      byId("practice").replaceChildren();
      byId("identity").value = requested.actorId;
      controlsBusy(true);
    },
    load: async (requested) => {
      const query = new URLSearchParams({ actorId: requested.actorId });
      if (requested.practiceId) query.set("practiceId", requested.practiceId);
      if (requested.screen) query.set("screen", requested.screen);
      const workspace = await api(`/api/workspace?${query}`);
      if (
        workspace.contractVersion !== 1 ||
        workspace.environment?.productionConnections !== false ||
        workspace.environment?.realAuthentication !== false
      )
        throw new Error(
          "The local presentation contract is unavailable or unsupported.",
        );
      return workspace;
    },
    apply: async (workspace, { focus }) => {
      state.workspace = workspace;
      state.actorId = workspace.data.actor.id;
      state.practiceId = workspace.data.practice.id;
      state.screen = workspace.screen.id;
      byId("identity").value = state.actorId;
      render();
      if (focus) main.focus();
      await synchronizeDocumentFeedback(workspace);
    },
    onError: (error) => {
      feedbackContext?.observer.dispose();
      feedbackContext = undefined;
      state.workspace = null;
      dialog.close();
      main.replaceChildren(
        node("h2", "Portal route unavailable"),
        node(
          "p",
          "Current access or navigation could not be confirmed. Use Back or choose an authorized identity.",
        ),
      );
      byId("navigation").replaceChildren();
      byId("recovery").replaceChildren();
      byId("practice").replaceChildren();
      message(error.message, true);
    },
    onSettled: () => controlsBusy(false),
  });
}
function actionButtons(actions) {
  const box = node("div", "", "actions");
  for (const action of actions)
    box.append(btn(action.label, () => openAction(action)));
  return box;
}
function actionsFor(kindPrefix, id) {
  return (state.workspace.actions || []).filter(
    (action) =>
      action.kind.startsWith(kindPrefix) &&
      (id === undefined ||
        action.targetId === id ||
        action.requirementId === id ||
        action.applicationId === id ||
        action.threadId === id ||
        action.jobId === id),
  );
}
function record(title, description) {
  const n = node("article", "", "record");
  n.append(node("h3", title));
  if (description) n.append(node("p", description, "metadata"));
  return n;
}
function render() {
  const w = state.workspace,
    d = w.data;
  main.replaceChildren(node("h2", w.screen.title));
  const practice = byId("practice");
  practice.replaceChildren();
  for (const p of w.authorizedPracticeChoices || [
    { id: d.practice.id, name: d.practice.name },
  ]) {
    const option = node("option", p.name);
    option.value = p.id;
    practice.append(option);
  }
  practice.value = d.practice.id;
  const nav = byId("navigation");
  nav.replaceChildren();
  for (const item of w.navigation || []) {
    const b = btn(item.label, async () => {
      if (state.busy) return;
      try {
        await routeRouter.navigate(
          {
            actorId: state.actorId,
            practiceId: state.practiceId,
            screen: item.id,
          },
          { focus: true },
        );
        message("");
      } catch (e) {
        message(e.message, true);
      }
    });
    if (item.id === w.screen.id) b.setAttribute("aria-current", "page");
    nav.append(b);
  }
  main.append(
    node(
      "p",
      `${d.practice.name} · ${d.actor.name} · ${d.actor.role}`,
      "metadata",
    ),
  );
  const screen = w.screen.id.split(/[.:-]/).at(-1);
  if (screen === "documents") renderDocuments(d);
  else if (screen === "applications") renderApplications(d);
  else if (screen === "support") renderSupport(d);
  else if (screen === "activity") renderActivity(d);
  else if (screen === "tasks") renderTasks(d);
  else if (screen === "outbox") renderOutbox(d);
  else if (screen === "configuration") renderConfiguration(d);
  else main.append(node("p", "Choose an available screen."));
  renderRecovery();
}
function renderDocuments(d) {
  for (const r of d.requirements || []) {
    const article = record(
      r.title,
      `State: ${r.proofState || r.status}. Scope: ${(r.applicationIds || []).join(", ")}${r.requiredForSubmission === false ? " · Additional scoped document" : ""}`,
    );
    const versions = node("ol");
    for (const v of r.versions || []) {
      const li = node("li");
      li.append(
        node(
          "strong",
          `Version ${v.number}: ${v.fileName} — ${v.status}${v.valid === false ? " (not valid for new reliance)" : ""}`,
        ),
        node(
          "p",
          `Received ${displayDate(v.receivedAt)} · ${v.source}`,
          "metadata",
        ),
      );
      if (v.reviewedAt)
        li.append(
          node("p", `Reviewed ${displayDate(v.reviewedAt)}`, "metadata"),
        );
      versions.append(li);
    }
    if (!versions.childElementCount)
      article.append(node("p", "No saved version yet."));
    else {
      const history = node("details");
      history.append(node("summary", "Version history"), versions);
      article.append(history);
    }
    article.append(actionButtons(actionsFor("document.", r.id)));
    main.append(article);
  }
  if (!d.requirements?.length)
    main.append(
      node("p", "No document requirements in this authorized scope.", "empty"),
    );
}
function renderApplications(d) {
  for (const app of d.applications || []) {
    const article = record(
        `${app.provider} / ${app.payer}`,
        `${app.state} · ${app.status}`,
      ),
      readiness = app.readiness;
    article.append(
      node(
        "p",
        `Reviewed initial requirements: ${readiness.approved} / ${readiness.total}. ${readiness.ready ? "Ready for the next applicable action." : "See the actual blockers below."}`,
      ),
    );
    if (readiness.blockers?.length) {
      const list = node("ul");
      for (const blocker of readiness.blockers)
        list.append(node("li", blocker));
      article.append(list);
    }
    const lifecycle = app.lifecycle;
    if (lifecycle) {
      if (lifecycle.submission)
        article.append(
          node(
            "p",
            `Actual submission: ${displayDate(lifecycle.submission.occurredAt)} · ${lifecycle.submission.reference || "No supplied reference"}`,
          ),
        );
      if (lifecycle.effective)
        article.append(
          node(
            "p",
            `Final participation: ${lifecycle.effective.state}${lifecycle.effective.effectiveAt ? ` · effective ${displayDate(lifecycle.effective.effectiveAt)}` : ""}`,
          ),
        );
      if (lifecycle.followups?.length) {
        const list = node("ol");
        for (const f of lifecycle.followups) {
          const li = node("li");
          li.append(node("p", `${displayDate(f.occurredAt)} · ${f.summary}`));
          if (f.reference)
            li.append(node("p", `Reference: ${f.reference}`, "metadata"));
          list.append(li);
        }
        const history = node("details");
        history.append(node("summary", "Completed payer updates"), list);
        article.append(history);
      }
    }
    article.append(actionButtons(actionsFor("application.", app.id)));
    main.append(article);
  }
  if (!d.applications?.length)
    main.append(
      node("p", "No applications in this authorized scope.", "empty"),
    );
}
function renderSupport(d) {
  main.append(
    actionButtons(
      (state.workspace.actions || []).filter((a) => a.kind === "support.open"),
    ),
  );
  for (const thread of d.threads || []) {
    const article = record(thread.subject, `Status: ${thread.status}`);
    for (const m of thread.messages || []) {
      const text = node("div", "", "message");
      text.append(
        node("strong", `${m.actorName} · ${displayDate(m.at)}`),
        node("p", m.text),
      );
      article.append(text);
    }
    article.append(actionButtons(actionsFor("support.", thread.id)));
    main.append(article);
  }
  if (!d.threads?.length)
    main.append(
      node(
        "p",
        "No conversation yet. Use the available action to start one.",
        "empty",
      ),
    );
}
function renderActivity(d) {
  const list = node("ol");
  for (const e of d.history || []) {
    const li = node("li");
    li.append(node("p", `${displayDate(e.at)} · ${e.summary}`));
    if (e.reference)
      li.append(node("p", `Reference: ${e.reference}`, "metadata"));
    if (e.clientDetails)
      li.append(details("Client-safe detail", e.clientDetails));
    list.append(li);
  }
  main.append(list);
  if (!list.childElementCount)
    main.append(
      node("p", "No recorded client-safe history in this scope.", "empty"),
    );
}
function renderTasks(d) {
  for (const task of d.tasks || []) {
    const article = record(task.title, `${task.kind} · ${task.status}`);
    article.append(node("p", `Task reference: ${task.id}`, "metadata"));
    main.append(article);
  }
  const groups = new Map();
  for (const action of state.workspace.actions || []) {
    const id = action.requirementId || action.applicationId || action.targetId;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(action);
  }
  if (groups.size) main.append(node("h2", "Available work actions"));
  for (const [id, actions] of groups) {
    const requirement = d.requirements?.find((r) => r.id === id),
      app = d.applications?.find((a) => a.id === id);
    const title =
      requirement?.title || (app ? `${app.provider} / ${app.payer}` : id);
    const article = record(
      title,
      "Actions supplied by the authorized server workspace.",
    );
    article.append(actionButtons(actions));
    main.append(article);
  }
  if (!d.tasks?.length && !groups.size)
    main.append(node("p", "No current work in this authorized scope."));
}
function renderOutbox(d) {
  main.append(
    node(
      "p",
      "Local simulated notices only. Retrying a delivery effect does not repeat the business action.",
    ),
  );
  for (const job of d.effects || []) {
    const article = record(
      `Local effect ${job.id}`,
      `${job.state} · attempts ${job.attempts}`,
    );
    article.append(actionButtons(actionsFor("effect.", job.id)));
    main.append(article);
  }
  for (const report of d.failureReports || []) {
    main.append(
      record(
        `Redacted failure ${report.id}`,
        `${report.diagnostics} · ${report.state} · occurrences ${report.occurrences}`,
      ),
    );
  }
  main.append(actionButtons(actionsFor("local.audit-retry")));
}
function renderConfiguration(d) {
  const list = node("dl");
  for (const [label, value] of [
    ["Environment", "Synthetic local only"],
    ["External delivery", "Simulated"],
    ["Production connections", "Disabled"],
    ["Authentication", "Synthetic role selector; no real authentication"],
    ["Practice timezone", d.practice.timeZone],
    [
      "Audit persistence",
      state.workspace.recovery?.auditBlocked
        ? "Blocked pending local recovery"
        : "No local audit block reported",
    ],
  ])
    list.append(node("dt", label), node("dd", value));
  main.append(list, actionButtons(actionsFor("local.audit-retry")));
}
function openAction(action) {
  if (state.pending[state.actorId]) {
    message(
      "Confirm or retry the existing uncertain save before starting another action.",
      true,
    );
    return;
  }
  const actionActorId = state.actorId,
    actionPracticeId = state.practiceId;
  const draftId = `${actionActorId}:${actionPracticeId}:${action.id}`,
    prior = state.drafts.get(draftId);
  const schema = fieldsFor(action, state.workspace.data);
  dialog.replaceChildren();
  const title = node("h2", action.label);
  title.id = "action-title";
  dialog.append(
    title,
    node(
      "p",
      "Use synthetic text only. The server will validate current authority and workflow state.",
      "action-note",
    ),
  );
  const form = node("form");
  for (const spec of schema) {
    const input = node(
      spec.multiline ? "textarea" : spec.choices ? "select" : "input",
    );
    input.name = spec.name;
    if (spec.hidden) {
      input.type = "hidden";
    } else {
      const label = node("label", spec.label);
      label.append(input);
      form.append(label);
    }
    if (spec.choices) {
      for (const c of spec.choices) {
        const option = node("option", typeof c === "string" ? c : c.label);
        option.value = typeof c === "string" ? c : c.value;
        input.append(option);
      }
    }
    input.value = prior?.values?.[spec.name] ?? spec.value ?? input.value;
    input.required = spec.required;
    if (spec.max) input.maxLength = spec.max;
    if (spec.hidden) form.append(input);
  }
  if (!schema.length)
    form.append(
      node(
        "p",
        "Confirm this synthetic local action. No external delivery will occur.",
      ),
    );
  const error = node("p", "", "form-error");
  error.setAttribute("role", "alert");
  const actions = node("div", "", "actions"),
    cancel = btn("Cancel", () => dialog.close()),
    save = node("button", "Confirm local action");
  save.type = "submit";
  actions.append(cancel, save);
  form.append(error, actions);
  dialog.append(form);
  let operationKey = prior?.key || crypto.randomUUID(),
    lastPayload = prior?.lastPayload;
  const retain = () => {
    state.drafts.set(draftId, {
      key: operationKey,
      lastPayload,
      values: Object.fromEntries(new FormData(form)),
    });
  };
  form.addEventListener("input", retain);
  form.addEventListener("change", retain);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    error.textContent = "";
    try {
      if (
        state.actorId !== actionActorId ||
        state.practiceId !== actionPracticeId
      )
        throw new Error(
          "Workspace context changed. Reopen the action in the current authorized practice.",
        );
      if (state.pending[state.actorId])
        throw new Error(
          "Check or retry the retained uncertain command first; no new operation key will be created.",
        );
      const command = buildCommand(
        action,
        Object.fromEntries(new FormData(form)),
        { actorId: state.actorId, key: operationKey },
      );
      const payload = JSON.stringify({ ...command, key: undefined });
      if (lastPayload && lastPayload !== payload) {
        operationKey = crypto.randomUUID();
        command.key = operationKey;
      }
      lastPayload = payload;
      retain();
      const pending = {
        command,
        practiceId: state.practiceId,
        actionId: action.id,
        draftId,
        acknowledgementVersion: 1,
      };
      state.pending[state.actorId] = pending;
      persistPending();
      controlsBusy(true);
      const saved = await postPending(pending);
      if (!saved.confirmed)
        throw new Error(
          "Save confirmation is uncertain. Your original operation key and synthetic command are retained. Use Check saved action before retrying.",
        );
      state.drafts.delete(draftId);
      dialog.close();
      message("The local action is confirmed.");
    } catch (e) {
      error.textContent = e.message;
      message(e.message, true);
    } finally {
      controlsBusy(false);
      renderRecovery();
    }
  });
  dialog.showModal();
}
async function recovery(pending) {
  return api(
    `/api/recovery?${new URLSearchParams({ actorId: pending.command.actorId, key: pending.command.key })}`,
  );
}
function clearPending(actorId) {
  delete state.pending[actorId];
  persistPending();
}
async function postPending(pending) {
  let confirmed = false;
  try {
    const acknowledgement = await api("/api/command", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(pending.command),
    });
    confirmed = commandAcknowledged(pending, acknowledgement);
    if (!confirmed)
      throw new Error(
        "The command acknowledgement is incomplete or does not match the retained operation.",
      );
  } catch (e) {
    if (e.knownRejected) {
      clearPending(pending.command.actorId);
      throw e;
    }
    try {
      const found = await recovery(pending);
      confirmed = classifyRecovery(pending, found) === "confirmed";
    } catch {}
    if (!confirmed) return { confirmed: false, state: "uncertain" };
  }
  finishConfirmedOperation(pending);
  try {
    await refresh();
  } catch (e) {
    main.replaceChildren(
      node("h2", "Local action confirmed"),
      node(
        "p",
        "The save is confirmed, but the workspace could not refresh. Reload to read the current authorized state.",
      ),
    );
  }
  return { confirmed: true, state: "confirmed" };
}
function renderRecovery() {
  const box = byId("recovery");
  box.replaceChildren();
  const pending = state.pending[state.actorId];
  if (!pending) return;
  box.append(
    node("h2", "Unconfirmed local action"),
    node(
      "p",
      `Operation ${pending.command.key}. Checking recovery does not repeat the action.`,
    ),
  );
  box.append(
    btn("Check saved action", async () => {
      controlsBusy(true);
      try {
        const found = classifyRecovery(pending, await recovery(pending));
        if (found === "confirmed") {
          finishConfirmedOperation(pending);
          await refresh();
          message("Persisted action confirmed; no duplicate command was sent.");
        } else
          message(
            `Recovery state: ${found}. The original command is retained; no persisted completion was assumed.`,
            true,
          );
      } catch (e) {
        message(e.message, true);
      } finally {
        controlsBusy(false);
        renderRecovery();
      }
    }),
    btn("Recover then retry same command", async () => {
      controlsBusy(true);
      try {
        const found = classifyRecovery(pending, await recovery(pending));
        if (found === "confirmed") {
          finishConfirmedOperation(pending);
          await refresh();
          message("Existing saved action confirmed.");
        } else if (found === "unknown") {
          const saved = await postPending(pending);
          if (!saved.confirmed)
            throw new Error(
              "Save confirmation is uncertain. The original operation key and command are retained.",
            );
          message("Original command confirmed with the same operation key.");
        } else
          throw new Error(
            "Recovery is uncertain or pending finalization. Keep the original command and repair local persistence before retrying.",
          );
      } catch (e) {
        message(e.message, true);
      } finally {
        controlsBusy(false);
        renderRecovery();
      }
    }),
  );
}
byId("identity").addEventListener("change", async (event) => {
  if (state.busy) return;
  try {
    await routeRouter.navigate(
      { actorId: event.target.value },
      { focus: true },
    );
    message("");
  } catch {}
});
byId("practice").addEventListener("change", async (event) => {
  if (state.busy) return;
  try {
    await routeRouter.navigate(
      { actorId: state.actorId, practiceId: event.target.value },
      { focus: true },
    );
    message("");
  } catch {}
});
window.addEventListener("popstate", () => {
  routeRouter?.fromLocation({ mode: "traverse", focus: true }).catch(() => {});
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    feedbackContext?.observer.dispose();
    feedbackContext = undefined;
    routeRouter?.fromLocation({ mode: "refresh" }).catch(() => {});
  }
});
async function start() {
  try {
    const session = await api("/api/session");
    state.identities = session.identities || [];
    state.actorId = session.actorId || state.identities[0]?.id;
    const select = byId("identity");
    for (const i of state.identities) {
      const option = node("option", `${i.name} · ${i.role}`);
      option.value = i.id;
      select.append(option);
    }
    select.value = state.actorId;
    routeRouter = configureRoutes(state.actorId);
    await routeRouter.fromLocation({ mode: "replace" });
  } catch (e) {
    if (!routeRouter) {
      main.replaceChildren(
        node("p", "The local journey workspace is unavailable."),
      );
      message(e.message, true);
    }
  }
}
start();
