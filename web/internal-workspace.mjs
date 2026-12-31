import { escapeHtml as esc } from "./portal-model.mjs";
import {
  internalModel,
  internalRows,
  internalHash,
  internalSegments,
  internalStatuses,
  internalPriorities,
  internalQueueTiming,
  internalWorkDay,
} from "./internal-model.mjs";
import { managementPage } from "./internal-management-pages.mjs";
const label = {
  dashboard: "Dashboard",
  performance: "Performance",
  practices: "Practices",
  actions: "Action Tracker",
  documents: "Documents",
  submissions: "Submissions",
  followups: "Follow-Ups",
  reporting: "Reporting",
  "lead-queue": "Lead Queue",
  support: "Support",
  "insurance-taxonomy": "Insurances / Taxonomy",
  "two-factor": "2FA Requests",
  "staff-management": "Staff Management",
  "task-controls": "Task Controls",
  "reminders-audit": "Reminders / Audit",
  configuration: "Practice responsibility",
  settings: "Settings",
  application: "Application",
};
const date = (v) => {
  if (!v) return "Not recorded";
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Karachi",
    }).format(new Date(v));
  } catch {
    return "Date unavailable";
  }
};
const href = (r, updates = {}) => internalHash({ ...r, ...updates });
const link = (title, r, updates = {}, cls = "internal-link") =>
  `<a class="${cls}" href="${esc(href(r, updates))}">${esc(title)}</a>`;
const summaryLink = (
  title,
  count,
  r,
  updates = {},
  cls = "internal-summary-link",
) =>
  `<a class="${cls}" href="${esc(href(r, updates))}"><span>${esc(title)}</span><strong>${count}</strong>${cls.includes("dashboard") ? "<small>Open document approval</small>" : ""}</a>`;
const act = (action, disabled = false) => {
  const request = action.kind === "staff.document.request";
  return `<button type="button" class="internal-action" data-action="${request ? "request-staff-document" : "action"}" data-id="${esc(request ? action.documentId : action.id)}" ${disabled ? "disabled" : ""}>${esc(action.label.replace(/synthetic /g, ""))}</button>`;
};
const versionLink = (v) =>
  v
    ? `<button type="button" class="internal-link" data-action="download" data-id="${esc(v.id)}">View version ${v.number}</button>`
    : "";
function context(row) {
  return row.scope.length
    ? row.scope
        .map(
          (s) =>
            `<span>${esc(s.provider)} · ${esc(s.payer)} · ${esc(s.state)}</span>`,
        )
        .join("")
    : "<span>Practice document</span>";
}
function staffDocumentStatus(row) {
  const status = row.documentStatus ?? row.status;
  if (status === "Action Required") return "Waiting for upload";
  if (status === "Verification Pending")
    return row.hasFile ? "Ready for review" : "Saved file unavailable";
  return status;
}
function table(m, rows, pending) {
  return `<div class="internal-table-scroll"><table class="internal-table internal-work-table"><caption class="sr-only">Work for ${esc(m.practice.name)}</caption><thead><tr><th scope="col">Work / evidence</th><th scope="col">Provider / payer</th><th scope="col">Current state</th><th scope="col">Next action</th></tr></thead><tbody>${rows.map((row) => `<tr data-work-id="${esc(row.id)}"><th scope="row"><strong>${esc(row.title)}</strong>${row.version ? `<small>Version ${row.version.number} · ${esc(row.version.fileName)}</small>${versionLink(row.version)}` : ""}${row.hasFile && row.documentId && !row.actions.some((a) => a.kind === "document.approve") ? `<button type="button" class="internal-link" data-action="staff-document-preview" data-id="${esc(row.documentId)}">View uploaded file</button><pre class="internal-file-preview" data-staff-document-preview hidden></pre>` : ""}${row.completedAt ? `<small>Occurred ${esc(date(row.completedAt))}<br>Recorded ${esc(date(row.recordedAt))}<br>By ${esc(row.completedBy === m.actor.id ? m.actor.name : row.completedBy)}</small>` : ""}</th><td class="internal-context">${context(row)}</td><td><span class="internal-state" data-state="${row.group}">${esc(m.actor.role === "staff" && row.documentId ? staffDocumentStatus(row) : row.status)}</span>${row.timing && row.timing !== "waiting_on_client" ? `<small>${esc(internalPriorities[row.timing])} · ${esc(row.hardDueDate)}</small>` : ""}${row.waitingOnClient && row.group === "waiting" ? "<small>Waiting on client</small>" : ""}${row.blockers?.length ? `<small>${row.blockers.map(esc).join("<br>")}</small>` : ""}</td><td><div class="internal-row-actions">${row.actions.map((a) => (a.kind === "document.approve" && a.documentId ? `<button type="button" class="internal-action" data-action="approve-document" data-id="${esc(a.documentId)}" ${pending ? "disabled" : ""}>Review document</button>` : act(a, !!pending))).join("") || '<span class="internal-muted">No additional manual update</span>'}</div></td></tr>`).join("") || '<tr><td colspan="4" class="internal-empty">No records match these filters.</td></tr>'}</tbody></table></div>`;
}
function tabs(m, r) {
  return `<section class="internal-journey" aria-label="Practice, provider and work context"><div class="internal-journey-step"><small>Practice</small><strong>${esc(m.practice.name)}</strong></div><div class="internal-journey-arrow" aria-hidden="true">→</div><div class="internal-journey-step">${link("Provider directory", r, { page: "practices", view: "providers", segment: undefined, status: undefined, requirementId: undefined })}<small>Provider and state-license context</small></div><div class="internal-journey-arrow" aria-hidden="true">→</div><div class="internal-journey-work"><small>Work tabs</small><nav class="internal-tabs" aria-label="Practice work sections">${[
    ["documents", "Documents"],
    ["submissions", "Submissions"],
    ["followups", "Follow-Ups"],
  ]
    .map(([page, title]) =>
      link(
        title,
        r,
        {
          page,
          segment: undefined,
          status: undefined,
          requirementId: undefined,
        },
        r.page === page ? "selected" : "",
      ),
    )
    .join("")}</nav></div></section>`;
}
function reviewTools(r, list, selectedStatus) {
  const isActionTracker = r.page === "actions";
  return `<div class="internal-list-tools">
    <label>${isActionTracker ? "Search work" : "Search reviews"}<input type="search" data-internal-search
      placeholder="Search documents, providers, or payers" value="${esc(list.search ?? "")}"></label>
    <label>Status<select data-internal-filter>
      <option value="all" ${selectedStatus === "all" ? "selected" : ""}>${isActionTracker ? "All work" : "All reviews"}</option>
      <option value="needs_action" ${selectedStatus === "needs_action" ? "selected" : ""}>Needs action</option>
      <option value="waiting" ${selectedStatus === "waiting" ? "selected" : ""}>Waiting</option>
      <option value="completed" ${selectedStatus === "completed" ? "selected" : ""}>${isActionTracker ? "Completed" : "Recorded reviews"}</option>
    </select></label>
    <label>Per page<select data-internal-page-size>
      <option value="5" ${(list.pageSize ?? 5) === 5 ? "selected" : ""}>5 records</option>
      <option value="10" ${list.pageSize === 10 ? "selected" : ""}>10 records</option>
    </select></label>
  </div>`;
}
function reviewPagination(page, pageSize, total) {
  const first = total ? page * pageSize + 1 : 0;
  const last = Math.min((page + 1) * pageSize, total);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return `<nav class="internal-pagination" aria-label="Review pages">
    <button type="button" data-action="internal-page" data-id="previous" ${page === 0 ? "disabled" : ""}>Previous</button>
    <span>Showing ${first}–${last} of ${total}</span>
    <button type="button" data-action="internal-page" data-id="next" ${page >= pageCount - 1 ? "disabled" : ""}>Next</button>
  </nav>`;
}
function queue(m, r, pending, list = {}) {
  const isDocumentsPage = r.page === "documents";
  const isStaffActionTracker = m.actor.role === "staff" && r.page === "actions";
  const isSupervisorActionTracker = m.actor.role === "supervisor" && r.page === "actions";
  const selectedStatus = r.status ?? "all";
  const searchText = (list.search ?? "").trim().toLowerCase();
  const pageSize = list.pageSize === 10 ? 10 : 5;
  const hasFilters = searchText || r.status || r.priority || r.requirementId || (r.segment && r.segment !== "overall");
  const clearFilters = '<button type="button" class="internal-action" data-action="clear-action-filters">Clear filters</button>';

  // Filter only rows already authorized and loaded for this practice.
  let rows = internalRows(m, {
    ...r,
    status:
      isDocumentsPage && selectedStatus === "all" ? undefined : selectedStatus,
  });
  if (searchText) {
    rows = rows.filter((row) =>
      [
        row.title,
        row.status,
        ...row.scope.flatMap((item) => [item.provider, item.payer, item.state]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(searchText),
    );
  }

  let priorities = "";
  if (isStaffActionTracker) {
    const today = internalWorkDay(Date.now(), m.practice.timeZone);
    rows = rows.map((row) => ({
      ...row,
      timing:
        row.group === "waiting" && row.waitingOnClient
          ? "waiting_on_client"
          : internalQueueTiming(row, today),
    }));
    priorities = `<nav class="internal-summary internal-doc-summary internal-work-priorities" aria-label="Work priorities">${Object.entries(
      internalPriorities,
    )
      .map(([key, title]) => {
        const selected = r.priority === key;
        return `<a class="internal-summary-link${selected ? " selected" : ""}" data-priority="${key}" href="${esc(href(r, { priority: selected ? undefined : key }))}"${selected ? ' aria-current="true"' : ""}><span>${title}</span><strong>${rows.filter((row) => row.timing === key).length}</strong></a>`;
      })
      .join("")}</nav>`;
    if (r.priority) rows = rows.filter((row) => row.timing === r.priority);
  }

  // Keep the selected page inside the filtered result range.
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(list.page ?? 0, pageCount - 1);
  const visibleRows = rows.slice(page * pageSize, (page + 1) * pageSize);
  const segment =
    r.segment ??
    (isDocumentsPage
      ? "document_approval"
      : r.page === "submissions"
        ? "submissions"
        : r.page === "followups"
          ? "provider_followups"
          : "overall");
  const segmentLinks = Object.entries(internalSegments)
    .map(([key, title]) =>
      link(
        title,
        r,
        {
          page: "actions",
          segment: key,
          status: undefined,
          requirementId: undefined,
        },
        !r.status && segment === key ? "selected" : "",
      ),
    )
    .join("");
  const statusLinks = Object.entries(internalStatuses)
    .map(([key, title]) =>
      link(
        title,
        r,
        { segment: undefined, status: key },
        r.status === key ? "selected" : "",
      ),
    )
    .join("");
  const summaries = `<div class="internal-summary internal-doc-summary">
    ${[
      ["needs_action", "Needs action"],
      ["waiting", "Waiting"],
      ["completed", "Recorded reviews"],
    ]
      .map(([key, title]) =>
        summaryLink(
          title,
          m.rows.filter(
            (row) => row.segment === "document_approval" && row.group === key,
          ).length,
          r,
          { page: "documents", status: key },
          `internal-summary-link ${selectedStatus === key ? "selected" : ""}`,
        ),
      )
      .join("")}
  </div>`;

  return `<h1>${esc(label[r.page])}</h1>
    <p class="internal-intro">${
      isDocumentsPage || segment === "document_approval"
        ? "Review requested files, check saved uploads, and see completed reviews."
        : "Review and record the work here once. Linked tasks and history follow the saved action."
    }</p>
    ${
      isDocumentsPage || segment === "document_approval"
        ? `<details class="internal-muted"><summary>Document status meanings</summary><p><strong>${m.actor.role === "staff" ? "Waiting for upload" : "Action Required"}</strong> — waiting for the practice to upload the requested file.</p><p><strong>${m.actor.role === "staff" ? "Ready for review" : "Verification Pending"}</strong> — a file was received and is waiting for review.</p><p><strong>Approved</strong> — the document was accepted. This does not mean the payer enrollment is approved or in network.</p>${m.actor.role === "staff" ? "" : `<p>These document statuses are stored in <code>public.documents.status</code>. “Pending approval” is not a separate stored status.</p>`}</details>`
        : ""
    }
    ${tabs(m, r)}
    <div class="internal-toolbar">
      <nav aria-label="Action Tracker segments">${segmentLinks}</nav>
      ${isDocumentsPage ? "" : `<nav aria-label="Work status">${statusLinks}</nav>`}
    </div>
    ${isDocumentsPage ? summaries : priorities}
    ${reviewTools(r, list, selectedStatus)}
    ${r.requirementId ? `<p>Showing one exact document context. ${link("Clear document filter", r, { requirementId: undefined })}</p>` : ""}
    ${isSupervisorActionTracker ? `<div class="internal-section-heading"><p role="status">${rows.length} matching records · ${esc(m.practice.name)}</p>${hasFilters ? clearFilters : ""}</div>` : ""}
    ${
      (isStaffActionTracker || isSupervisorActionTracker) && !rows.length
        ? hasFilters
          ? `<div class="internal-empty internal-action-empty"><p>No work matches your search and filters.</p>${isStaffActionTracker ? clearFilters : ""}</div>`
          : '<p class="internal-empty">No work is recorded for this practice.</p>'
        : table(m, visibleRows, pending) + reviewPagination(page, pageSize, rows.length)
    }`;
}
function dashboard(m, r, pending, list = {}) {
  const reviews = m.rows.filter((row) => row.segment === "document_approval");
  const groups = [
    ["Needs action", "needs_action"],
    ["Waiting records", "waiting"],
    ["Recorded reviews", "completed"],
  ];
  const summary = groups
    .map(([title, status]) => {
      const count = reviews.filter((row) => row.group === status).length;
      return summaryLink(
        title,
        count,
        r,
        { page: "documents", status, requirementId: undefined },
        "internal-summary-link internal-dashboard-card",
      );
    })
    .join("");
  const selectedStatus =
    m.actor.role === "staff" ? (r.status ?? "all") : (list.filter ?? "needs_action");
  const searchText = (list.search ?? "").trim().toLowerCase();
  const pageSize = list.pageSize === 10 ? 10 : 5;
  let rows =
    selectedStatus === "all"
      ? reviews
      : reviews.filter((row) => row.group === selectedStatus);
  if (searchText) {
    rows = rows.filter((row) =>
      [
        row.title,
        row.status,
        ...row.scope.flatMap((item) => [item.provider, item.payer, item.state]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(searchText),
    );
  }
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(list.page ?? 0, pageCount - 1);
  const visibleRows = rows.slice(page * pageSize, (page + 1) * pageSize);

  return `<div class="internal-heading"><div>
      <p class="internal-eyebrow">Practice work</p><h1>Dashboard</h1>
      <p class="internal-intro">${esc(m.practice.name)}</p>
    </div>${link(
      "Open Action Tracker",
      r,
      { page: "actions", segment: "overall", status: undefined },
      "internal-primary",
    )}</div>
    <div class="internal-summary internal-dashboard-summary">${summary}</div>
    ${m.actor.role === "staff" ? tabs(m, r) : ""}
    <div class="internal-section-heading"><h2>Document approval</h2>
      ${link("All review work", r, { page: "documents", status: undefined, requirementId: undefined })}
    </div>
    ${reviewTools(r, list, selectedStatus)}
    ${table(m, visibleRows, pending)}
    ${reviewPagination(page, pageSize, rows.length)}
    <section class="internal-note"><h2>Document review</h2>
      <p>Choose a review group above to see its records. Saved outcomes stay linked to the clinic, provider, payer, and document.</p>
    </section>`;
}
function directoryPage(m, r, list = {}, practiceDetails = null) {
  const isProviderView = r.view === "providers";
  if (r.view === "details") {
    const practice = practiceDetails?.practice;
    if (!practice || practice.id !== r.practiceId)
      return '<section class="internal-empty"><p>Loading practice details…</p></section>';
    const providers = Array.isArray(practiceDetails.providers)
      ? practiceDetails.providers
      : [];
    const providerCards = providers.length
      ? providers
          .map(
            (provider) => `<article class="internal-provider-detail-card">
          <div><h3>${esc(provider.full_name)}</h3><p>${esc(provider.specialty || "Specialty not listed")} · NPI ${esc(provider.npi || "Not listed")}</p><p>${esc(provider.email || "No email listed")}</p></div>
          <div class="internal-provider-detail-links">
            ${m.actor.role === "admin" ? `<button type="button" class="internal-button-small" aria-label="Edit ${esc(provider.full_name)}" data-action="edit-provider" data-id="${esc(provider.id)}" data-practice-id="${esc(practice.id)}">Edit</button><button type="button" class="internal-button-small is-danger" aria-label="Delete ${esc(provider.full_name)}" data-action="delete-provider" data-id="${esc(provider.id)}" data-practice-id="${esc(practice.id)}">Delete</button>` : ""}
          </div>
          <section><strong>State licenses</strong>${provider.licenses?.length ? `<ul>${provider.licenses.map((license) => `<li>${esc(license.license_name || license.license_type)} · ${esc(license.state_name || "State not listed")} · ${esc(license.license_number || "No number")}</li>`).join("")}</ul>` : "<p>None recorded</p>"}</section>
          <section><strong>Payer enrollments</strong>${provider.payers?.length ? `<ul>${provider.payers.map((payer) => `<li>${esc(payer.payer_name)} · ${esc(payer.plan_name)} · ${esc(payer.state_name || "State")} · ${esc(payer.status)}</li>`).join("")}</ul>` : "<p>None recorded</p>"}</section>
          <section><strong>Documents</strong>${provider.documents?.length ? `<ul>${provider.documents.map((document) => `<li>${esc(document.document_name)} · ${esc(document.status)}</li>`).join("")}</ul>` : "<p>None recorded</p>"}</section>
        </article>`,
          )
          .join("")
      : '<p class="internal-empty">No providers have been added to this practice.</p>';
    const practiceDocuments = Array.isArray(practiceDetails.documents)
      ? practiceDetails.documents
      : [];
    return `<section class="internal-practice-detail-page">
      ${link("← All practices", r, { view: undefined })}
      <div class="internal-heading"><h1>${esc(practice.companyName)}</h1></div>
      <p class="internal-intro">Practice profile and linked credentialing records.</p>
      <section class="internal-practice-detail-profile"><h2>Practice profile</h2><dl>
        <div><dt>Contact</dt><dd>${esc(practice.contactName || "Not listed")}</dd></div><div><dt>Admin email</dt><dd>${esc(practice.email || "Not listed")}</dd></div>
        <div><dt>Tax ID</dt><dd>${esc(practice.taxId || "Not listed")}</dd></div><div><dt>Practice NPI</dt><dd>${esc(practice.npiType2 || "Not listed")}</dd></div>
        <div><dt>Assigned employee</dt><dd>${esc(practiceDetails.staff?.find((person) => person.id === practice.assignedStaffId)?.name || "Unassigned")}</dd></div>
        <div><dt>Payer enrollments</dt><dd>${practiceDetails.payerEnrollments?.length ?? 0}</dd></div>
      </dl></section>
      <section class="internal-practice-provider-list"><div class="internal-section-heading"><h2>Providers</h2><span>${providers.length} total</span></div>${providerCards}</section>
      <section class="internal-practice-detail-profile"><h2>Practice documents</h2>${practiceDocuments.length ? `<ul>${practiceDocuments.map((document) => `<li>${esc(document.document_name)} · ${esc(document.status)}</li>`).join("")}</ul>` : "<p>None recorded</p>"}</section>
    </section>`;
  }
  const rawSearch = isProviderView ? list.providerSearch : list.practiceSearch;
  const searchText = (rawSearch ?? "").trim().toLowerCase();
  const page = isProviderView
    ? (list.providerPage ?? 0)
    : (list.practicePage ?? 0);
  const pageSize =
    (isProviderView && ["staff", "supervisor", "admin"].includes(m.actor.role)
      ? list.providerDirectoryPageSize
      : list.directoryPageSize) === 10 ? 10 : 5;

  if (isProviderView) {
    const providers = m.providers.filter((provider) =>
      [provider.full_name, provider.specialty, provider.email, provider.phone]
        .join(" ")
        .toLowerCase()
        .includes(searchText),
    );
    const pageCount = Math.max(1, Math.ceil(providers.length / pageSize));
    const currentPage = Math.min(page, pageCount - 1);
    const visible = providers.slice(
      currentPage * pageSize,
      (currentPage + 1) * pageSize,
    );
    return `${link(m.actor.role === "staff" ? "← My practices" : "← All practices", r, { view: undefined })}
      <h1>Providers · ${esc(m.practice.name)}</h1>
      ${
        m.providerDirectoryPartial
          ? '<p class="internal-intro">The full directory is unavailable. Showing providers from the enrollments you can access for this practice.</p><button type="button" class="internal-link" data-action="reload">Retry directory</button>'
          : '<p class="internal-intro">Providers linked to this practice.</p>'
      }
      <div class="internal-list-tools">
        <label>Search providers<input type="search" data-provider-search
          placeholder="${m.providerDirectoryPartial ? "Search by name" : "Name, specialty, or email"}" value="${esc(list.providerSearch ?? "")}"></label>
        <label>Per page<select data-directory-page-size="providers">
          <option value="5" ${pageSize === 5 ? "selected" : ""}>5 records</option>
          <option value="10" ${pageSize === 10 ? "selected" : ""}>10 records</option>
        </select></label>
      </div>
      <div class="internal-table-scroll"><table class="internal-table internal-directory-table">
        <caption class="sr-only">Providers in ${esc(m.practice.name)}</caption>
        <thead><tr><th>Provider</th><th>Specialty</th><th>Email</th><th>Phone</th></tr></thead>
        <tbody>${
          visible
            .map(
              (provider) => `<tr><th scope="row">${esc(provider.full_name)}</th>
          <td data-label="Specialty">${esc(provider.specialty || "Not specified")}</td>
          <td data-label="Email">${esc(provider.email || "Not listed")}</td><td data-label="Phone">${esc(provider.phone || "Not listed")}</td></tr>`,
            )
            .join("") ||
          `<tr><td colspan="4" class="internal-empty">${searchText ? "No providers match your search." : m.providerDirectoryPartial ? "No providers found in the available enrollments." : "No providers recorded for this practice."}</td></tr>`
        }</tbody>
      </table></div>${directoryPagination("internal-provider-page", currentPage, pageSize, providers.length)}`;
  }

  // Only assigned practices appear here; provider totals come from the database adapter.
  let practices = m.choices.filter((practice) =>
    practice.name.toLowerCase().includes(searchText),
  );
  const pageCount = Math.max(1, Math.ceil(practices.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = practices.slice(
    currentPage * pageSize,
    (currentPage + 1) * pageSize,
  );
  const summary = `<button type="button" class="internal-summary-link internal-directory-summary"
    data-action="scroll-to-section" data-id="practice-list">
    <span>Assigned practices</span><strong>${m.choices.length}</strong><small>Click to view the list</small>
  </button>`;
  const canManagePractices = m.actor.role === "admin";
  return `<div class="internal-heading">
      <h1>${m.actor.role === "staff" ? "My Practices" : "Practices"}</h1>
      ${
        m.actor.role === "admin"
          ? `<button type="button" class="internal-primary internal-add-practice" data-action="add-practice" aria-label="Add practice" title="Add a practice and assign an employee">
              <span aria-hidden="true">+</span> Add practice
            </button>`
          : ""
      }
    </div>
    <p class="internal-intro">Your assigned clinics and their linked providers.</p>
    <div class="internal-summary internal-practice-summary">${summary}</div>
    <section id="practice-list" class="internal-directory-list">
      <div class="internal-section-heading"><h2>Your practices</h2></div>
      <div class="internal-list-tools">
        <label>Search practices<input type="search" data-practice-search
          placeholder="Search by practice name" value="${esc(list.practiceSearch ?? "")}"></label>
        <label>Per page<select data-directory-page-size>
          <option value="5" ${pageSize === 5 ? "selected" : ""}>5 records</option>
          <option value="10" ${pageSize === 10 ? "selected" : ""}>10 records</option>
        </select></label>
      </div>
      <div class="internal-table-scroll"><table class="internal-table internal-directory-table">
        <caption class="sr-only">Assigned practices and provider totals</caption>
        <thead><tr><th>Practice</th><th>Current owner</th><th>Providers</th><th>Payers</th><th>Provider list</th>${canManagePractices ? "<th>Actions</th>" : ""}</tr></thead>
        <tbody>${
          visible
            .map(
              (practice) => `<tr><th scope="row">${esc(practice.name)}${["staff", "supervisor"].includes(m.actor.role) && practice.id === m.practice.id ? '<small class="staff-current-practice">Current clinic</small>' : ""}</th>
          <td data-label="Current owner">${esc(practice.ownerName || "Unassigned")}</td>
          <td data-label="Providers">${Number.isInteger(practice.providerCount) ? practice.providerCount : "—"}</td>
          <td data-label="Payers">${Number.isInteger(practice.payerCount) ? practice.payerCount : "—"}</td>
          <td data-label="Provider list">${link("View providers", r, { view: "providers", practiceId: practice.id })}</td>${
            canManagePractices
              ? `<td data-label="Actions"><div class="internal-practice-actions">
            <button type="button" class="internal-row-icon" data-action="view-practice" data-id="${esc(practice.id)}" aria-label="View ${esc(practice.name)} details" title="View practice and providers"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></svg><span class="internal-admin-action-label" aria-hidden="true">View</span></button>
            <button type="button" class="internal-row-icon" data-action="edit-practice" data-id="${esc(practice.id)}" aria-label="Edit ${esc(practice.name)}" title="Edit practice"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg><span class="internal-admin-action-label" aria-hidden="true">Edit</span></button>
            <button type="button" class="internal-row-icon internal-row-icon-danger" data-action="delete-practice" data-id="${esc(practice.id)}" aria-label="Delete ${esc(practice.name)}" title="Delete practice"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg><span class="internal-admin-action-label" aria-hidden="true">Delete</span></button>
          </div></td>`
              : ""
          }</tr>`,
            )
            .join("") ||
          `<tr><td colspan="${canManagePractices ? 6 : 5}" class="internal-empty">No practices match your search.</td></tr>`
        }</tbody>
      </table></div>${directoryPagination("practice-page", currentPage, pageSize, practices.length)}
    </section>`;
}
function supervisorDashboardWork(m, r, list, pending) {
  const closed = ["completed", "complete", "done", "closed", "approved", "rejected", "cancelled", "canceled", "resolved"];
  const open = m.workItems.filter((item) => item.status && !closed.includes(String(item.status).trim().toLowerCase()));
  const today = internalWorkDay(Date.now(), m.practice.timeZone);
  const groups = [
    ["pending", "Pending", open],
    ["due_today", "Due today", open.filter((item) => internalQueueTiming(item, today) === "due_today")],
    ["overdue", "Overdue", open.filter((item) => internalQueueTiming(item, today) === "overdue")],
  ];
  const [selected, title, items] = groups.find(([key]) => key === r.priority) ?? groups[0];
  const ids = new Set(items.map((item) => item.id));
  const rows = m.rows.filter((row) => ids.has(row.id));
  const pageSize = list.pageSize === 10 ? 10 : 5;
  const page = Math.min(list.page ?? 0, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  return `<section class="internal-supervisor-dashboard-work" aria-labelledby="supervisor-work-heading">
    <h2 id="supervisor-work-heading">Work for ${esc(m.practice.name)}</h2>
    <div class="internal-management-metrics" aria-label="Current clinic work filters">
      ${groups.map(([key, label, records]) => `<a class="internal-management-card" data-supervisor-work-filter href="${esc(href(r, { priority: key }))}"${key === selected ? ' aria-current="true"' : ""}><h3>${label}</h3><strong>${records.length}</strong></a>`).join("")}
    </div>
    <div class="internal-section-heading"><h3>${title} work</h3><span>${rows.length} matching records</span></div>
    ${rows.length ? table(m, rows.slice(page * pageSize, (page + 1) * pageSize), pending) + (rows.length > pageSize ? reviewPagination(page, pageSize, rows.length) : "") : '<p class="internal-empty">No matching work for this clinic.</p>'}
  </section>`;
}
function managementDashboard(m, r, pending, list) {
  const isAdmin = m.actor.role === "admin";
  const values = m.management?.summary ?? {},
    workload = m.management?.workload ?? [];
  const n = (key) => Number(values[key]) || 0,
    total = (key) =>
      workload.reduce((sum, staff) => sum + (Number(staff[key]) || 0), 0);
  const cards = [
    [isAdmin ? "Pending work" : "Pending", n("pending"), isAdmin ? "All open work, including items due today or overdue" : "Across the practices in your management scope"],
    ["Due today", n("due_today"), "Open items with a hard due date today"],
    [
      isAdmin ? "Submitted enrollments" : "Submitted",
      n("submitted"),
      "Payer enrollments with a recorded submission",
    ],
    ["Overdue", n("overdue"), "Open items past their hard due date"],
  ];
  const metricCards = cards
    .map(
      ([title, count, help]) => `
        <article class="internal-management-card">
          <h2>${title}</h2>
          <strong>${count}</strong>
          <p>${help}</p>
        </article>`,
    )
    .join("");
  const staffRows =
    workload
      .map(
        (staff) => `
          <tr>
            <th scope="row">${esc(staff.name)}</th>
            <td data-label="Clients">${Number(staff.clients) || 0}</td>
            <td data-label="Due today">${Number(staff.due_today) || 0}</td>
            <td data-label="Done">${Number(staff.done) || 0}</td>
            <td data-label="Remaining">${Number(staff.remaining) || 0}</td>
            <td data-label="Overdue">${Number(staff.overdue) || 0}</td>
            <td data-label="Capacity">Not inferred</td>
            <td data-label="Flags">${Number(staff.overdue) > 0 ? '<span class="internal-management-flag">Overdue work</span>' : "No overdue work"}</td>
          </tr>`,
      )
      .join("") ||
    '<tr><td colspan="8" class="internal-empty">No staff assignments are recorded.</td></tr>';

  return `
    <div class="internal-heading">
      <div>
        <p class="internal-eyebrow">Management operations</p>
        <h1>Dashboard</h1>
        <p class="internal-intro">${isAdmin ? `Totals across all ${m.choices.length} clinics in your Admin workspace.` : `Live operational counts across ${m.choices.length} practices.`}</p>
      </div>
    </div>
    ${m.actor.role === "supervisor" ? supervisorDashboardWork(m, r, list, pending) : ""}
    ${m.actor.role === "supervisor" ? "<h2>Across managed clinics</h2>" : ""}
    <section class="internal-management-metrics" aria-label="Management operations summary">
      ${metricCards}
    </section>
    <div class="internal-management-columns">
      <section class="internal-management-panel">
        <h2>Staff workload</h2>
        <dl class="internal-management-facts">
          <div><dt>Staff with assigned practices</dt><dd>${workload.length}</dd></div>
          <div><dt>Open assigned work</dt><dd>${total("remaining")}</dd></div>
          <div><dt>Completed work</dt><dd>${total("done")}</dd></div>
        </dl>
        <p>Completion counts show recorded work. They are not workload utilization or staff capacity.</p>
      </section>
      <section class="internal-management-panel">
        <h2>Credentialing / Support</h2>
        <dl class="internal-management-facts">
          <div><dt>Approved documents</dt><dd>${n("documents_approved")}</dd></div>
          <div><dt>Payers waiting</dt><dd>${n("payer_waiting")}</dd></div>
          <div><dt>Panels closed</dt><dd>${n("panels_closed")}</dd></div>
          <div><dt>Support needs response</dt><dd>${n("support_needs_response")}</dd></div>
        </dl>
      </section>
    </div>
    <section class="internal-management-panel internal-supervisor-workload">
      <h2>${isAdmin ? "Staff workload by assignee" : "Supervisor workload"}</h2>
      <p>Current ownership determines access; recorded work retains the actual actor.</p>
      <div class="internal-table-scroll">
        <table class="internal-table${isAdmin || m.actor.role === "supervisor" ? " internal-directory-table" : ""}">
          <caption class="sr-only">Staff workload across managed practices</caption>
          <thead>
            <tr>
              <th>Staff</th><th>Clients</th><th>Due today</th><th>Done</th>
              <th>Remaining</th><th>Overdue</th><th>Capacity</th><th>Flags</th>
            </tr>
          </thead>
          <tbody>${staffRows}</tbody>
        </table>
      </div>
      <p class="internal-muted">Work and due dates are counted from assigned records; schedule-based capacity is not configured here.</p>
    </section>
    <section class="internal-note">
      <h2>Recorded work → refreshed queue → reporting</h2>
      <p>Actions, source records, actual actor and dates stay linked. An approval does not imply payer network participation; that is shown only when the enrollment record says so.</p>
    </section>`;
}
function directoryPagination(action, page, pageSize, total) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return `<nav class="internal-pagination" aria-label="Directory pages">
    <button type="button" data-action="${action}" data-id="previous" ${page === 0 ? "disabled" : ""}>Previous</button>
    <span>Showing ${total ? page * pageSize + 1 : 0}–${Math.min((page + 1) * pageSize, total)} of ${total}</span>
    <button type="button" data-action="${action}" data-id="next" ${page >= pageCount - 1 ? "disabled" : ""}>Next</button>
  </nav>`;
}
function reporting(m, list = {}) {
  if (!m.databaseRecords) {
    return `<h1>Reporting</h1>
      <p class="internal-intro">Recorded work attributed to the actual actor and occurrence time.</p>
      <div class="internal-summary">
        <div><dt>Reviews recorded</dt><dd>${m.credits.review}</dd></div>
        <div><dt>Actual submissions</dt><dd>${m.credits.submission}</dd></div>
        <div><dt>Completed follow-ups</dt><dd>${m.credits.followup}</dd></div>
      </div>
      <div class="internal-table-scroll"><table class="internal-table">
        <caption class="sr-only">Earned activity ledger</caption>
        <thead><tr><th>Recorded action</th><th>Actual actor</th><th>Occurred / recorded</th><th>Evidence reference</th></tr></thead>
        <tbody>${
          [...m.ledger]
            .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
            .map(
              (event) =>
                `<tr><th scope="row">${esc(event.summary)}<small>${esc(event.kind)}</small></th>
          <td>${esc(event.actorId === m.actor.id ? m.actor.name : event.actorId)}</td>
          <td>${esc(date(event.occurredAt))}<small>Recorded ${esc(date(event.recordedAt))}<br>Shift day ${esc(event.staffCreditDay)}</small></td>
          <td>${esc(event.reference ?? event.versionId ?? "No separate reference recorded")}</td></tr>`,
            )
            .join("") ||
          '<tr><td colspan="4" class="internal-empty">No earned action recorded yet.</td></tr>'
        }</tbody>
      </table></div>`;
  }

  const isStaff = m.actor.role === "staff";
  const isSupervisor = m.actor.role === "supervisor";
  const showRecordDate = isStaff || isSupervisor;
  // Keep work status rows distinct from recorded activity events.
  const rows = [
    ...m.workItems.map((item) => ({
      id: item.id,
      kind: "work",
      type: item.taskType || "Work item",
      summary:
        item.documentName ||
        item.generatedReason ||
        item.taskType ||
        "Practice work",
      status: item.status,
      at: item.completedAt || item.updatedAt,
      dateLabel: item.completedAt ? "Completed" : "Updated",
      provider: item.providerName,
      payer: item.payerName,
      staff: item.assignedStaffName,
    })),
    ...m.ledger.map((event) => ({
      id: event.id,
      kind: "activity",
      type: event.type || "Activity",
      summary: event.summary,
      status: "Recorded",
      at: event.occurredAt,
      dateLabel: "Occurred",
      provider: event.provider,
      payer: event.payer,
      staff: event.actorName,
    })),
  ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  const filter = list.reportingFilter ?? "all";
  const query = (list.reportingSearch ?? "").trim().toLowerCase();
  const recordType = (row) =>
    showRecordDate
      ? row.type.replace(/[._-]+/g, " ").replace(/^[a-z]/, (letter) => letter.toUpperCase())
      : row.type;
  let visibleRows = rows.filter((row) => {
    if (filter === "work") return row.kind === "work";
    if (filter === "activity") return row.kind === "activity";
    if (filter === "completed")
      return (
        row.kind === "work" && String(row.status).toLowerCase() === "completed"
      );
    return true;
  });
  if (query)
    visibleRows = visibleRows.filter((row) =>
      [row.type, recordType(row), row.summary, row.status, row.provider, row.payer, isSupervisor ? row.staff : ""]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  const pageSize = list.reportingPageSize === 10 ? 10 : 5;
  const pageCount = Math.max(1, Math.ceil(visibleRows.length / pageSize));
  const page = Math.min(list.reportingPage ?? 0, pageCount - 1);
  const pageRows = visibleRows.slice(page * pageSize, (page + 1) * pageSize);
  const summaryButton = (title, count, key) => `<button type="button"
    class="internal-summary-link internal-dashboard-card ${filter === key ? "selected" : ""}"
    data-action="reporting-filter" data-id="${key}" aria-pressed="${filter === key}">
    <span>${title}</span><strong>${count}</strong><small>Show matching records</small>
  </button>`;

  return `<h1>${isStaff ? "My Reporting" : "Reporting"}</h1>
    <p class="internal-intro">Practice work and recorded activity. Each row shows what kind of record it is.</p>
    <div class="internal-summary internal-dashboard-summary">
      ${summaryButton("Work items", m.workItems.length, "work")}
      ${summaryButton("Completed", m.workItems.filter((item) => String(item.status).toLowerCase() === "completed").length, "completed")}
      ${summaryButton("Activity events", m.ledger.length, "activity")}
    </div>
    <section id="reporting-records" class="internal-directory-list">
      <div class="internal-section-heading"><h2>${showRecordDate ? `Records for ${esc(m.practice.name)}` : "Practice records"}</h2>${isSupervisor ? `<span role="status">${visibleRows.length} matching records</span>` : ""}</div>
      <div class="internal-list-tools">
        <label>Search records<input type="search" data-reporting-search
          placeholder="${isSupervisor ? "Search staff, action, provider, or payer" : "Search type, details, provider, or payer"}" value="${esc(list.reportingSearch ?? "")}"></label>
        <label>Record type<select data-reporting-filter>
          <option value="all" ${filter === "all" ? "selected" : ""}>All records</option>
          <option value="work" ${filter === "work" ? "selected" : ""}>Work items</option>
          <option value="completed" ${filter === "completed" ? "selected" : ""}>Completed work</option>
          <option value="activity" ${filter === "activity" ? "selected" : ""}>Activity events</option>
        </select></label>
        ${isSupervisor && (query || filter !== "all") ? '<button type="button" class="internal-action" data-action="clear-supervisor-reporting-filters">Clear filters</button>' : ""}
        <label>Per page<select data-reporting-page-size>
          <option value="5" ${pageSize === 5 ? "selected" : ""}>5 records</option>
          <option value="10" ${pageSize === 10 ? "selected" : ""}>10 records</option>
        </select></label>
      </div>
      <div class="internal-table-scroll"><table class="internal-table internal-reporting-table">
        <caption class="sr-only">Clinic work items and recorded activity</caption>
        <thead><tr><th>Record</th><th>Type</th><th>Status</th>${isSupervisor ? "<th>Staff</th>" : ""}<th>Provider / payer</th><th>${showRecordDate ? "Date" : "Updated"}</th></tr></thead>
        <tbody>${
          pageRows
            .map(
              (
                row,
              ) => `<tr><th scope="row" data-label="Record">${esc(row.summary)}</th>
          <td data-label="Type">${esc(recordType(row))}<small>${row.kind === "work" ? "Work item" : "Activity event"}</small></td>
          <td data-label="Status">${isSupervisor ? `<span class="internal-state" data-state="${row.kind === "activity" || String(row.status).toLowerCase() === "completed" ? "completed" : "waiting"}">${esc(row.status || "Not recorded")}</span>` : esc(row.status || "Not recorded")}</td>
          ${isSupervisor ? `<td data-label="Staff">${esc(row.staff || "Not recorded")}<small>${row.kind === "work" ? "Assigned to" : "Recorded by"}</small></td>` : ""}
          <td data-label="Provider / payer">${esc([row.provider, row.payer].filter(Boolean).join(" · ") || "Practice-wide")}</td>
          <td data-label="${showRecordDate ? "Date" : "Updated"}">${row.at ? `<time datetime="${esc(row.at)}">${esc(date(row.at))}</time>` : "Not recorded"}${showRecordDate && row.at ? `<small>${row.dateLabel}</small>` : ""}</td></tr>`,
            )
            .join("") ||
          `<tr><td colspan="${isSupervisor ? 6 : 5}" class="internal-empty">No records match your search and filter.</td></tr>`
        }</tbody>
      </table></div>
      <nav class="internal-pagination" aria-label="Reporting pages">
        <button type="button" data-action="reporting-page" data-id="previous" ${page === 0 ? "disabled" : ""}>Previous</button>
        <span>Showing ${visibleRows.length ? page * pageSize + 1 : 0}–${Math.min((page + 1) * pageSize, visibleRows.length)} of ${visibleRows.length}</span>
        <button type="button" data-action="reporting-page" data-id="next" ${page >= pageCount - 1 ? "disabled" : ""}>Next</button>
      </nav>
    </section>`;
}
function support(m, r, pending) {
  if (!r.id) {
    const create = m.actions
      .filter((action) => action.kind === "support.open")
      .map((action) => act(action, !!pending))
      .join("");
    const threads = m.threads
      .map((thread) => {
        const latest = thread.messages.at(-1);
        return `<li data-support-status="${esc(thread.status)}"><a class="internal-support-item" href="${esc(href(r, { id: thread.id }))}">
          <span><strong>${esc(thread.subject)}</strong>${latest?.at ? `<time datetime="${esc(latest.at)}">${esc(date(latest.at))}</time>` : ""}</span>
          <small>${esc(thread.status)}</small>
        </a></li>`;
      })
      .join("");
    const filters = ["staff", "supervisor"].includes(m.actor.role) && threads
      ? `<div class="internal-list-tools">
          <label>Search by subject<input type="search" data-staff-support-search aria-controls="staff-support-inbox"></label>
          <label>Status<select data-staff-support-status aria-controls="staff-support-inbox"><option value="">All statuses</option>${[...new Set(m.threads.map((thread) => thread.status))].sort().map((status) => `<option value="${esc(status)}">${esc(status)}</option>`).join("")}</select></label>
        </div>`
      : "";
    return `<h1>Support</h1><p class="internal-intro">${esc(m.practice.name)} conversations</p>${create}${filters}${
      threads
        ? `<ul class="internal-support-inbox" id="staff-support-inbox">${threads}</ul>${filters ? '<p class="internal-empty" data-staff-support-empty role="status" hidden>No conversations match your search and status.</p>' : ""}`
        : '<p class="internal-empty">No conversations in this practice.</p>'
    }`;
  }

  const back = link("← All support conversations", r, { id: undefined });
  const thread = m.threads.find((item) => item.id === r.id);
  if (!thread)
    return `${back}<h1>Conversation unavailable</h1><p>This conversation is not available in the selected practice.</p>`;

  const messages = thread.messages
    .map(
      (
        message,
      ) => `<li class="internal-chat-message ${message.actorName === m.actor.name ? "from-staff" : "from-clinic"}">
        <div class="internal-chat-meta"><strong>${esc(message.actorName)}</strong><time datetime="${esc(message.at)}">${esc(date(message.at))}</time></div>
        <p>${esc(message.text)}</p>
      </li>`,
    )
    .join("");
  const actions = m.actions
    .filter((action) => action.threadId === thread.id)
    .map((action) => act(action, !!pending))
    .join(" ");
  const replyStatus = ["closed", "resolved"].includes(
    String(thread.status).toLowerCase(),
  )
    ? "This conversation is closed."
    : "Replies are unavailable for your account in this conversation.";
  return `${back}<h1>${esc(thread.subject)}</h1><p class="internal-intro">${esc(m.practice.name)} · ${esc(thread.status)}</p>
    <article class="internal-thread-list internal-thread">
      ${messages ? `<ol class="internal-chat-messages internal-support-messages" aria-label="Messages">${messages}</ol>` : '<p class="internal-muted">No messages yet.</p>'}
      ${
        thread.canReply
          ? `<form class="internal-reply-form" id="staff-support-reply" data-ticket-id="${esc(thread.id)}">
        <label for="staff-support-message">Reply to this conversation</label>
        <textarea id="staff-support-message" name="message" maxlength="2000" rows="3" required placeholder="Write a reply…"></textarea>
        <div><button class="internal-primary" type="submit">Send reply</button></div>
        <p class="internal-reply-error" role="alert"></p>
      </form>`
          : `<p class="internal-thread-closed">${esc(replyStatus)}</p>`
      }
      ${actions}
    </article>`;
}
function application(m, r, pending) {
  const a = m.applications.find((a) => a.id === r.id);
  if (!a)
    return "<h1>Application unavailable</h1><p>This context is unavailable to the current account.</p>";
  return `${link("← Submissions", r, { page: "submissions", id: undefined })}<h1>${esc(a.provider)} · ${esc(a.payer)}</h1><p>${esc(a.state)} · ${esc(a.status)}</p><p>${a.paused ? "Future work is paused for this application." : a.readiness.ready ? "Current prerequisites are reviewed." : esc(a.readiness.blockers.join(" · "))}</p>${m.actions
    .filter((x) => x.applicationId === a.id)
    .map((x) => act(x, !!pending))
    .join(" ")}<h2>Related document work</h2>${m.requirements
    .filter((x) => x.applicationIds.includes(a.id))
    .map((x) =>
      link(x.title, r, {
        page: "documents",
        id: undefined,
        requirementId: x.id,
      }),
    )
    .join(" · ")}`;
}
function pendingPanel(m, r, pending, recoveryHTML) {
  if (!pending) return "";
  if (pending.practiceId === m.practice.id) return recoveryHTML;
  const p = m.choices.find((x) => x.id === pending.practiceId);
  return `<section class="integration-recovery" role="status"><strong>An earlier save still needs confirmation</strong><p>Its original actor, practice and operation key are retained.</p><button type="button" class="internal-link" data-action="recover">Check saved action</button>${p ? link("Return to " + p.name + " for any authorized retry", r, { page: "actions", practiceId: p.id, segment: undefined, status: undefined, requirementId: undefined }) : "<p>The original practice is no longer in the available scope. Current permission checks still apply.</p>"}</section>`;
}

function internalNavigation(m, r) {
  const hasDirectLink = m.navigation.some((item) => item.page === r.page);
  // Navigation comes from the role-aware model; hiding a link never grants access.
  return m.navigation
    .map((item) => {
      const selected =
        item.page === r.page ||
        (!hasDirectLink &&
          item.page === "actions" &&
          ["documents", "submissions", "followups", "application"].includes(
            r.page,
          ));

      return link(
        item.label,
        r,
        {
          page: item.page,
          id: undefined,
          segment: undefined,
          status: undefined,
          priority: undefined,
          requirementId: undefined,
          view: undefined,
        },
        selected ? "selected" : "",
      );
    })
    .join("");
}

function internalSidebar(m, r) {
  return `
    <aside class="internal-sidebar">
      <a class="internal-brand" href="${esc(href(r, { page: "dashboard", view: undefined }))}">
        PHORZEN
        <small>Operations workspace</small>
      </a>
      <nav aria-label="Internal workspace navigation">
        ${internalNavigation(m, r)}
      </nav>
      <div class="internal-sidebar-bottom">
        <strong>${esc(m.actor.name)}</strong>
        <small>${esc(m.actor.role)}</small>
        <button class="internal-signout" type="button" data-action="signout">Sign out</button>
      </div>
    </aside>`;
}

function internalPracticeContext(m, r) {
  const adminTracker = m.actor.role === "admin" && r.page === "actions";
  const showCurrentClinic = ["staff", "supervisor"].includes(m.actor.role);
  const clinicLabel = adminTracker ? "Action Tracker clinic" : showCurrentClinic ? "Current clinic" : "Clinic context";
  const picker = m.choices.length < 2
    ? adminTracker || showCurrentClinic
      ? `<p class="staff-practice-context">${clinicLabel} <strong>${esc(m.practice.name)}</strong></p>`
      : ""
    : `
    <label class="internal-practice-switch">
      <span>${clinicLabel}</span>
      <select data-practice-context aria-label="Choose clinic">
        ${m.choices
          .map(
            (practice) =>
              `<option value="${esc(practice.id)}" ${practice.id === m.practice.id ? "selected" : ""}>${esc(practice.name)}</option>`,
          )
          .join("")}
      </select>
    </label>`;
  return adminTracker
    ? `<section class="internal-admin-action-scope" aria-label="Action Tracker clinic scope">${picker}
      <p>${m.databaseRecords ? "Requests from this list go to the selected clinic." : "This tracker uses sample clinics. Sample requests appear only in the sample client workspace."} ${link("View all clinics in this workspace", { page: "practices", practiceId: r.practiceId })}</p>
    </section>`
    : picker;
}
function isAggregateManagementDashboard(m, r) {
  return (
    m.management &&
    ["admin", "supervisor"].includes(m.actor.role) &&
    r.page === "dashboard"
  );
}

function internalTopbar(m, r) {
  const context = isAggregateManagementDashboard(m, r)
    ? "All practices"
    : `${esc(m.practice.name)} · ${esc(m.practice.timeZone)}`;
  return `
    <header class="internal-topbar">
      <span>Operations workspace</span>
      <span>${context}</span>
    </header>`;
}

function internalFooter(role) {
  const scopeNote =
    role === "staff"
      ? "Whole-practice ownership and exact temporary-task coverage apply."
      : "Management scope remains server-authorized.";

  return `
    <footer class="internal-footer">
      ${scopeNote}
    </footer>`;
}

export function renderInternalWorkspace({
  workspace,
  route: r,
  pending,
  error = "",
  recoveryHTML = "",
  local = true,
  list = {},
  practiceDetails = null,
}) {
  const m = internalModel(workspace);
  r = { ...r, practiceId: m.practice.id };
  let content;
  if (r.page === "dashboard")
    content =
      m.management && ["supervisor", "admin"].includes(m.actor.role)
        ? managementDashboard(m, r, pending, list)
        : dashboard(m, r, pending, list);
  else if (
    ["actions", "documents", "submissions", "followups"].includes(r.page)
  )
    content = queue(m, r, pending, list);
  else if (r.page === "practices")
    content = directoryPage(m, r, list, practiceDetails);
  else if (r.page === "reporting") content = reporting(m, list);
  else if (r.page === "support") content = support(m, r, pending);
  else if (
    r.page === "configuration" &&
    m.navigation.some((item) => item.page === "configuration")
  ) {
    const owner =
      m.choices.find((p) => p.id === m.practice.id)?.ownerName || "Unassigned";
    const isAdmin = m.actor.role === "admin";
    content = `
      <div class="internal-heading">
        <div>
          <p class="internal-eyebrow">Practice ownership</p>
          <h1>${isAdmin ? "Staff & practice allocation" : "Practice responsibility"}</h1>
        </div>
      </div>
      <section class="internal-management-panel">
        <h2>${esc(m.practice.name)}</h2>
        <p>Current owner: <strong>${esc(owner)}</strong></p>
        ${isAdmin ? '<p data-admin-reassignment-result role="status" hidden></p>' : ""}
        <p>Transfer unfinished whole-practice responsibility. Completed history and recorded actor credit remain unchanged.</p>
        <button class="internal-primary" type="button" data-action="reassign" ${pending ? "disabled" : ""}>
          ${isAdmin ? "Assign responsible staff" : "Reassign the whole practice"}
        </button>
      </section>`;
  } else if (
    [
      "performance",
      "lead-queue",
      "insurance-taxonomy",
      "two-factor",
      "staff-management",
      "task-controls",
      "reminders-audit",
      "settings",
    ].includes(r.page) &&
    ["admin", "supervisor"].includes(m.actor.role)
  )
    content = managementPage(m, r);
  else if (r.page === "application") content = application(m, r, pending);
  else content = "<h1>Workspace unavailable</h1>";
  return `
    <div class="internal-shell">
      ${internalSidebar(m, r)}
      <div class="internal-main">
        ${internalTopbar(m, r)}
        <main id="main" tabindex="-1">
          ${error ? `<p class="integration-error" role="alert">${esc(error)}</p>` : ""}
          ${pendingPanel(m, r, pending, recoveryHTML)}
          ${isAggregateManagementDashboard(m, r) && m.actor.role !== "supervisor" ? "" : internalPracticeContext(m, r)}
          ${content}
          ${internalFooter(m.actor.role)}
        </main>
      </div>
    </div>`;
}
export function staffDocumentReviewContext(row, reviewId, practiceName) {
  return `<section class="internal-review-context" data-work-id="${esc(row.id)}" data-review-id="${esc(reviewId)}">
    <h3>${esc(row.title)}</h3>
    <dl class="staff-review-details">
      <div><dt>Clinic</dt><dd>${esc(practiceName)}</dd></div>
      <div><dt>Provider</dt><dd>${esc(row.scope.map((entry) => entry.provider).join(", ") || "Practice-wide")}</dd></div>
      <div><dt>Review status</dt><dd><span class="internal-state" data-state="${esc(row.group)}">${esc(staffDocumentStatus(row))}</span></dd></div>
    </dl>
    <button type="button" class="internal-link" data-action="staff-document-preview" data-id="${esc(row.documentId)}" aria-controls="staff-review-file">View uploaded file</button>
    <pre id="staff-review-file" class="internal-file-preview" data-staff-document-preview hidden></pre>
    <p class="internal-consequence">Approval marks this document as Approved in the client portal. Payer enrollment has its own review.</p>
    <p class="integration-error" data-staff-review-error role="alert" hidden></p>
    <button type="button" class="internal-primary" data-action="confirm-document-approval" data-id="${esc(row.documentId)}">Approve document</button>
  </section>`;
}

export function internalReviewContext(action, w) {
  if (
    !["document.approve", "document.return"].includes(action?.kind) ||
    w?.data?.actor?.role === "client"
  )
    return "";
  const r = w.data.requirements.find((r) => r.id === action.requirementId),
    v = r?.versions.find((v) => v.id === action.targetId);
  if (!r || !v) return "";
  const scope = w.data.applications
    .filter((a) => r.applicationIds.includes(a.id))
    .map((a) => `${a.provider} / ${a.payer} / ${a.state}`)
    .join(" · ");
  const consequence =
    action.kind === "document.return"
      ? "The decision and earned review are recorded once; an updated-document request is derived for this requirement."
      : r.purpose === "written-proof"
        ? "This approves the document version only. Exact outcome/effective-scope matching remains required."
        : r.purpose === "supplement"
          ? "This approves the version and derives the scoped response task when applicable. It does not contact the payer."
          : "The review task closes; affected readiness, audit/history, client-safe updates and earned reporting derive from the same save.";
  return `<section class="internal-review-context" data-review-version="${esc(v.id)}"><p class="internal-eyebrow">Exact document review</p><h3>${esc(r.title)} · version ${v.number}</h3><p>${esc(v.fileName)}</p><p>${esc(scope || "Practice requirement")}</p><p>Received ${esc(date(v.receivedAt))} · ${esc(v.source === "email" ? "Received externally and added by the team" : "Portal upload")}</p><p>Uploader ${esc(v.uploaderId)} · on behalf of ${esc(v.onBehalfOfId)}</p><button type="button" class="internal-link" data-action="review-preview" data-id="${esc(v.id)}">View the saved version here</button><pre class="internal-file-preview" data-review-preview hidden></pre><p class="internal-consequence">${esc(consequence)}</p></section>`;
}
export function internalUnavailable(session, message, recoveryHTML = "") {
  return `<main id="main" class="internal-unavailable" tabindex="-1"><h1>Workspace unavailable</h1><p role="alert">${esc(message)}</p>${recoveryHTML}<p>Current authorization is still required for every practice and action.</p><a href="#/internal/dashboard">Open my available workspace</a><button type="button" data-action="signout">Sign out</button><small>${esc(session.actor.name)} · ${esc(session.actor.role)}</small></main>`;
}

export const internalReceiptRecovery = (pending) =>
  pending
    ? '<section class="integration-recovery" role="status"><strong>Saved-action confirmation is pending</strong><p>The original operation is retained. A receipt check does not reopen practice access.</p><button type="button" class="internal-link" data-action="recover">Check saved action</button></section>'
    : "";
