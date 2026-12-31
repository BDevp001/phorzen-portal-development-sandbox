const completed = new Set(["completed", "complete", "done", "closed"]);
const waiting = new Set(["waiting", "blocked", "pending", "on_hold"]);

function documentActions(id, status, hasFile, required) {
  if (!id) return [];
  if (hasFile && status === "Verification Pending") {
    return [{
      id: `review-document:${id}`,
      label: "Approve document",
      kind: "document.approve",
      documentId: id,
    }];
  }
  if (!hasFile && required === true && status === "Action Required") {
    return [{
      id: `request-document:${id}`,
      label: "Request this document",
      kind: "staff.document.request",
      documentId: id,
    }];
  }
  return [];
}

const groupFor = (status) =>
  completed.has(String(status).toLowerCase())
    ? "completed"
    : waiting.has(String(status).toLowerCase())
      ? "waiting"
      : "needs_action";

const segmentFor = (row) => {
  const kind = `${row.taskType ?? ""} ${row.sourceType ?? ""}`.toLowerCase();
  if (kind.includes("document")) return "document_approval";
  if (kind.includes("follow")) return "provider_followups";
  if (kind.includes("submission") || kind.includes("enrollment"))
    return "submissions";
  return "submissions";
};

/** Present relational staff records using the established workspace response contract. */
export function buildStaffWorkspace({
  actor,
  practice,
  choices,
  workItems,
  events,
  tickets,
  providers,
  documents,
  management = null,
  local,
}) {
  const providerNames = new Map(
    (providers ?? []).map((provider) => [provider.id, provider.full_name]),
  );
  const rows = workItems.map((item) => {
    const documentStatus = String(item.documentStatus || "").toLowerCase();
    const waitingOnClient =
      documentStatus === "action required" ||
      ["waiting on client", "waiting for client"].includes(
        String(item.status ?? "")
          .toLowerCase()
          .replaceAll("_", " "),
      );
    const group =
      documentStatus === "approved"
        ? "completed"
        : documentStatus === "verification pending"
          ? "needs_action"
          : waitingOnClient
            ? "waiting"
            : groupFor(item.status);
    const segment = segmentFor(item);
    const isDocument = segment === "document_approval";
    return {
      id: item.id,
      segment,
      group,
      title:
        item.documentName ||
        item.title ||
        item.generatedReason ||
        "Practice follow-up",
      status:
        item.documentStatus ||
        item.statusLabel ||
        (group === "needs_action"
          ? "Needs staff action"
          : group === "waiting"
            ? "Waiting"
            : "Completed"),
      taskId: item.id,
      hardDueDate: item.hardDueDate,
      waitingOnClient,
      applicationId: item.clientInsuranceId || undefined,
      scope:
        item.providerName || item.payerName
          ? [
              {
                id: item.clientInsuranceId || item.id,
                provider: item.providerName || "Practice-wide",
                payer: item.payerName || "No payer linked",
                state: item.stateName || "State not recorded",
              },
            ]
          : [],
      ...(item.documentId ? { documentId: item.documentId } : {}),
      ...(item.documentHasFile === true ? { hasFile: true } : {}),
      ...(item.completedAt
        ? {
            completedAt: item.completedAt,
            recordedAt: item.updatedAt,
            completedBy: actor.id,
          }
        : {}),
      actions: isDocument
        ? documentActions(item.documentId, item.documentStatus, item.documentHasFile === true, item.documentRequired)
        : [],
      blockers: item.blocker ? [item.blocker] : [],
      ...(isDocument && item.documentStatus
        ? { documentStatus: item.documentStatus }
        : {}),
    };
  });
  const linkedDocumentIds = new Set(
    workItems.map((item) => item.documentId).filter(Boolean),
  );
  for (const document of documents) {
    if (linkedDocumentIds.has(document.id)) continue;
    const status = String(document.status || "Action Required");
    const normalized = status.toLowerCase();
    const group =
      normalized === "approved"
        ? "completed"
        : normalized === "verification pending"
          ? "needs_action"
          : "waiting";
    rows.push({
      id: `document:${document.id}`,
      segment: "document_approval",
      group,
      title: document.document_name,
      status,
      documentId: document.id,
      waitingOnClient: normalized === "action required",
      hasFile: document.hasFile === true,
      scope: document.provider_id
        ? [
            {
              id: document.id,
              provider:
                providerNames.get(document.provider_id) || "Linked provider",
              payer: "No payer linked",
              state: "State not recorded",
            },
          ]
        : [],
      actions: documentActions(document.id, status, document.hasFile === true, document.is_required),
      blockers:
        status === "Action Required"
          ? ["Waiting for the clinic to upload this required file"]
          : [],
    });
  }
  const ledger = events.map((event) => ({
    id: event.id,
    type: event.activityType || "staff.activity",
    kind: "activity",
    actorId: event.staffId || actor.id,
    ...(event.actorName ? { actorName: event.actorName } : {}),
    occurredAt: event.occurredAt,
    recordedAt: event.occurredAt,
    staffCreditDay: "",
    summary: event.summary || event.activityType || "Staff activity recorded",
    ...(event.sourceId ? { reference: event.sourceId } : {}),
    ...(event.providerName ? { provider: event.providerName } : {}),
    ...(event.payerName ? { payer: event.payerName } : {}),
    synthetic: event.synthetic === true,
  }));
  const threads = tickets.map((ticket) => ({
    id: ticket.id,
    subject: ticket.subject,
    status: ticket.status,
    canReply:
      !["closed", "resolved"].includes(String(ticket.status).toLowerCase()) &&
      (actor.role === "admin" ||
        ticket.assignedStaffId === undefined ||
        ticket.assignedStaffId === actor.id),
    messages: ticketMessages(ticket, actor),
  }));
  const counts = Object.fromEntries(
    ["needs_action", "waiting", "completed"].map((key) => [
      key,
      rows.filter((row) => row.group === key).length,
    ]),
  );
  const appRows = workItems
    .filter((row) => row.clientInsuranceId)
    .map((row) => ({
      id: row.clientInsuranceId,
      provider: row.providerName || "Practice-wide",
      payer: row.payerName || "No payer linked",
      state: row.stateName || "State not recorded",
      status: row.enrollmentStatus || "Pending",
      paused: false,
      readiness: { ready: false, blockers: row.blocker ? [row.blocker] : [] },
    }));
  const applications = [
    ...new Map(appRows.map((row) => [row.id, row])).values(),
  ];
  return {
    contractVersion: 1,
    environment: { local: local === true },
    authorizedPracticeChoices: choices.map((choice) => ({
      id: choice.id,
      name: choice.name,
      timeZone: choice.timeZone || "America/Chicago",
      providerCount: choice.providerCount,
      payerCount: choice.payerCount ?? 0,
      ownerName: choice.ownerName ?? "Unassigned",
      ...(actor.role === "admin" && choice.ownerId ? { ownerId: choice.ownerId } : {}),
    })),
    actions: [],
    data: {
      actor: { id: actor.id, name: actor.name, role: actor.role },
      practice: {
        id: practice.id,
        name: practice.name,
        timeZone: practice.timeZone || "America/Chicago",
      },
      requirements: [],
      applications,
      tasks: [],
      internalHistory: [],
      threads,
      staffWorkspace: {
        rows,
        ledger,
        counts,
        providers,
        documents,
        tickets,
        workItems,
        ...(management ? { management } : {}),
      },
    },
  };
}

// Read chat entries from the ticket description while keeping old tickets readable.
function ticketMessages(ticket, actor) {
  const raw = String(ticket.description ?? ""),
    marker =
      /\n\n(?=\[(?:Client comment id=[0-9a-f-]{36} at=|Staff reply id=[0-9a-f-]{36} actor=[0-9a-f-]{36} at=))/gi,
    parts = raw.split(marker),
    messages = [];
  const first = (parts.shift() ?? "").trim();
  if (first)
    messages.push({
      actorName: ticket.clientName || "Client",
      at: ticket.createdAt,
      text: first,
    });
  for (const part of parts) {
    const client = part.match(
      /^\[Client comment id=([0-9a-f-]{36}) at=([^\]]+)\]\n([\s\S]*)$/i,
    );
    const staff = part.match(
      /^\[Staff reply id=([0-9a-f-]{36}) actor=([0-9a-f-]{36}) at=([^\]]+)\]\n([\s\S]*)$/i,
    );
    if (client)
      messages.push({
        actorName: ticket.clientName || "Client",
        at: client[2],
        text: client[3],
      });
    else if (staff)
      messages.push({
        actorName: staff[2] === actor.id ? actor.name : "Staff",
        at: staff[3],
        text: staff[4],
      });
  }
  if (
    ticket.staffResponse &&
    !messages.some((message) => message.text === ticket.staffResponse)
  )
    messages.push({
      actorName: actor.name,
      at: ticket.lastResponseAt || ticket.updatedAt,
      text: ticket.staffResponse,
    });
  return messages.sort((a, b) => new Date(a.at) - new Date(b.at));
}
