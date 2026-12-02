const $ = (selector) => document.querySelector(selector);
const main = $("#main");
const dialog = $("#action-dialog");
const nav = $(".bottom-nav");
const identitySelect = $("#identity");
const statusNode = $("#status");
const state = {
  identities: [],
  actorId: "",
  view: null,
  screen: "home",
  pending: null,
  pendingByActor: {},
  switching: false,
};
const uiSessionKey = "phorzen-v2-synthetic-ui";
function readSession(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}
function writeSession(key, value) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* unavailable storage must not stop local workflow */
  }
}
function persistSession() {
  writeSession(uiSessionKey, {
    actorId: state.actorId,
    pendingByActor: state.pendingByActor,
  });
}
function setPending(request) {
  if (request) state.pendingByActor[request.actorId] = request;
  else delete state.pendingByActor[state.actorId];
  state.pending = state.pendingByActor[state.actorId] || null;
  persistSession();
}
function restoreActorPending() {
  state.pending = state.pendingByActor[state.actorId] || null;
  persistSession();
}
const navItems = [
  ["home", "Home", "home"],
  ["documents", "Documents", "file"],
  ["applications", "Applications", "route"],
  ["support", "Support", "message"],
  ["activity", "Activity", "clock"],
];
const iconPaths = {
  home: ["M3 10.5 12 3l9 7.5", "M5 9v11h5v-6h4v6h5V9"],
  file: [
    "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z",
    "M14 3v6h6",
    "M8 13h8M8 17h5",
  ],
  route: [
    "M6 3v4a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v6",
    "M3 5h6M15 19h6",
    "M18 3v4M6 17v4",
  ],
  message: [
    "M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5A8.5 8.5 0 0 1 10.5 3h2A8.5 8.5 0 0 1 21 11.5Z",
    "M7 10h9M7 14h6",
  ],
  clock: ["M12 7v5l3 2"],
  arrow: ["m9 5 7 7-7 7"],
  upload: [
    "M12 16V3m-5 5 5-5 5 5",
    "M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  ],
  check: ["m5 12 4 4L19 6"],
  team: [
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
    "M22 21v-2a4 4 0 0 0-3-3.87",
  ],
};
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== "") node.textContent = String(text);
  return node;
}
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  if (name === "clock" || name === "team") {
    const circle = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "circle",
    );
    circle.setAttribute("cx", name === "team" ? "9" : "12");
    circle.setAttribute("cy", name === "team" ? "7" : "12");
    circle.setAttribute("r", name === "team" ? "4" : "9");
    svg.append(circle);
  }
  for (const d of iconPaths[name] || iconPaths.file) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
function button(label, onClick, kind = "button", iconName) {
  const node = el("button", kind);
  node.type = "button";
  if (iconName) node.append(icon(iconName));
  node.append(document.createTextNode(label));
  node.addEventListener("click", onClick);
  return node;
}
function announce(message, isError = false) {
  statusNode.textContent = message;
  statusNode.classList.toggle("error", isError);
}
function isClient() {
  return state.view?.actor?.role === "client";
}
function isAdmin() {
  return ["admin", "super_admin"].includes(state.view?.actor?.role);
}
function isManager() {
  return ["admin", "super_admin", "supervisor"].includes(
    state.view?.actor?.role,
  );
}
function normalized(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}
function nice(value) {
  return String(value || "Awaiting document")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (l) => l.toUpperCase());
}
function badge(status, label) {
  return el("span", `badge ${normalized(status)}`, label || nice(status));
}
function date(instant, withTime = true) {
  if (!instant || !Number.isFinite(Date.parse(instant)))
    return "Date not recorded";
  const options = {
    dateStyle: "medium",
    timeZone: isClient() ? zoneLabel() : "Asia/Karachi",
  };
  if (withTime) options.timeStyle = "short";
  return new Intl.DateTimeFormat("en-US", options).format(new Date(instant));
}
function zoneLabel() {
  return state.view?.practice?.timeZone || "UTC";
}
function practiceNow() {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zoneLabel(),
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());
}
function actorName(id) {
  return (
    state.identities.find((item) => item.id === id)?.name || id || "Team member"
  );
}
function currentVersion(requirement) {
  return (
    (requirement.versions || []).find(
      (version) => version.id === requirement.currentVersionId,
    ) || requirement.versions?.at(-1)
  );
}
function approvedVersion(requirement) {
  return (requirement.versions || []).findLast(
    (version) =>
      normalized(version.status) === "approved" && version.valid !== false,
  );
}
function pendingVersion(requirement) {
  const version = currentVersion(requirement);
  return version &&
    ![
      "approved",
      "returned",
      "needs_update",
      "void",
      "voided",
      "replaced",
    ].includes(normalized(version.status))
    ? version
    : null;
}
function requirementReady(requirement) {
  return ["approved", "ready"].includes(normalized(requirement.status));
}
function requirementStatus(requirement) {
  if (pendingVersion(requirement))
    return requirementReady(requirement)
      ? "Replacement in review"
      : "Received · in review";
  return requirementReady(requirement)
    ? "Approved"
    : ["returned", "needs_update"].includes(normalized(requirement.status))
      ? "Needs a new version"
      : "Awaiting document";
}
function empty(title, description) {
  const box = el("div", "empty");
  box.append(el("strong", "", title), el("p", "", description));
  return box;
}
function sectionHeading(title, action) {
  const node = el("div", "section-heading");
  node.append(el("h2", "", title));
  if (action) node.append(action);
  return node;
}
function heading(title, description) {
  const node = el("header", "page-heading");
  node.append(el("p", "context-line", state.view.practice.name));
  const titleNode = el("h1", "", title);
  node.append(titleNode);
  node.append(el("p", "", description));
  return node;
}
function progress(approved, total, label) {
  const box = el("div", "progress-block");
  const top = el("div", "progress-label");
  top.append(el("span", "", label));
  const count = el("strong", "", String(approved));
  count.append(el("small", "", ` / ${total}`));
  top.append(count);
  const bar = el("progress");
  bar.max = Math.max(total, 1);
  bar.value = Math.min(approved, total);
  bar.setAttribute("aria-label", `${label}: ${approved} of ${total}`);
  box.append(top, bar);
  return box;
}
function routeTo(screen, focus = true) {
  if (!navItems.some((item) => item[0] === screen)) screen = "home";
  state.screen = screen;
  history.replaceState(null, "", `#${screen}`);
  updateNav();
  render();
  if (focus) {
    main.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}
function updateNav() {
  const index = navItems.findIndex((item) => item[0] === state.screen);
  nav.dataset.index = String(Math.max(index, 0));
  nav.querySelectorAll("button").forEach((node) => {
    if (node.dataset.screen === state.screen)
      node.setAttribute("aria-current", "page");
    else node.removeAttribute("aria-current");
  });
}
for (const [screen, label, iconName] of navItems) {
  const node = button(label, () => routeTo(screen), "", iconName);
  node.dataset.screen = screen;
  node.setAttribute("aria-label", label);
  nav.append(node);
}
async function api(path, options) {
  const response = await fetch(path, {
    cache: "no-store",
    credentials: "same-origin",
    ...options,
  });
  const data = await response.json();
  if (!response.ok || data.ok === false) {
    const error = new Error(
      data.error || `Local request failed (${response.status})`,
    );
    error.knownResponse = response.status >= 400 && response.status < 500;
    throw error;
  }
  return data;
}
async function loadView() {
  const view = await api(
    `/api/view?actorId=${encodeURIComponent(state.actorId)}`,
  );
  state.view = view;
  render();
}
function render() {
  main.replaceChildren();
  if (!state.view) return;
  document.body.dataset.role = state.view.actor.role;
  const renderer =
    {
      home: renderHome,
      documents: renderDocuments,
      applications: renderApplications,
      support: renderSupport,
      activity: renderActivity,
    }[state.screen] || renderHome;
  renderer();
  if (state.pending?.actorId === state.actorId) {
    const recovery = el("div", "recovery-block");
    recovery.append(
      el(
        "p",
        "",
        "A previous save did not return a clear confirmation. Check the local saved state before sending it again.",
      ),
      button("Check saved action", recoverPending, "text-button", "clock"),
      button("Retry this same action", retryPending, "quiet-button"),
    );
    main.prepend(recovery);
  }
}
function destination(title, subtitle, iconName, screen) {
  const row = button("", () => routeTo(screen), "destination");
  const mark = el("span");
  mark.append(icon(iconName));
  const copy = el("span");
  copy.append(el("strong", "", title), el("small", "", subtitle));
  row.append(mark, copy, icon("arrow"));
  return row;
}
function renderHome() {
  const view = state.view;
  const requirements = view.requirements || [];
  const approved = requirements.filter(requirementReady).length;
  const waiting = requirements.filter(
    (requirement) =>
      !requirementReady(requirement) && !pendingVersion(requirement),
  );
  const review = requirements.filter(pendingVersion);
  main.append(
    heading(
      isClient()
        ? "Your practice, moving forward."
        : "Your practice workspace.",
      isClient()
        ? "See what has been verified, what happens next and where your team is waiting for you."
        : "One accountable practice owner. Exact document versions, review decisions and linked work stay together.",
    ),
  );
  const layout = el("div", "home-layout");
  const left = el("div", "home-main");
  const aside = el("aside", "home-aside");
  const journey = el("section", "journey");
  const line = el("div", "journey-topline");
  line.append(
    el("span", "", "Your file is taking shape"),
    el("span", "recorded-label", "Recorded work only"),
  );
  journey.append(
    line,
    el(
      "h2",
      "",
      approved === requirements.length && requirements.length
        ? "Your required documents are verified."
        : review.length
          ? "Your documents are with the team."
          : "A few details bring you closer.",
    ),
  );
  journey.append(
    progress(approved, requirements.length, "Required documents approved"),
  );
  journey.append(
    el(
      "p",
      "progress-description",
      `${approved} of ${requirements.length} requirements have approved evidence. Receiving a file does not count as approval.`,
    ),
  );
  journey.append(
    el(
      "p",
      "journey-note",
      "Progress comes from saved work and exact-version review. Waiting and elapsed time do not move this bar.",
    ),
  );
  left.append(journey);
  const next = el("section", "next-action");
  next.append(
    el(
      "p",
      "eyebrow",
      isClient() ? "Your next step" : "Next meaningful action",
    ),
  );
  if (!isClient() && review.length) {
    next.append(
      el("h2", "", `Review ${review[0].title}`),
      el(
        "p",
        "",
        "The received version is ready for the normal review gate. Its linked applications update only after an accepted decision.",
      ),
      button(
        "Open document review",
        () => routeTo("documents"),
        "button",
        "file",
      ),
    );
  } else if (waiting.length) {
    next.append(
      el("h2", "", `${waiting[0].title} is needed.`),
      el(
        "p",
        "",
        isClient()
          ? "Add the synthetic sample to try the complete local upload and review workflow. Your team can also record a sample received outside the portal."
          : "Open this request to record a synthetic document received by email, or check the linked application context.",
      ),
      button(
        isClient() ? "Open your document request" : "Open document request",
        () => routeTo("documents"),
        "button",
        "arrow",
      ),
    );
  } else if (review.length) {
    next.append(
      el("h2", "", "You’re all set for now."),
      el(
        "p",
        "",
        "Your latest file is saved and awaiting review. There is no need to upload it again.",
      ),
      button(
        "See received documents",
        () => routeTo("documents"),
        "quiet-button",
        "file",
      ),
    );
  } else {
    next.append(
      el("h2", "", "Your team has what it needs."),
      el(
        "p",
        "",
        "Check each application for its own verified readiness. Document approval does not claim a payer submission or final outcome.",
      ),
      button(
        "Track applications",
        () => routeTo("applications"),
        "quiet-button",
        "route",
      ),
    );
  }
  left.append(next, sectionHeading("Keep track of the details"));
  left.append(
    destination(
      "Documents & requests",
      `${review.length} in review · ${waiting.length} awaiting a document`,
      "file",
      "documents",
    ),
    destination(
      "Your applications",
      `${(view.applications || []).length} scoped applications · independent readiness`,
      "route",
      "applications",
    ),
    destination(
      "A conversation with your team",
      "Ask a question in its existing context",
      "message",
      "support",
    ),
  );
  const specialist = el("section", "aside-section");
  specialist.append(el("p", "eyebrow", "Your accountable owner"));
  const person = el("div", "owner-person");
  const owner = actorName(view.practice.ownerId);
  person.append(
    el(
      "span",
      "avatar",
      owner
        .split(" ")
        .slice(0, 2)
        .map((part) => part[0])
        .join(""),
    ),
  );
  const personCopy = el("div");
  personCopy.append(
    el("strong", "", owner),
    el("small", "", "Practice responsibility"),
  );
  person.append(personCopy);
  specialist.append(
    person,
    el(
      "p",
      "",
      "Your practice stays with one owner. Historic work remains credited to the person who actually completed it.",
    ),
    button("Open support", () => routeTo("support"), "text-button", "message"),
  );
  aside.append(specialist);
  const milestones = el("section", "aside-section");
  milestones.append(el("p", "eyebrow", "Recorded milestones"));
  const list = el("ol", "milestone-list");
  for (const item of (view.milestones || []).slice(0, 6)) {
    const li = el("li", item.complete ? "complete" : "");
    li.append(
      el("span", "milestone-dot", item.complete ? "✓" : ""),
      el("span", "", `${item.title} · ${applicationLabel(item.applicationId)}`),
    );
    list.append(li);
  }
  if (!list.childElementCount)
    list.append(
      el("li", "", "Milestones appear as the linked normal work is recorded."),
    );
  milestones.append(list);
  aside.append(milestones);
  const local = el("section", "aside-section");
  local.append(
    el("p", "eyebrow", "Local workspace"),
    el("h3", "", "Safe to explore."),
    el(
      "p",
      "",
      "Every identity, document and application here is synthetic. Notice records stay local; nothing is delivered.",
    ),
  );
  if (!isClient()) {
    local.append(
      el(
        "p",
        "record-meta",
        `Practice time: ${practiceNow()} · ${zoneLabel()}`,
      ),
    );
  }
  if (isManager())
    local.append(
      button(
        "Reassign whole practice",
        openReassignment,
        "text-button",
        "team",
      ),
    );
  aside.append(local);
  layout.append(left, aside);
  main.append(layout);
}
function applicationLabel(id) {
  const app = state.view.applications.find((item) => item.id === id);
  return app
    ? `${app.provider} · ${app.payer} · ${app.state}`
    : "Linked application";
}
function renderDocuments() {
  main.append(
    heading(
      "Your documents.",
      isClient()
        ? "Received means saved. Approved means the team has reviewed that exact version. Your history stays with each file."
        : "Record client uploads and external receipts through the same version and review gate. No duplicate request, task or completion credit.",
    ),
  );
  const requirements = state.view.requirements || [];
  const count = requirements.filter(requirementReady).length;
  const compact = el("section", "journey");
  compact.append(
    progress(count, requirements.length, "Requirements with approved evidence"),
    el(
      "p",
      "progress-description",
      "A pending replacement preserves any valid earlier approved evidence until its own review is complete.",
    ),
  );
  main.append(compact);
  if (!requirements.length) {
    main.append(
      empty(
        "No document requests in this scope.",
        "There are no synthetic requirements for this local identity.",
      ),
    );
    return;
  }
  const list = el("section", "record-list");
  list.setAttribute("aria-label", "Document requirements");
  for (const requirement of requirements) {
    const record = el("article", "record");
    const head = el("div", "record-head");
    const title = el("div");
    title.append(
      el("h3", "", requirement.title),
      el(
        "p",
        "record-meta",
        `${(requirement.applicationIds || []).length} linked application${requirement.applicationIds?.length === 1 ? "" : "s"}`,
      ),
    );
    head.append(
      title,
      badge(
        requirementReady(requirement)
          ? "approved"
          : pendingVersion(requirement)
            ? "pending"
            : requirement.status,
        requirementStatus(requirement),
      ),
    );
    record.append(head);
    const version = currentVersion(requirement);
    const pending = pendingVersion(requirement);
    const approved = approvedVersion(requirement);
    if (version) {
      record.append(
        el(
          "p",
          "record-body",
          `Latest file: ${version.fileName} · version ${version.number}`,
        ),
      );
      if (pending)
        record.append(
          el(
            "p",
            "record-meta",
            approved && approved.id !== pending.id
              ? `Replacement received ${date(pending.receivedAt)}. Version ${approved.number} remains the valid approved evidence while this replacement is reviewed.`
              : `Received ${date(pending.receivedAt)}. Your file is saved; no duplicate upload is needed.`,
          ),
        );
      else if (normalized(version.status) === "approved")
        record.append(
          el(
            "p",
            "record-meta",
            `Version ${version.number} was approved${version.reviewedAt ? ` ${date(version.reviewedAt)}` : ""}.`,
          ),
        );
      else if (
        ["returned", "needs_update"].includes(normalized(version.status))
      )
        record.append(
          el(
            "p",
            "record-meta",
            "A new version is needed. The returned version and its review history remain available below.",
          ),
        );
    } else
      record.append(
        el(
          "p",
          "record-body",
          "A file is needed for this request. Use the synthetic sample to try the local workflow.",
        ),
      );
    const actions = el("div", "button-row");
    if (!pending)
      actions.append(
        button(
          isClient()
            ? version
              ? "Add a new sample version"
              : "Attach synthetic sample"
            : "Record sample received by email",
          () => openUpload(requirement),
          isClient() ? "button" : "quiet-button",
          "upload",
        ),
      );
    if (!isClient() && pending) {
      actions.append(
        button(
          "Review this version",
          () => openReview(requirement, pending),
          "button",
          "check",
        ),
      );
    }
    if (!isClient() && !pending && !requirementReady(requirement))
      actions.append(
        button(
          "Record document request",
          () =>
            runQuickCommand(
              { type: "request", requirementId: requirement.id },
              "The document request is recorded locally. Existing open work is reused.",
            ),
          "text-button",
        ),
      );
    if (actions.childElementCount) record.append(actions);
    const scope = el("details", "disclosure");
    scope.append(el("summary", "", "Application scope"));
    for (const id of requirement.applicationIds || [])
      scope.append(el("p", "scope-list", applicationLabel(id)));
    record.append(scope);
    const versions = el("details", "disclosure");
    versions.append(
      el(
        "summary",
        "",
        `Version history (${requirement.versions?.length || 0})`,
      ),
    );
    const versionList = el("ol", "version-list");
    for (const item of [...(requirement.versions || [])].reverse()) {
      const row = el("li");
      row.append(
        el(
          "strong",
          "",
          `Version ${item.number} · ${nice(item.status)} · ${item.fileName}`,
        ),
      );
      row.append(
        el(
          "p",
          "",
          `${item.source === "email" ? "Received externally by email" : item.source === "portal" ? "Provided through the portal" : nice(item.source)} · ${date(item.receivedAt)}`,
        ),
      );
      row.append(
        el(
          "p",
          "",
          `Recorded by ${actorName(item.uploaderId)}${item.onBehalfOfId ? ` on behalf of ${actorName(item.onBehalfOfId)}` : ""}.`,
        ),
      );
      if (item.reviewedAt)
        row.append(
          el(
            "p",
            "",
            `Reviewed by ${actorName(item.reviewerId)} · ${date(item.reviewedAt)}`,
          ),
        );
      versionList.append(row);
    }
    if (!versionList.childElementCount)
      versions.append(el("p", "record-meta", "No saved versions yet."));
    else versions.append(versionList);
    record.append(versions);
    list.append(record);
  }
  main.append(
    list,
    el(
      "p",
      "subtle-rule",
      `${isClient() ? `Dates are displayed in practice time: ${zoneLabel()}.` : `Staff reporting time: Asia/Karachi. Practice time now: ${practiceNow()} · ${zoneLabel()}.`} File bytes are synthetic local fixture content; no real documents are accepted by this screen.`,
    ),
  );
}
function renderApplications() {
  main.append(
    heading(
      "Every application, in context.",
      "Each provider and payer application keeps its own requirements and outcome. A document review updates only its actual dependencies.",
    ),
  );
  const list = el("section", "application-list");
  list.setAttribute("aria-label", "Applications");
  for (const app of state.view.applications || []) {
    const row = el("article", "application-row");
    const top = el("div", "application-top");
    const copy = el("div", "application-copy");
    copy.append(
      el("strong", "", app.payer),
      el("small", "", `${app.provider} · ${app.state}`),
    );
    top.append(
      el("span", "payer-mark", app.payer.slice(0, 1)),
      copy,
      badge(
        app.readiness.ready ? "ready" : "pending",
        app.readiness.ready ? "Ready for next step" : nice(app.status),
      ),
    );
    row.append(top);
    const body = el("div", "application-progress");
    body.append(
      progress(
        app.readiness.approved,
        app.readiness.total,
        "Verified requirements",
      ),
    );
    if (app.readiness.blockers?.length) {
      const blockers = el("ul", "blocker-list");
      for (const blocker of app.readiness.blockers)
        blockers.append(el("li", "", blocker));
      body.append(blockers);
    } else
      body.append(
        el(
          "p",
          "",
          "Required evidence is approved. No payer submission or outcome is inferred.",
        ),
      );
    const steps = (state.view.milestones || []).filter(
      (item) => item.applicationId === app.id,
    );
    if (steps.length) {
      const details = el("details", "disclosure");
      details.append(el("summary", "", "Recorded milestones"));
      const list = el("ol", "milestone-list");
      for (const step of steps) {
        const li = el("li", step.complete ? "complete" : "");
        li.append(
          el("span", "milestone-dot", step.complete ? "✓" : ""),
          el("span", "", step.title),
        );
        list.append(li);
      }
      details.append(list);
      body.append(details);
    }
    row.append(body);
    list.append(row);
  }
  if (!list.childElementCount)
    list.append(
      empty(
        "No applications in this scope.",
        "This identity has no linked synthetic applications.",
      ),
    );
  main.append(list);
}
function renderSupport() {
  main.append(
    heading(
      "Your team, one conversation away.",
      "Keep questions and replies in the same thread. Document questions stay linked to their normal review; a message cannot bypass approval.",
    ),
  );
  const actions = el("div", "top-actions");
  actions.append(
    button("Start a conversation", openSupport, "button", "message"),
  );
  main.append(actions);
  const threads = state.view.threads || [];
  if (!threads.length)
    main.append(
      empty(
        "No conversations yet.",
        "Start a synthetic thread about this practice or a specific application. Nothing is sent outside this computer.",
      ),
    );
  for (const thread of threads) {
    const box = el("article", "thread");
    const head = el("div", "record-head");
    head.append(el("h3", "", thread.subject), badge(thread.status));
    box.append(head);
    if (thread.applicationId)
      box.append(
        el("p", "record-meta", applicationLabel(thread.applicationId)),
      );
    const messages = el("ol", "message-list");
    for (const message of thread.messages || []) {
      const row = el("li", "message");
      const by = el("div");
      by.append(
        el("strong", "", message.actorName || actorName(message.actorId)),
      );
      const time = el("time", "", date(message.at));
      if (message.at) time.dateTime = message.at;
      by.append(time);
      row.append(by, el("p", "", message.text));
      messages.append(row);
    }
    box.append(messages);
    if (
      normalized(thread.status) === "resolved" ||
      normalized(thread.status) === "closed"
    )
      box.append(
        button(
          "Reopen this conversation",
          () =>
            runQuickCommand(
              { type: "support.reopen", threadId: thread.id },
              "The same conversation is reopened. Earlier history and credit are preserved.",
            ),
          "quiet-button",
          "message",
        ),
      );
    else {
      const actions = el("div", "button-row");
      actions.append(
        button(
          "Reply in this thread",
          () => openReply(thread),
          "quiet-button",
          "message",
        ),
      );
      if (!isClient())
        actions.append(
          button(
            "Resolve this conversation",
            () => openResolve(thread),
            "text-button",
            "check",
          ),
        );
      box.append(actions);
    }
    main.append(box);
  }
  main.append(
    el(
      "p",
      "subtle-rule",
      "Waiting for a reply keeps the issue open. Support response windows use the configured business calendar; local notices do not deliver email or push.",
    ),
  );
}
function renderActivity() {
  main.append(
    heading(
      "Your recorded history.",
      "Dated, plain-language updates from the work actually saved. Internal notes and future follow-up schedules stay with the team.",
    ),
  );
  const items = [...(state.view.history || [])].sort((a, b) =>
    String(b.at).localeCompare(String(a.at)),
  );
  if (!items.length)
    main.append(
      empty(
        "Your history starts with saved work.",
        "Uploads, exact-version reviews and related changes appear here without invented progress.",
      ),
    );
  const list = el("ol", "timeline");
  for (const item of items) {
    const row = el("li");
    const time = el("time", "", date(item.at));
    if (item.at) time.dateTime = item.at;
    row.append(time, el("strong", "", item.summary));
    if (item.reference)
      row.append(el("span", "reference", `Reference: ${item.reference}`));
    list.append(row);
  }
  main.append(list);
  if (!isClient() && state.view.internalHistory?.length) {
    const details = el("details", "disclosure");
    details.append(el("summary", "", "Internal audit detail"));
    const audit = el("ol", "version-list");
    for (const item of [...state.view.internalHistory].reverse()) {
      const row = el("li");
      row.append(
        el("strong", "", item.summary || nice(item.type || item.action)),
        el(
          "p",
          "",
          `Occurred: ${date(item.occurredAt)} · Recorded: ${date(item.recordedAt)} · ${actorName(item.actorId)} · Asia/Karachi`,
        ),
      );
      if (item.note) row.append(el("p", "", item.note));
      audit.append(row);
    }
    details.append(audit);
    main.append(details);
  }
  if (isAdmin()) renderLocalEffects();
  main.append(
    el(
      "p",
      "subtle-rule",
      `${isClient() ? `Practice display timezone: ${zoneLabel()}.` : `Staff reporting timezone: Asia/Karachi. Practice time now: ${practiceNow()} · ${zoneLabel()}.`} Upload and review are separate events; they do not add submission or payer-contact credit.`,
    ),
  );
}
function renderLocalEffects() {
  const section = el("section", "local-effect-panel");
  section.append(
    sectionHeading("Local delivery rehearsal"),
    el(
      "p",
      "section-lead",
      "Administrator-only fixture controls. Retry the effect independently of the completed business action; no email, push, webhook or external delivery occurs.",
    ),
  );
  const effects = state.view.effects || [];
  if (!effects.length)
    section.append(
      empty(
        "No local effects yet.",
        "Recording a request or support action may create a local notice job.",
      ),
    );
  for (const effect of effects) {
    const row = el("article", "record");
    const head = el("div", "record-head");
    head.append(el("h3", "", `Local notice ${effect.id}`), badge(effect.state));
    row.append(
      head,
      el(
        "p",
        "record-meta",
        `Attempts: ${effect.attempts || 0} · Local adapter only`,
      ),
    );
    if (
      !["complete", "completed", "delivered", "succeeded", "success"].includes(
        normalized(effect.state),
      )
    ) {
      const actions = el("div", "button-row");
      actions.append(
        button(
          "Simulate local failure",
          () =>
            runQuickCommand(
              { type: "effect.run", jobId: effect.id, simulateFailure: true },
              "The local effect failure was rehearsed. The business action was not repeated.",
            ),
          "quiet-button",
        ),
      );
      actions.append(
        button(
          "Retry effect only",
          () =>
            runQuickCommand(
              { type: "effect.run", jobId: effect.id, simulateFailure: false },
              "The effect was retried through the local sink only. No external delivery occurred.",
            ),
          "button",
        ),
      );
      row.append(actions);
    }
    section.append(row);
  }
  const reports = state.view.failureReports || [];
  if (reports.length) {
    const details = el("details", "disclosure");
    details.append(
      el("summary", "", `Redacted local failure reports (${reports.length})`),
    );
    const list = el("ol", "version-list");
    for (const report of reports) {
      const row = el("li");
      row.append(
        el(
          "strong",
          "",
          report.message || report.summary || "Local effect failed",
        ),
      );
      row.append(
        el(
          "p",
          "",
          `Recorded ${date(report.at || report.recordedAt)} · ${report.code || report.kind || "local_failure"}`,
        ),
      );
      if (report.jobId) row.append(el("p", "", `Local job: ${report.jobId}`));
      list.append(row);
    }
    details.append(list);
    section.append(details);
  }
  main.append(section);
}
function field(labelText, name, value = "", options = {}) {
  const label = el("label", "", labelText);
  let input;
  if (options.choices) {
    input = el("select");
    for (const choice of options.choices) {
      const option = el("option", "", choice.label);
      option.value = choice.value;
      input.append(option);
    }
  } else if (options.multiline) input = el("textarea");
  else {
    input = el("input");
    input.type = options.type || "text";
  }
  input.name = name;
  input.value = value;
  input.required = options.required !== false;
  if (options.maxLength) input.maxLength = options.maxLength;
  if (options.placeholder) input.placeholder = options.placeholder;
  label.append(input);
  return label;
}
function openForm(
  title,
  description,
  fields,
  submitLabel,
  makeCommand,
  successMessage,
) {
  dialog.replaceChildren();
  dialog.append(el("h2", "", title));
  dialog.firstElementChild.id = "dialog-title";
  dialog.append(el("p", "", description));
  const form = el("form");
  fields.forEach((node) => form.append(node));
  const draftKey = `phorzen-v2-synthetic-draft:${state.actorId}:${title}:${description}`;
  const savedDraft = readSession(draftKey);
  for (const input of form.querySelectorAll("[name]")) {
    if (savedDraft?.values && typeof savedDraft.values[input.name] === "string")
      input.value = savedDraft.values[input.name];
  }
  const saveDraft = () => {
    const values = Object.fromEntries(new FormData(form).entries());
    writeSession(draftKey, { values, requestKey, previousPayload });
  };
  form.addEventListener("input", saveDraft);
  form.addEventListener("change", saveDraft);
  const error = el("p", "form-error");
  error.setAttribute("role", "alert");
  form.append(error);
  const actions = el("div", "dialog-actions");
  const cancel = button("Cancel", () => dialog.close(), "quiet-button");
  const submit = el("button", "button", submitLabel);
  submit.type = "submit";
  actions.append(cancel, submit);
  form.append(actions);
  dialog.append(form);
  let requestKey = savedDraft?.requestKey || crypto.randomUUID();
  let previousPayload = savedDraft?.previousPayload || null;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    error.textContent = "";
    submit.disabled = true;
    cancel.disabled = true;
    try {
      const command = makeCommand(new FormData(form));
      const payload = JSON.stringify(command);
      if (previousPayload !== null && previousPayload !== payload)
        requestKey = crypto.randomUUID();
      previousPayload = payload;
      saveDraft();
      await executeCommand(command, requestKey);
      writeSession(draftKey, null);
      dialog.close();
      announce(successMessage);
    } catch (failure) {
      error.textContent =
        failure.message ||
        "The local action could not be saved. Your entered values are preserved.";
    } finally {
      submit.disabled = false;
      cancel.disabled = false;
    }
  });
  dialog.showModal();
}
function openUpload(requirement) {
  const source = isClient() ? "portal" : "email";
  const portalReceivedAt = new Date().toISOString();
  const fileName = `synthetic-${requirement.id}-v${(requirement.versions?.length || 0) + 1}.txt`;
  const sample = el("div", "synthetic-file");
  sample.append(icon("file"));
  const copy = el("div");
  copy.append(
    el("strong", "", fileName),
    el("p", "", "Included sample text only · no real client document"),
  );
  sample.append(copy);
  const fields = [sample];
  if (isClient()) {
    const receivedAt = el("input");
    receivedAt.type = "hidden";
    receivedAt.name = "receivedAt";
    receivedAt.value = portalReceivedAt;
    fields.push(receivedAt);
  }
  if (!isClient()) {
    fields.push(
      field(
        "External receipt time (UTC)",
        "receivedAt",
        new Date().toISOString().slice(0, 16),
        { type: "datetime-local" },
      ),
      el(
        "p",
        "form-hint",
        `Synthetic email provenance is recorded with uploader and on-behalf identity. Receipt time is explicitly entered in UTC; practice history displays ${zoneLabel()}.`,
      ),
    );
  }
  openForm(
    isClient() ? "Attach a synthetic document." : "Record an external receipt.",
    isClient()
      ? `Save the sample for ${requirement.title}. It enters the same exact-version review gate used for staff uploads.`
      : `Record a sample received by email for ${requirement.title}. The client will not be asked to upload the same file again.`,
    fields,
    "Save sample version",
    (data) => ({
      type: "upload",
      requirementId: requirement.id,
      source,
      fileName,
      receivedAt:
        source === "email"
          ? new Date(`${data.get("receivedAt")}:00Z`).toISOString()
          : String(data.get("receivedAt")),
      syntheticContent: `SYNTHETIC LOCAL FIXTURE ONLY\nRequirement: ${requirement.id}\nFixture filename: ${fileName}\nNo personal or production data.\n`,
    }),
    "The synthetic version is saved and awaiting review. Related upload work is reused without duplicate credit.",
  );
}
function openReview(requirement, version) {
  openForm(
    "Review this exact version.",
    `${requirement.title} · version ${version.number}. This decision applies once to this version; a replacement retains its own review and the approved history.`,
    [
      field("Review decision", "decision", "approved", {
        choices: [
          { value: "approved", label: "Approve this version" },
          { value: "returned", label: "Return for a new version" },
        ],
      }),
      field("Reason / review note", "reason", "", {
        multiline: true,
        maxLength: 500,
        placeholder: "Record a clear reason for this exact-version decision.",
      }),
    ],
    "Save review decision",
    (data) => ({
      type: "review",
      requirementId: requirement.id,
      versionId: version.id,
      decision: String(data.get("decision")),
      reason: String(data.get("reason")),
    }),
    "Review saved once for this version. Only linked readiness and milestones were recalculated.",
  );
}
function openSupport() {
  const choices = [
    { value: "", label: "Practice question" },
    ...(state.view.applications || []).map((app) => ({
      value: app.id,
      label: `${app.provider} · ${app.payer} · ${app.state}`,
    })),
  ];
  openForm(
    "Start a conversation.",
    "The current practice is already linked. Add application context only when it helps your team respond.",
    [
      field("Subject", "subject", "", { maxLength: 120 }),
      field("Linked context", "applicationId", "", {
        required: false,
        choices,
      }),
      field("Your message", "text", "", { multiline: true, maxLength: 2000 }),
    ],
    "Open local thread",
    (data) => ({
      type: "support.open",
      practiceId: state.view.practice.id,
      subject: String(data.get("subject")),
      text: String(data.get("text")),
      ...(data.get("applicationId")
        ? { applicationId: String(data.get("applicationId")) }
        : {}),
    }),
    "The synthetic conversation is open in this practice. No external message was delivered.",
  );
}
function openReply(thread) {
  openForm(
    "Continue the conversation.",
    thread.subject,
    [field("Your reply", "text", "", { multiline: true, maxLength: 2000 })],
    "Save local reply",
    (data) => ({
      type: "support.reply",
      threadId: thread.id,
      text: String(data.get("text")),
    }),
    "Your reply is recorded in the existing thread. The issue remains open until explicitly resolved.",
  );
}
function openResolve(thread) {
  openForm(
    "Resolve this conversation.",
    "Record an explicit resolution. Waiting for the client alone must not resolve an issue.",
    [
      field("Resolution reason", "reason", "", {
        multiline: true,
        maxLength: 500,
      }),
    ],
    "Resolve local thread",
    (data) => ({
      type: "support.resolve",
      threadId: thread.id,
      reason: String(data.get("reason")),
    }),
    "The conversation is explicitly resolved. Its history remains available and the client can reopen the same thread.",
  );
}
function openReassignment() {
  const choices = state.identities
    .filter(
      (identity) =>
        ["employee", "staff"].includes(identity.role) &&
        identity.id !== state.view.practice.ownerId,
    )
    .map((identity) => ({ value: identity.id, label: identity.name }));
  if (!choices.length) {
    announce(
      "There is no other synthetic staff identity available for whole-practice reassignment.",
      true,
    );
    return;
  }
  openForm(
    "Reassign the whole practice.",
    "All unfinished responsibilities transfer together. Completed work, deadlines and actual actor history remain intact.",
    [
      field("New accountable owner", "newOwnerId", choices[0].value, {
        choices,
      }),
      field("Reason", "reason", "", { multiline: true, maxLength: 500 }),
    ],
    "Reassign practice locally",
    (data) => ({
      type: "practice.reassign",
      practiceId: state.view.practice.id,
      newOwnerId: String(data.get("newOwnerId")),
      reason: String(data.get("reason")),
    }),
    "Whole-practice reassignment is saved locally. Historic credit stays with each actual actor.",
  );
}
async function executeCommand(command, key) {
  if (state.pending && state.pending.key !== key)
    throw new Error(
      "Check or retry the unconfirmed local action first. Its original retry key is preserved.",
    );
  const request = { actorId: state.actorId, key, ...command };
  setPending(request);
  identitySelect.disabled = true;
  let data;
  try {
    data = await api("/api/command", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });
  } catch (error) {
    identitySelect.disabled = false;
    if (error.knownResponse) {
      setPending(null);
      render();
      throw error;
    }
    // A transport failure is uncertain until persisted state is checked.
    try {
      const recovery = await api(
        `/api/recovery?actorId=${encodeURIComponent(request.actorId)}&key=${encodeURIComponent(key)}`,
      );
      if (recovery.state === "confirmed") {
        setPending(null);
        await loadView();
        return recovery.result;
      }
    } catch {
      /* preserve the uncertain command for explicit recovery */
    }
    render();
    throw error;
  }
  setPending(null);
  identitySelect.disabled = false;
  if (data.view) {
    state.view = data.view;
    render();
  } else await loadView();
  return data.result;
}
async function runQuickCommand(command, successMessage) {
  try {
    await executeCommand(command, crypto.randomUUID());
    announce(successMessage);
  } catch (error) {
    announce(error.message || "The local action failed.", true);
  }
}
async function recoverPending() {
  const pending = state.pending;
  if (!pending || pending.actorId !== state.actorId) return;
  try {
    const result = await api(
      `/api/recovery?actorId=${encodeURIComponent(pending.actorId)}&key=${encodeURIComponent(pending.key)}`,
    );
    if (result.state === "confirmed") {
      setPending(null);
      await loadView();
      announce(
        "The saved action was confirmed. No duplicate upload or task was created.",
      );
    } else
      announce(
        "The local store cannot confirm this action. Your same retry key is retained. Use Retry this same action to resend the unchanged request.",
        true,
      );
  } catch (error) {
    announce(error.message || "Recovery could not be checked.", true);
  }
}
async function retryPending() {
  const pending = state.pending;
  if (!pending || pending.actorId !== state.actorId) return;
  try {
    const { actorId, key, ...command } = pending;
    await executeCommand(command, key);
    announce("The original action is confirmed using its same retry key.");
  } catch (error) {
    announce(
      error.message || "The original action could not be confirmed.",
      true,
    );
  }
}
identitySelect.addEventListener("change", async () => {
  if (state.switching) return;
  state.switching = true;
  identitySelect.disabled = true;
  const previousActorId = state.actorId;
  state.actorId = identitySelect.value;
  restoreActorPending();
  state.view = null;
  dialog.close();
  main.replaceChildren(
    el("div", "loading", "Opening the selected synthetic scope…"),
  );
  announce("");
  try {
    await loadView();
    updateNav();
  } catch (error) {
    state.actorId = previousActorId;
    restoreActorPending();
    identitySelect.value = previousActorId;
    announce(
      error.message || "This identity cannot access the selected practice.",
      true,
    );
    try {
      await loadView();
    } catch {
      main.append(
        empty(
          "Workspace unavailable.",
          "The local server is not currently returning this scope.",
        ),
      );
    }
  } finally {
    state.switching = false;
    identitySelect.disabled = false;
  }
});
window.addEventListener("hashchange", () =>
  routeTo(location.hash.slice(1), false),
);
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && dialog.open) dialog.close();
});
async function start() {
  try {
    const session = await api("/api/session");
    state.identities = session.identities || [];
    const savedUi = readSession(uiSessionKey);
    state.actorId = state.identities.some(
      (item) => item.id === savedUi?.actorId,
    )
      ? savedUi.actorId
      : session.actorId || state.identities[0]?.id;
    for (const identity of state.identities) {
      const pending = savedUi?.pendingByActor?.[identity.id];
      if (
        pending?.actorId === identity.id &&
        typeof pending.key === "string" &&
        typeof pending.type === "string"
      )
        state.pendingByActor[identity.id] = pending;
    }
    restoreActorPending();
    identitySelect.replaceChildren();
    for (const identity of state.identities) {
      const option = el(
        "option",
        "",
        `${identity.name} · ${nice(identity.role)}`,
      );
      option.value = identity.id;
      identitySelect.append(option);
    }
    identitySelect.value = state.actorId;
    const initial = location.hash.slice(1);
    state.screen = navItems.some((item) => item[0] === initial)
      ? initial
      : "home";
    updateNav();
    await loadView();
  } catch (error) {
    main.replaceChildren(
      empty(
        "The local workspace is unavailable.",
        "Start the local V2 server and reload this page. No external connection is used.",
      ),
    );
    announce(error.message || "Unable to open local fixtures.", true);
  }
}
start();
