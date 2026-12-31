import { escapeHtml as esc } from "./portal-model.mjs";

const n = (value) => Number(value) || 0;
const when = (value) => {
  if (!value) return "Not recorded";
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Karachi",
    }).format(new Date(value));
  } catch {
    return "Date unavailable";
  }
};
const value = (row, key) => {
  const item = row?.[key];
  if (Array.isArray(item))
    return item.length ? item.join(", ") : "None assigned";
  if (
    item instanceof Date ||
    key.endsWith("_at") ||
    key === "scheduled_for" ||
    key === "expires_at"
  )
    return when(item);
  if (item === true) return "Yes";
  if (item === false) return "No";
  return item === null || item === undefined || item === ""
    ? "Not recorded"
    : String(item);
};
const readableLabel = (row, key) =>
  esc(value(row, key).replace(/[._-]+/g, " ").replace(/^[a-z]/, (letter) => letter.toUpperCase()));
const readableTime = (row, key) => {
  const timestamp = row[key];
  const text = esc(when(timestamp));
  return timestamp && Number.isFinite(Date.parse(timestamp))
    ? `<time datetime="${esc(new Date(timestamp).toISOString())}">${text}</time>`
    : text;
};
function managementTable(
  compact,
  title,
  rows,
  columns,
  empty = "No records are available for this section yet.",
  staffFilter = false,
) {
  const controls = staffFilter && rows.length ? `<div class="internal-list-tools">
    <label>Search staff<input type="search" data-supervisor-staff-search placeholder="Staff name"></label>
    ${columns.some(([key]) => key === "overdue") ? '<label>Sort staff<select data-supervisor-staff-sort><option value="name">Name A–Z</option><option value="overdue">Most overdue first</option></select></label>' : ""}
  </div>` : "";
  return `<section class="internal-management-panel"${controls ? " data-supervisor-staff-table" : ""}><h2>${esc(title)}</h2>${controls}<div class="internal-table-scroll"><table class="internal-table${compact ? " internal-directory-table" : ""}"><caption class="sr-only">${esc(title)}</caption><thead><tr>${columns.map(([, label]) => `<th scope="col">${esc(label)}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((row) => `<tr${controls ? ` data-staff-name="${esc(row.name)}" data-overdue="${row.overdue == null ? -1 : n(row.overdue)}"` : ""}>${columns.map(([key, label, format], index) => `<${index === 0 ? 'th scope="row"' : "td"} data-label="${esc(label)}">${format ? format(row, key) : esc(value(row, key))}</${index === 0 ? "th" : "td"}>`).join("")}</tr>`).join("") : `<tr><td class="internal-empty" colspan="${columns.length}">${esc(empty)}</td></tr>`}</tbody></table></div>${controls ? '<p class="internal-empty" data-supervisor-staff-empty role="status" hidden>No staff match your search.</p>' : ""}</section>`;
}
function cards(items) {
  return `<section class="internal-management-metrics" aria-label="Database summary">${items.map(([title, count, help]) => `<article class="internal-management-card"><h2>${esc(title)}</h2><strong>${esc(String(count))}</strong><p>${esc(help)}</p></article>`).join("")}</section>`;
}
function shell(title, description, body, note = "This section is read-only.") {
  return `<p class="internal-eyebrow">Management workspace</p><h1>${esc(title)}</h1><p class="internal-intro">${esc(description)}</p>${body}<p class="internal-muted">${esc(note)}</p>`;
}

export function managementPage(model, route) {
  const supervisor = model.actor.role === "supervisor";
  const compact = supervisor || model.actor.role === "admin";
  const labelFormat = supervisor ? readableLabel : undefined;
  const dateFormat = supervisor ? readableTime : undefined;
  const table = managementTable.bind(null, compact);
  const workload = model.management?.workload ?? [];
  const sections = model.management?.sections ?? {};
  switch (route.page) {
    case "performance": {
      const staff = sections.performance ?? [];
      return shell(
        "Performance",
        "Workload and daily targets joined by staff member and task type.",
        `${cards([
          [
            "Assigned staff",
            workload.length,
            "Staff with at least one assigned practice",
          ],
          [
            "Open work",
            workload.reduce((sum, row) => sum + n(row.remaining), 0),
            "Current unfinished assigned work",
          ],
          [
            "Completed work",
            workload.reduce((sum, row) => sum + n(row.done), 0),
            "Recorded completion count",
          ],
          [
            "Configured targets",
            staff.length,
            "Staff and task capacity rows in the database",
          ],
        ])}${supervisor ? table("Staff workload", workload, [
          ["name", "Staff"],
          ["remaining", "Open work"],
          ["overdue", "Overdue"],
          ["done", "Completed work"],
        ], "No staff have assigned work in this scope.", true) : ""}${table(
          "Daily work targets",
          staff,
          [
            ["name", "Staff"],
            ["task_type", "Task type"],
            ["min_daily", supervisor ? "Daily minimum" : "Minimum / day"],
            ["target_daily", supervisor ? "Daily target" : "Target / day"],
            ["max_daily", supervisor ? "Daily maximum" : "Maximum / day"],
            ["open_today", supervisor ? "Opened today, still open" : "Open today"],
            ["done_today", "Completed today"],
          ],
          "No capacity settings are configured yet. Counts are not used to invent capacity.",
          supervisor,
        )}`,
        "Open and completed counts do not imply schedule utilization. Only saved capacity settings are shown as targets.",
      );
    }
    case "lead-queue": {
      const rows = sections.leads ?? [];
      return shell(
        "Lead Queue",
        "Leads assigned to staff.",
        `${cards([
          ["Leads", rows.length, "Assigned lead records returned"],
          [
            "New",
            rows.filter((row) => String(row.status).toLowerCase() === "new")
              .length,
            "Status from the lead record",
          ],
          [
            "Converted",
            rows.filter((row) => row.converted_at).length,
            "Leads with a conversion timestamp",
          ],
        ])}${table("Assigned leads", rows, [
          ["lead_name", "Lead"],
          ["company_name", "Practice"],
          ["governing_state", "State"],
          ["assigned_staff", "Assigned staff"],
          ["status", "Status"],
          ["created_at", "Created"],
        ])}`,
        "Sensitive tax IDs, license numbers, contact details and raw imported data are not displayed.",
      );
    }
    case "insurance-taxonomy": {
      const catalog = sections.catalog ?? {};
      return shell(
        "Insurances / Taxonomy",
        "Payer, plan, state, specialty and license relationships from the local reference tables.",
        `${cards([
          ["Payers", (catalog.payers ?? []).length, "insurance_payers"],
          [
            "Plans",
            (catalog.plans ?? []).length,
            "insurance_plans joined to payer and state",
          ],
          ["States", (catalog.states ?? []).length, "states"],
          [
            "Specialty / license links",
            (catalog.mappings ?? []).filter((row) => row.license !== "Unmapped")
              .length,
            "specialty_license_mappings",
          ],
        ])}${table("Payers", catalog.payers ?? [], [
          ["official_name", "Payer"],
          ["type", "Type"],
          ["plan_count", "Plans"],
          ["enrollment_count", "Linked enrollments"],
        ])}${table("Plans and state availability", catalog.plans ?? [], [
          ["name", "Plan"],
          ["payer", "Payer"],
          ["state_name", "State"],
          ["state_abbreviation", "Abbreviation"],
          ["type", "Plan type"],
        ])}${table("Specialty and license taxonomy", catalog.mappings ?? [], [
          ["specialty", "Specialty"],
          ["license", "License"],
          ["abbreviation", "Abbreviation"],
        ])}${table("States", catalog.states ?? [], [
          ["name", "State"],
          ["abbreviation", "Abbreviation"],
        ])}`,
      );
    }
    case "two-factor": {
      const data = sections.twoFactor ?? {},
        sessions = data.sessions ?? {},
        rows = data.challenges ?? [],
        clientOptions = (data.clients ?? [])
          .map(
            (row) => `<option value="${esc(row.id)}">${esc(row.name)}</option>`,
          )
          .join(""),
        providerOptions = (data.providers ?? [])
          .map(
            (row) =>
              `<option value="${esc(row.id)}" data-client-id="${esc(row.client_id)}">${esc(row.name)}</option>`,
          )
          .join(""),
        portalOptions = (data.portals ?? [])
          .map(
            (row) => `<option value="${esc(row.id)}">${esc(row.name)}</option>`,
          )
          .join(""),
        credentialRows = data.portalCredentials ?? [],
        codeRows = data.clientCodeRequests ?? [];
      const requestTarget = `<label>Practice<select name="clientId" required><option value="">Select a practice</option>${clientOptions}</select></label><label>Provider (optional)<select name="providerId" disabled><option value="">Select a practice first</option></select></label><template data-request-providers>${providerOptions}</template><p data-portal-request-scope role="status">Select a practice to choose the request scope.</p>`;
      const requestValue = (row, key) => {
        if (key === "provider_name") return esc(row.provider_name || "Practice-level");
        if (key !== "status") return esc(value(row, key));
        const status = String(row.status ?? "").toLowerCase();
        const tone = ["approved", "verified"].includes(status) ? "completed" : status === "provided" ? "waiting" : "needs_action";
        return `<span class="internal-state" data-state="${tone}">${esc(value(row, key))}</span>`;
      };
      const reviewTable = (title, entries, kind, columns) =>
        `<section class="internal-management-panel"><h2>${esc(title)}</h2><div class="internal-table-scroll"><table class="internal-table internal-directory-table"><thead><tr>${columns.map(([, label]) => `<th scope="col">${esc(label)}</th>`).join("")}<th scope="col">Review</th></tr></thead><tbody>${entries.length ? entries.map((row) => `<tr>${columns.map(([key, label], index) => `<${index === 0 ? 'th scope="row"' : "td"} data-label="${esc(label)}">${requestValue(row, key)}</${index === 0 ? "th" : "td"}>`).join("")}<td data-label="Review">${row.status === "Provided" && row.submitted_value ? `<button class="internal-button-small" type="button" data-action="portal-request-review" data-kind="${kind}" data-decision="approve" data-id="${esc(row.id)}">Approve</button> <button class="internal-button-small" type="button" data-action="portal-request-review" data-kind="${kind}" data-decision="request-correction" data-id="${esc(row.id)}">Request correction</button>` : "No review needed"}</td></tr>`).join("") : `<tr><td class="internal-empty" colspan="${columns.length + 1}">No requests are recorded for this list.</td></tr>`}</tbody></table></div></section>`;
      return shell(
        "2FA Requests",
        "Request portal details or a verification code, then review the client’s reply.",
        `${cards([
          ["Challenges", rows.length, "Recent local staff 2FA challenge rows"],
          ["Sessions", n(sessions.total), "Saved staff 2FA session rows"],
          [
            "Active sessions",
            n(sessions.active),
            "Unrevoked and unexpired session rows",
          ],
        ])}<section class="internal-management-panel"><h2>Request portal credentials</h2><form id="admin-portal-credential-request" class="internal-request-form">${requestTarget}<label>Portal<select name="portalId" required><option value="">Select a portal</option>${portalOptions}</select></label><label>Information needed<input name="fieldName" maxlength="100" placeholder="User ID or password" required></label><label>Field type<select name="fieldType"><option value="text">User ID / other</option><option value="password">Password</option></select></label>${portalOptions ? "" : '<p class="internal-request-feedback">No payer portals are available for selection.</p>'}<button class="internal-primary" type="submit" ${portalOptions ? "" : "disabled"}>Send request</button><p class="internal-request-feedback" role="status"></p></form><p class="internal-muted">Local demo only. The client must use a fictional value starting with SYNTHETIC-.</p></section><section class="internal-management-panel"><h2>Request a verification code</h2><form id="admin-code-request" class="internal-request-form">${requestTarget}<label>Portal<select name="portalId" required><option value="">Select a portal</option>${portalOptions}</select></label><label>Message for client<input name="note" maxlength="500" placeholder="A code is needed to continue"></label>${portalOptions ? "" : '<p class="internal-request-feedback">No payer portals are available for selection.</p>'}<button class="internal-primary" type="submit" ${portalOptions ? "" : "disabled"}>Send code request</button><p class="internal-request-feedback" role="status"></p></form><p class="internal-muted">This creates an in-portal request only; it does not send an external email or code.</p></section>${table(
          "Recent challenge status",
          rows,
          [
            ["staff_name", "Staff"],
            ["status", "Status"],
            ["created_at", "Created"],
            ["expires_at", "Expires"],
            ["consumed_at", "Consumed"],
          ],
        )}${reviewTable(
          "Client portal credential requests",
          credentialRows,
          "credential",
          [
            ["practice", "Practice"],
            ["provider_name", "Provider"],
            ["field_name", "Requested field"],
            ["status", "Status"],
            ["submitted_value", "Synthetic value"],
          ],
        )}${reviewTable("Open client verification code requests", codeRows, "code", [
          ["practice", "Practice"],
          ["provider_name", "Provider"],
          ["portal_name", "Portal"],
          ["status", "Status"],
          ["submitted_value", "Synthetic code"],
          ["expires_at", "Code expiry"],
        ])}`,
        "Client submissions are fictional local test values only. This screen does not send codes to external portals.",
      );
    }
    case "staff-management": {
      const rows = sections.staff ?? [];
      const overdueByStaff = new Map(workload.map((staff) => [staff.id, staff.overdue]));
      return shell(
        "Staff Management",
        "Staff profiles and their client-practice ownership, joined through client_staff_assignments.",
        `${cards([
          ["Staff profiles", rows.length, "Employee profiles"],
          [
            "Assigned practices",
            rows.reduce((sum, row) => sum + n(row.practice_count), 0),
            "Current staff-to-client assignment links",
          ],
          [
            "Unassigned staff",
            rows.filter((row) => n(row.practice_count) === 0).length,
            "Profiles without a practice assignment",
          ],
        ])}${table("Staff ownership", supervisor ? rows.map((staff) => ({ ...staff, overdue: overdueByStaff.get(staff.id) })) : rows, [
          ["name", "Staff"],
          ["practice_count", "Practice count"],
          ["practices", "Assigned practices"],
          ...(supervisor ? [["overdue", "Overdue"]] : []),
        ], undefined, supervisor)}`,
        "Use the role-specific practice responsibility or allocation screen to change an assignment.",
      );
    }
    case "task-controls": {
      const data = sections.taskControls ?? {};
      return shell(
        "Task Controls",
        "Saved task policy and staff capacity settings. This screen is read-only.",
        `${table("Task policies", data.policies ?? [], [
          ["task_type", "Task type", labelFormat],
          ["source_entity", "Source", labelFormat],
          ["trigger_status", "Trigger status", labelFormat],
          ["priority", "Priority"],
          ["initial_delay_days", "Initial delay (days)"],
          ["repeat_interval_days", "Repeat interval (days)"],
          ["sla_days", supervisor ? "Response deadline (days)" : "SLA (days)"],
          ["working_days", "Working days"],
          ["active", "Active"],
        ])}${table("Staff daily capacity", data.capacity ?? [], [
          ["staff_name", "Staff"],
          ["task_type", "Task type", labelFormat],
          ["min_daily", supervisor ? "Daily minimum" : "Minimum"],
          ["target_daily", supervisor ? "Daily target" : "Target"],
          ["max_daily", supervisor ? "Daily maximum" : "Maximum"],
        ])}`,
        "Policy editing is not enabled in this local UI. No rules were changed.",
      );
    }
    case "reminders-audit": {
      const data = sections.reminders ?? {};
      const admin = model.actor.role === "admin";
      return shell(
        "Reminders / Audit",
        admin || supervisor ? "Reminder schedules and recorded actions. Dates and times are shown in Asia/Karachi." : "Local reminder schedule history and audit metadata, with delivery details kept out of the UI.",
        `${managementTable(admin || supervisor, "Reminder schedule records", data.rows ?? [], [
          ["practice", "Practice"],
          ["policy", "Policy"],
          ["target_type", "Target type", labelFormat],
          ["scheduled_for", "Scheduled for", admin ? readableTime : dateFormat],
          ["sequence_number", "Sequence"],
          ["channel", "Channel"],
          ["status", "Status"],
        ])}${managementTable(admin || supervisor, "Recent audit history", sections.audit ?? [], [
          ["actor", admin ? "Who" : "Actor"],
          ["action", admin ? "What happened" : "Action", admin ? readableLabel : labelFormat],
          ["entity_type", "Entity", admin ? readableLabel : labelFormat],
          ["created_at", admin ? "When" : "Recorded", admin ? readableTime : dateFormat],
        ])}`,
        "Reminder delivery is not available from this page.",
      );
    }
    case "settings": {
      const rows = sections.settings ?? [];
      return shell(
        "Settings",
        "System setting keys and update times.",
        `${cards([
          ["Setting keys", rows.length, "Rows in system_settings"],
          [
            "Values displayed",
            0,
            "Values stay hidden to avoid exposing secrets or credentials",
          ],
        ])}${table("Configured setting keys", rows, [
          ["key", "Setting key"],
          ["updated_at", "Last updated"],
        ])}`,
        "This is a read-only local preview. Values and secrets are never rendered.",
      );
    }
    default:
      return shell(
        "Coming soon",
        `The ${route.page} page does not have a mapped database source in this local project yet.`,
        '<section class="internal-management-panel"><h2>Section placeholder</h2><p>This route is ready for a future implementation. No sample data is presented as a real record.</p></section>',
        "Placeholder only — no database fields are currently mapped here.",
      );
  }
}
