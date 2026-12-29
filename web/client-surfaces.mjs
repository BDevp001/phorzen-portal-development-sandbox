import {
  escapeHtml as esc,
  documentRequestState,
  newestHistory,
} from "./portal-model.mjs";
import { documentContext, documentHistory } from "./client-dialogs.mjs";

export const documentStatus = (m, r) =>
  r.databaseStatus ??
  {
    requested: "Requested for your file",
    "needs-update": "Updated copy requested",
    "pending-review": "Received · awaiting review",
    approved: "Reviewed copy on file",
  }[documentRequestState(m, r).phase] ??
  "No current request";
const sorted = newestHistory;
export function updateContext(event, model) {
  const c = event.displayContext ?? {};
  return (
    [c.providers?.join(", "), c.payers?.join(", "), c.documentTitle]
      .filter(Boolean)
      .join(" · ") || model.practice.name
  );
}
function normalizeHistorySearch(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}@._-]+/gu, " ")
    .trim();
}
export function historySearchMatches(event, model, search, ui) {
  const terms = normalizeHistorySearch(search).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = normalizeHistorySearch(
    [
      event.summary,
      event.clientDetails,
      event.reference,
      event.at,
      ui.date(event.at),
      updateContext(event, model),
      event.displayContext?.category,
    ]
      .filter(Boolean)
      .join(" "),
  );
  return terms.every((term) => haystack.includes(term));
}
export function progressSheet(m, { stats }) {
  return {
    title: "Your file progress",
    html: `<p class="c6-sheet-context">${m.checks.approved} of ${m.checks.total} verified document checks</p>${stats(m, false)}<p>${m.milestones.sent} of ${m.milestones.total} enrollments have recorded submissions; ${m.milestones.confirmed} have verified final confirmation; ${m.milestones.effective} are currently in network.</p><p>The gauge counts reviewed document requirements in this practice. Receipt awaiting review earns no approval credit. Earlier valid evidence can remain on file while a new correction is requested.</p><p>Payer submission, confirmation and effective participation are separate recorded milestones.</p>`,
  };
}
export function updateSheet(m, event, { date }) {
  const c = event.displayContext ?? {};
  return {
    title: c.headline ?? event.summary,
    html: `<p class="c6-sheet-context">${esc(updateContext(event, m))} · ${esc(date(event.at))}</p><p>${esc(event.summary)}</p>${event.clientDetails ? `<p>${esc(event.clientDetails)}</p>` : ""}${c.actorName ? `<p class="c6-footnote">Recorded by ${esc(c.actorName)}</p>` : ""}${event.reference ? `<div class="c6-reference"><span>Recorded reference <strong>${esc(event.reference)}</strong></span></div>` : ""}<p class="c6-footnote">This is a saved update. Opening or returning to it does not add work or advance progress.</p>`,
  };
}
function docButton(m, r, { button }, primary = true) {
  const p = documentRequestState(m, r),
    action = m.actions.find(
      (a) => a.kind === "document.upload" && a.requirementId === r.id,
    );
  return p.needsClient && action
    ? button(
        "Review document request →",
        "action",
        action.id,
        primary ? "c6-primary" : "c6-text-link",
      )
    : button(
        "View receipt & history →",
        "document-status",
        r.id,
        primary ? "c6-primary" : "c6-text-link",
      );
}
function docPreview(m, r) {
  const p = documentRequestState(m, r);
  return `<div class="c6-document-preview"><div class="c6-paper" aria-hidden="true"><strong>DOC</strong><span></span><span></span><i>Demo copy</i></div><div class="c6-preview-caption"><strong>${esc(r.title)}</strong><p>${esc(documentContext(m, r.id).scope)}</p><span>${esc(documentStatus(m, r))}</span></div></div>`;
}
export function requestsPage(m, ui) {
  const states = m.requirements.map((r) => ({
      r,
      p: documentRequestState(m, r),
    })),
    needs = states.filter((x) => x.p.needsClient),
    pending = states.filter((x) => x.p.pending),
    feature = needs[0]?.r ?? pending[0]?.r ?? m.requirements[0],
    others = needs.slice(1);
  return `<div class="c6-page-title"><p class="c6-overline">Your file</p><h1>Documents</h1><p>${needs.length ? `${needs.length} document request${needs.length === 1 ? " needs" : "s need"} your attention.` : pending.length ? "Your copy is with your team." : "Your current document history stays here."}</p></div><div class="c6-checkbar r11-checkbar"><div><span>Document requirements reviewed</span><strong>${m.checks.approved} of ${m.checks.total}</strong></div><progress value="${m.checks.approved}" max="${Math.max(1, m.checks.total)}" aria-label="${m.checks.approved} of ${m.checks.total} document checks reviewed"></progress></div>${feature ? `<section class="c6-document-feature">${docPreview(m, feature)}${docButton(m, feature, ui)}<p>${documentRequestState(m, feature).pending ? "No need to upload the same copy again. Receipt alone does not count as approval." : "This request stays with its exact provider, payer and document. Other enrollments continue."}</p></section>` : '<div class="c6-empty"><h2>No document requests yet.</h2><p>Your team’s requests will appear here when they are recorded.</p></div>'}${others.length ? `<section class="portal-request-list"><h2>Also needs you</h2>${others.map(({ r }) => `<article><h3>${esc(r.title)}</h3><p>${esc(documentContext(m, r.id).scope)}</p>${docButton(m, r, ui, false)}</article>`).join("")}</section>` : ""}<section class="c6-reviewed"><h2>Already reviewed</h2>${
    states
      .filter((x) => x.r.approvedVersionId)
      .map(({ r, p }) => {
        const v = r.versions.find((v) => v.id === r.approvedVersionId);
        return `<article class="portal-reviewed-row">${ui.icon("check")}<div><strong>${esc(r.title)}</strong><small>Version ${esc(v?.number ?? "")} · ${esc(ui.date(v?.reviewedAt ?? v?.receivedAt))}</small>${p.needsClient ? "<p>Earlier reviewed copy retained · An updated copy is still requested.</p>" : p.pending ? "<p>Earlier reviewed copy retained · New version awaiting review.</p>" : ""}${docButton(m, r, ui, false)}</div></article>`;
      })
      .join("") || "<p>No document version has been approved yet.</p>"
  }</section><section class="portal-request-list"><h2>All document history</h2>${m.requirements.map((r) => `<article><h3>${esc(r.title)}</h3><p>${esc(documentStatus(m, r))}</p>${ui.button("View receipt & history", "document-status", r.id, "c6-text-link")}</article>`).join("")}</section>`;
}
export function documentStatusSheet(m, r, ui) {
  const p = documentRequestState(m, r),
    current = p.current,
    optional = m.actions.find(
      (a) => a.kind === "document.upload" && a.requirementId === r.id,
    );
  return {
    title: p.pending
      ? "Document received"
      : p.needsClient
        ? "An update is still needed."
        : r.approvedVersionId
          ? "Your copy is reviewed."
          : "Your document history.",
    html: `<p class="c6-sheet-context">${esc(documentContext(m, r.id).scope)}</p><p>${r.databaseDocument ? `${esc(r.databaseNote ?? "Database document record")}${r.hasFile ? " · A text file is attached." : " · No file is attached."}` : p.pending ? "Your copy is saved. Your team reviews this version next; no re-upload is needed." : p.needsClient ? "Your team has an open request for an updated copy. An earlier approved version can remain valid without closing this request." : "Each saved receipt and review stays with its exact version."}</p>${r.databaseDocument && r.hasFile ? ui.button("View saved file", "local-document-download", r.id, "c6-text-link") : ""}${p.needsClient ? docButton(m, r, ui) : ""}${current ? ui.button("View saved file", "download", current.id, "c6-text-link") : ""}${p.optional && optional ? `<details class="c6-sheet-detail"><summary>Optional replacement</summary><p>Adding another copy does not change the review of the existing version.</p>${ui.button("Add another copy (optional)", "action", optional.id, "c6-text-link")}</details>` : ""}${documentHistory(r, ui.date)}`,
  };
}
export function historyPage(m, ui, options = {}) {
  const records = sorted(m.history ?? []),
    database = !!m.databaseRecords,
    filters = [
      ["all", "All updates"],
      ["enrollment", "Enrollments"],
      ["document", "Documents"],
      ["notification", "Notifications"],
      ["email", "Email logs"],
      ["followup", "Payer follow-ups"],
    ],
    filter = database && filters.some(([id]) => id === options.filter)
      ? options.filter
      : "all",
    categoryRecords =
      database && filter !== "all"
        ? records.filter((e) => e.displayContext?.category === filter)
        : records,
    query = String(options.search ?? "").trim(),
    matching = query
      ? categoryRecords.filter((e) => historySearchMatches(e, m, query, ui))
      : categoryRecords,
    pageSize = 8,
    pages = Math.ceil(matching.length / pageSize),
    page = Math.min(options.page ?? 0, Math.max(0, pages - 1)),
    visible = matching.slice(page * pageSize, (page + 1) * pageSize);
  const pagination =
    database && pages > 1
      ? `<nav class="portal-pagination activity-pagination" aria-label="Activity pages"><button type="button" data-activity-page="${page - 1}" ${page === 0 ? "disabled" : ""}>Previous</button><span>Showing ${page * pageSize + 1}–${Math.min((page + 1) * pageSize, matching.length)} of ${matching.length}</span><button type="button" data-activity-page="${page + 1}" ${page >= pages - 1 ? "disabled" : ""}>Next</button></nav>`
      : "";
  const filtersHtml = database
    ? `<nav class="activity-filters" aria-label="Filter timeline updates">${filters.map(([id, label]) => `<button type="button" data-activity-filter="${id}" aria-pressed="${filter === id}">${label}</button>`).join("")}</nav>`
    : "";
  const selectedLabel =
      filters.find((item) => item[0] === filter)?.[1] ?? "All updates",
    matchCount = `${matching.length} ${query ? (matching.length === 1 ? "match" : "matches") : matching.length === 1 ? "update" : "updates"}`,
    searchHtml = `<label class="portal-list-search activity-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg><input type="search" data-activity-search autocomplete="off" aria-controls="client-activity-results" aria-label="Search ${esc(selectedLabel.toLowerCase())}" placeholder="Search ${esc(selectedLabel.toLowerCase())}" value="${esc(options.search ?? "")}"></label>`,
    emptyTitle = query
      ? "No updates match your search."
      : filter === "all"
        ? "No saved updates yet."
        : `No ${esc(selectedLabel.toLowerCase())} yet.`,
    emptyDescription = query
      ? "Try a different search or reset to see all updates."
      : filter === "all"
        ? "Your updates will appear here."
        : "Reset the filter to see all updates.",
    reset = query || filter !== "all"
      ? '<button type="button" class="c6-text-link" data-activity-reset>Reset search and filters</button>'
      : "";
  const events = visible.map((event) => {
    const context = event.displayContext;
    const category = filters.find(([id]) => id === context?.category)?.[1];
    const unread = context?.category === "notification" && context.read !== true;
    return `<article>
      <div class="activity-meta">
        ${category ? `<span>${esc(category)}</span>` : ""}
        ${unread ? '<strong>Unread</strong>' : ""}
        <time>${esc(ui.date(event.at))}</time>
      </div>
      ${context?.actorName ? `<div class="activity-actor">${esc(context.actorName)}</div>` : ""}
      <h3>${esc(event.summary)}</h3>
      <p>${esc(updateContext(event, m))}</p>
      ${event.clientDetails ? `<p>${esc(event.clientDetails)}</p>` : ""}
      ${event.reference ? `<div class="c6-reference"><span>Recorded reference <strong>${esc(event.reference)}</strong></span></div>` : ""}
    </article>`;
  }).join("");
  return `<div class="c6-page-title"><p class="c6-overline">Your journey</p><h1>Your timeline</h1><p>${database ? "Your latest updates appear first." : "Saved changes and completed steps. Each enrollment keeps its own outcome."}</p></div>${filtersHtml}<div class="activity-results-tools">${searchHtml}<p id="activity-result-count" class="activity-count" role="status"><strong>${esc(selectedLabel)}</strong> · ${matchCount}</p></div><section id="client-activity-results" class="c6-history c6-activity" tabindex="-1" aria-labelledby="activity-result-count">${events || `<div class="c6-empty"><h2>${emptyTitle}</h2><p>${emptyDescription}</p>${reset}</div>`}</section>${database ? pagination : `<section class="c6-history-links"><h2>Payer follow-up histories</h2>${m.applications.map((a) => ui.link(`${esc(a.payer)} · ${esc(a.provider)} →`, "application", a.id, "c6-history-link")).join("")}</section>`}`;
}
export function updatesSheet(m, ui) {
  const needs = m.requirements.filter(
      (r) => documentRequestState(m, r).needsClient,
    ),
    docs = sorted(m.history).filter(
      (e) => e.displayContext?.category === "document",
    );
  return {
    title: needs.length ? "Something needs you." : "You’re up to date.",
    html: `<p class="c6-sheet-context">Saved updates in ${esc(m.practice.name)}</p><h3>Needs your attention</h3>${needs.length ? needs.map((r) => `<article class="c6-profile"><strong>${esc(r.title)}</strong><p>${esc(documentContext(m, r.id).scope)}</p>${docButton(m, r, ui, false)}</article>`).join("") : "<p>No client document action is required right now.</p>"}<h3>Document updates</h3>${docs.length ? docs.map((e) => `<article class="t10-update-history c6-profile"><time>${esc(ui.date(e.at))}</time><strong>${esc(e.summary)}</strong><p>${esc(updateContext(e, m))}</p></article>`).join("") : "<p>No saved document update yet.</p>"}<p class="c6-footnote">Completed payer follow-ups stay in each enrollment’s history. No future staff schedule is shown. This demo sends no email or push notification.</p>${ui.link("View your timeline →", "activity")}`,
  };
}
export function notificationsPopover(m, ui) {
  const notices = sorted(m.history ?? []).filter(
      (event) => event.displayContext?.category === "notification",
    ),
    unread = notices.filter(
      (event) => event.displayContext?.read !== true,
    ).length;
  return {
    html: `<section id="c6-notification-popover" class="c6-notification-popover" aria-label="Notifications" ${
      ui.open ? "" : "hidden"
    }><header class="c6-notification-popover-header"><h2>Notifications <span>${
      `${unread} unread`
    }</span></h2>${
      unread
        ? '<button type="button" class="c6-text-link" data-action="mark-all-notifications-read">Mark all as read</button>'
        : ""
    }</header>${
      notices.length
        ? `<div class="c6-notification-list">${notices
            .map(
              (event) =>
                `<article class="c6-notification-item ${event.displayContext?.read === true ? "is-read" : "is-unread"}"><span class="c6-notification-item-icon">${event.displayContext?.read === true ? ui.icon("check") : '<span class="c6-notification-unread-dot" aria-hidden="true"></span>'}</span><div><div class="c6-notification-item-heading"><strong>${esc(event.summary)}</strong>${event.displayContext?.read !== true ? "<span>Unread</span>" : ""}<time>${esc(ui.date(event.at))}</time></div>${event.clientDetails ? `<p>${esc(event.clientDetails)}</p>` : ""}<button type="button" class="c6-text-link c6-notification-details" data-action="view-notification" data-id="${esc(event.displayContext?.notificationId)}">View details</button>${event.displayContext?.read !== true ? `<button type="button" class="c6-text-link" data-action="mark-notification-read" data-id="${esc(event.displayContext?.notificationId)}">Mark as read</button>` : ""}</div></article>`,
            )
            .join("")}</div>`
        : '<div class="c6-notification-empty"><strong>No notifications yet.</strong><p>In-app alerts will appear here.</p></div>'
    }<footer class="c6-notification-popover-footer"><p>Check Documents for requests and review status, and Activity for your update history.</p><nav aria-label="Related pages"><a href="#/client/documents">Open Documents</a><a href="#/client/activity">View Activity</a></nav></footer></section>`,
    unread,
  };
}
const supportStatuses = {
  "waiting-on-team": "Waiting for your team",
  "waiting-on-client": "Waiting for your reply",
  resolved: "Closed",
};

const supportCategories = {
  general: "General question",
  documents: "Document request",
  enrollment: "Payer enrollment",
  practice: "Practice details",
};

function supportBadge(status) {
  return `<small data-support-status="${esc(status)}">${esc(supportStatuses[status] ?? status)}</small>`;
}

function supportConversation(thread, m, ui, draft) {
  const messages = thread.messages
    .map(
      (message) => `<li${m.databaseRecords && message.actorName === "You" ? ' class="is-own-message"' : ""}>
        <div class="portal-support-message-header">
          <strong>${esc(message.actorName)}</strong>
          <time>${esc(ui.date(message.at))}</time>
        </div>
        <p>${esc(message.text)}</p>
      </li>`,
    )
    .join("");
  const reply = m.databaseRecords && thread.status !== "resolved"
    ? `<form class="portal-form portal-inline-support" data-client-support-reply data-ticket-id="${esc(thread.id)}">
        <label for="support-reply-${esc(thread.id)}">Your reply</label>
        <textarea id="support-reply-${esc(thread.id)}" name="comment" required maxlength="2000" rows="4" placeholder="Write a reply…">${esc(draft.ticketId === thread.id ? (draft.comment ?? "") : "")}</textarea>
        <p data-support-reply-error role="alert"></p>
        <button class="c6-primary" type="submit">Send reply ${ui.icon("arrow")}</button>
      </form>`
    : "";
  const actions = m.actions
    .filter((action) => action.threadId === thread.id)
    .map((action) => ui.button(esc(action.label), "action", action.id, "c6-text-link"))
    .join("");
  return `<section class="c6-messages recent-messages"><article class="portal-support-conversation">
    <div class="portal-support-conversation-header"><span>${esc(supportCategories[thread.category] ?? thread.category ?? "General question")}</span>${supportBadge(thread.status)}</div>
    ${messages ? `<ol class="portal-support-thread" aria-label="Messages">${messages}</ol>` : "<p>No messages yet.</p>"}
    ${reply}${actions}
  </article></section>`;
}

export function supportPage(m, ui, draft = {}, requestDraft = {}, threadId) {
  const ownerName = m.databaseRecords ? null : m.practice.ownerName,
    owner = ownerName?.split(" · ")[0] || "Your credentialing team",
    open = m.actions.find((a) => a.kind === "support.open"),
    topics = [
      "My document request",
      "An enrollment update",
      "My practice details",
      "Something else",
    ],
    subject = draft.subject ?? topics[0];
  const selected = m.threads.find((thread) => thread.id === threadId);
  if (threadId)
    return `<header class="c6-page-title">${ui.link("← All support conversations", "support", "", "c6-text-link")}<h1>${esc(selected?.subject ?? "Conversation unavailable")}</h1></header>${
      selected
        ? supportConversation(selected, m, ui, draft)
        : '<p role="status">This conversation could not be found in your practice.</p>'
    }`;
  const threadList = m.threads
    .map((thread) => {
      const latest = thread.messages.at(-1);
      const summary = `<span class="portal-support-list-text">
        <strong>${esc(thread.subject)}</strong>
        <span>${esc(supportCategories[thread.category] ?? thread.category ?? "General question")}</span>
        ${latest?.at ? `<time>${esc(ui.date(latest.at))}</time>` : ""}
      </span>${supportBadge(thread.status)}`;
      return `<li>${ui.link(summary, "support", thread.id, "portal-support-list-link")}</li>`;
    })
    .join("");
  const conversationSection = `<section class="c6-messages recent-messages"><div class="c6-section-heading portal-support-list-heading"><h2>Your conversations</h2>${m.databaseRecords ? ui.button("New request", "start-support-request", "", "c6-primary") : ""}</div>${
    threadList
      ? `<ul class="portal-support-list">${threadList}</ul>`
      : "<p>No conversations yet.</p>"
  }</section>`;
  const createTicket =
    m.databaseRecords
      ? `<section class="c6-profile c6-support-new"><h2>Start a support request</h2><p>Choose a topic and tell your practice team what you need.</p><form id="local-create-support-form" class="portal-form" ${requestDraft.ticketId ? `data-ticket-id="${esc(requestDraft.ticketId)}"` : ""}><label for="new-support-category">Topic</label><select id="new-support-category" name="category" required><option value="general" ${!requestDraft.category || requestDraft.category === "general" ? "selected" : ""}>General question</option><option value="documents" ${requestDraft.category === "documents" ? "selected" : ""}>Document request</option><option value="enrollment" ${requestDraft.category === "enrollment" ? "selected" : ""}>Payer enrollment</option><option value="practice" ${requestDraft.category === "practice" ? "selected" : ""}>Practice details</option></select><label for="new-support-subject">Subject</label><input id="new-support-subject" name="subject" maxlength="160" required placeholder="Briefly describe your question" value="${esc(requestDraft.subject ?? "")}"><label for="new-support-description">Message</label><textarea id="new-support-description" name="description" rows="4" maxlength="4000" required placeholder="Share the details your team needs…">${esc(requestDraft.description ?? "")}</textarea><p id="new-support-error" role="alert"></p><p class="c6-footnote">Saved in your practice conversation. No email or external message is sent.</p><button class="c6-primary" type="submit">Send support request ${ui.icon("arrow")}</button></form></section>`
      : "";
  return `<header class="c6-page-title"><p class="c6-overline">Your practice</p><h1>Support</h1><p>Ask your credentialing team a question or follow up on an existing request.</p></header><div class="c6-specialist"><span class="c6-avatar c6-maya" aria-hidden="true">${
    ownerName
      ? esc(
          owner
            .split(/\s+/)
            .slice(0, 2)
            .map((name) => name[0])
            .join(""),
        )
      : ui.icon("help")
  }</span><span><strong>${esc(owner)}</strong><small>Practice support</small></span></div>${m.databaseRecords ? conversationSection + createTicket : open ? `<form id="command-form" class="portal-form portal-inline-support" data-action-id="${esc(open.id)}"><label for="support-topic">What’s it about?</label><select id="support-topic" name="subject">${[...new Set([...topics, subject])].map((t) => `<option ${t === subject ? "selected" : ""}>${esc(t)}</option>`).join("")}</select><label for="support-message">Your message</label><textarea id="support-message" name="text" required maxlength="2000" rows="5" placeholder="Tell your team what you need a hand with…">${esc(draft.text ?? "")}</textarea><p id="form-error" role="alert"></p><p class="c6-footnote">Use fictional information. This demo saves your conversation in the sandbox and sends no email or notification.</p><button class="c6-primary" type="submit">Save demo message ${ui.icon("arrow")}</button><details class="c6-sheet-detail"><summary>Link an enrollment (optional)</summary><label for="support-application">Which enrollment?</label><select id="support-application" name="applicationId"><option value="">Practice question</option>${m.applications.map((a) => `<option value="${esc(a.id)}" ${draft.applicationId === a.id ? "selected" : ""}>${esc(a.provider)} · ${esc(a.payer)}</option>`).join("")}</select></details><p class="c6-draft-status">${draft.text ? "Your unsent draft is kept in this session." : ""}</p></form>` : "<p>No new conversation action is available in this scope."}${m.databaseRecords ? "" : conversationSection}`;
}
