import { newestHistory } from "./portal-model.mjs";

export function clientDocumentPhase(doc) {
  const status = String(doc.status ?? "")
    .trim()
    .toLowerCase();
  if (status === "approved") return "approved";
  if (
    doc.required &&
    (!doc.hasFile || ["action required", "needs update"].includes(status))
  )
    return "action";
  if (
    doc.hasFile &&
    (status.includes("pending") || status === "awaiting review")
  )
    return "review";
  return doc.hasFile ? "received" : "other";
}

// Adapt either database adapter's shared client-data contract to the portal view model.
// Screens own presentation; this module only maps database records and relations.
export function clientDataModel(base, data) {
  const enrollments = data?.enrollments ?? [],
    documents = data?.documents ?? [],
    followups = data?.payerFollowups ?? [],
    portalCredentials = data?.portalCredentials ?? [],
    codeRequests = data?.codeRequests ?? [];
  const applications = enrollments.map((row) => {
    const savedAt = row.updatedAt ?? row.submittedAt ?? null;
    const sent = ["Sent", "Confirmed", "In Network"].includes(row.status);
    const confirmed = ["Confirmed", "In Network"].includes(row.status);
    const inNetwork =
      row.status === "In Network" || row.networkParticipation === "in_network";
    const relevant = followups.filter((f) => f.enrollmentId === row.id);
    return {
      id: row.id,
      payer: row.payer,
      payerId: row.payerId,
      provider: row.provider,
      providerId: row.providerId,
      providerType: "individual",
      state: row.state,
      status: row.status,
      networkParticipation: row.networkParticipation,
      updatedAt: savedAt,
      paused: false,
      readiness: { ready: true, blockers: [] },
      lifecycle: {
        submission: sent ? { occurredAt: row.submittedAt ?? null } : null,
        effective: confirmed
          ? {
              state: inNetwork ? "active" : "verified-future",
              // The client database contract has no participation effective date.
              effectiveAt: null,
            }
          : null,
        followups: relevant.map((f) => ({
          occurredAt: f.createdAt,
          channel: f.method ?? "recorded",
          summary: [f.outcome, f.notes].filter(Boolean).join(" · "),
          reference: f.reference,
        })),
        outcomes: [],
        blockers: [],
      },
    };
  });
  const providers = (data?.providers ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    type: "individual",
    npi: row.npi ?? null,
    taxId: row.taxId ?? null,
    taxId: row.taxId ?? null,
    dateOfBirth: row.dateOfBirth ?? null,
    email: row.email ?? null,
    phone: row.phone ?? null,
    licenseNumber: row.licenseNumber ?? null,
    licenses: row.licenses ?? [],
    specialty: row.specialty ?? null,
    scopeKnown: true,
    applications: applications.filter((a) => a.providerId === row.id),
  }));
  const history = [
    ...(data?.statusEvents ?? []).map((e) => {
      const app = applications.find((a) => a.id === e.enrollmentId);
      return {
        id: e.id,
        at: e.createdAt,
        summary: `${e.toStatus ?? "Enrollment"} recorded${e.networkParticipation ? ` · ${e.networkParticipation.replaceAll("_", " ")}` : ""}`,
        clientDetails: e.note,
        reference: null,
        displayContext: {
          category: "enrollment",
          applicationIds: app ? [app.id] : [],
          providers: app ? [app.provider] : [],
          payers: app ? [app.payer] : [],
        },
      };
    }),
    ...(data?.notifications ?? []).map((n) => ({
      id: n.id,
      at: n.createdAt,
      summary: n.title,
      clientDetails: n.message,
      displayContext: {
        applicationIds: [],
        providers: [],
        payers: [],
        category: "notification",
        notificationId: n.id,
        read: n.read,
      },
    })),
    ...(data?.emailLogs ?? []).map((e) => ({
      id: e.id,
      at: e.createdAt,
      summary: `Demo-only email log: ${e.subject}`,
      clientDetails: `Status: ${e.status}; no email was sent.`,
      displayContext: {
        applicationIds: [],
        providers: [],
        payers: [],
        category: "email",
      },
    })),
    ...(documents ?? [])
      .filter((d) => d.hasFile || d.required)
      .map((d) => ({
        id: `document-${d.id}`,
        at: d.updatedAt,
        summary: d.hasFile
          ? `${d.name} · ${String(d.status).toLowerCase().includes("pending") ? "received, awaiting review" : d.status}`
          : `${d.name} · requested`,
        clientDetails: d.note ?? null,
        displayContext: {
          category: "document",
          applicationIds: applications
            .filter((a) => a.providerId === d.providerId)
            .map((a) => a.id),
          providers: d.provider ? [d.provider] : [],
          payers: [],
          documentTitle: d.name,
        },
      })),
    ...(followups ?? []).map((f) => {
      const app = applications.find((a) => a.id === f.enrollmentId);
      return {
        id: f.id,
        at: f.createdAt,
        summary: `Payer follow-up · ${f.outcome}`,
        clientDetails: f.notes ?? null,
        reference: f.reference ?? null,
        displayContext: {
          category: "followup",
          applicationIds: app ? [app.id] : [],
          providers: app ? [app.provider] : [],
          payers: app ? [app.payer] : [],
        },
      };
    }),
  ].filter((e) => e.at && Number.isFinite(Date.parse(e.at)));
  const requirements = documents.map((d) => {
    const phase = clientDocumentPhase(d),
      approved = phase === "approved",
      pending = phase === "review";
    const versions = d.hasFile
      ? [
          {
            id: d.id,
            number: 1,
            status: pending ? "pending" : approved ? "approved" : "received",
            fileName: d.name,
            receivedAt: d.updatedAt,
            reviewedAt: null,
          },
        ]
      : [];
    return {
      id: d.id,
      title: d.name,
      status:
        { approved: "approved", review: "pending-review", action: "requested" }[
          phase
        ] ?? "received",
      databaseStatus: d.status,
      databaseNote: d.note,
      databaseDocument: true,
      hasFile: !!d.hasFile,
      required: !!d.required,
      applicationIds: applications
        .filter((a) => a.providerId === d.providerId)
        .map((a) => a.id),
      versions,
      currentVersionId: d.hasFile ? d.id : null,
      approvedVersionId: approved ? d.id : null,
      taskId: null,
    };
  });
  const threads = (data?.supportTickets ?? []).map((ticket) => {
    const parts = String(ticket.description ?? "").split(
        /\n\n(?=\[(?:Client comment id=[0-9a-f-]{36} at=|Staff reply id=[0-9a-f-]{36} actor=[0-9a-f-]{36} at=))/i,
      ),
      messages = [];
    const initial = (parts.shift() ?? "").trim();
    if (initial)
      messages.push({
        actorName: "You",
        at: ticket.createdAt,
        text: initial,
      });
    for (const part of parts) {
      const client = part.match(
          /^\[Client comment id=[0-9a-f-]{36} at=([^\]]+)\]\n([\s\S]*)$/i,
        ),
        staff = part.match(
          /^\[Staff reply id=[0-9a-f-]{36} actor=[0-9a-f-]{36} at=([^\]]+)\]\n([\s\S]*)$/i,
        );
      if (client)
        messages.push({ actorName: "You", at: client[1], text: client[2] });
      else if (staff)
        messages.push({
          actorName: "Practice team",
          at: staff[1],
          text: staff[2],
        });
    }
    if (
      ticket.staffResponse &&
      !messages.some((message) => message.text === ticket.staffResponse)
    )
      messages.push({
        actorName: "Practice team",
        at: ticket.lastResponseAt ?? ticket.createdAt,
        text: ticket.staffResponse,
      });
    messages.sort((a, b) => new Date(a.at) - new Date(b.at));
    const closed =
      String(ticket.status).toLowerCase() === "closed" ||
      String(ticket.status).toLowerCase() === "resolved";
    const last = messages.at(-1);
    return {
      id: ticket.id,
      subject: ticket.subject,
      category: ticket.category,
      status: closed
        ? "resolved"
        : last?.actorName === "You"
          ? "waiting-on-team"
          : "waiting-on-client",
      messages,
    };
  });
  const sent = applications.filter((a) => !!a.lifecycle.submission).length;
  const confirmed = applications.filter((a) =>
    ["verified-future", "active"].includes(a.lifecycle.effective?.state),
  ).length;
  const effective = applications.filter(
    (a) => a.lifecycle.effective?.state === "active",
  ).length;
  return {
    ...base,
    actor: {
      ...base.actor,
      name: data?.practice?.clientName ?? base.actor.name,
    },
    practice: {
      ...base.practice,
      id: data?.practice?.id ?? base.practice.id,
      name: data?.practice?.name ?? base.practice.name,
      clientName: data?.practice?.clientName ?? base.actor.name,
      email: data?.practice?.email ?? null,
      npi: data?.practice?.npi ?? null,
      taxId: data?.practice?.taxId ?? null,
      notificationPreferences: data?.practice?.notificationPreferences ?? {},
    },
    providers,
    portalCredentials,
    codeRequests,
    applications,
    practicePayerDirectory: data?.practicePayerDirectory,
    requirements,
    history: newestHistory(history),
    latest: newestHistory(history)[0] ?? null,
    milestones: { sent, confirmed, effective, total: applications.length },
    checks: {
      approved: requirements.filter(
        (r) => String(r.databaseStatus ?? "").toLowerCase() === "approved",
      ).length,
      total: requirements.length,
      percent: requirements.length
        ? Math.round(
            (100 *
              requirements.filter(
                (r) =>
                  String(r.databaseStatus ?? "").toLowerCase() === "approved",
              ).length) /
              requirements.length,
          )
        : 0,
    },
    documentProgress: {
      approved: documents.filter(
        (doc) => clientDocumentPhase(doc) === "approved",
      ).length,
      needsAction: documents.filter(
        (doc) => clientDocumentPhase(doc) === "action",
      ).length,
      awaitingReview: documents.filter(
        (doc) => clientDocumentPhase(doc) === "review",
      ).length,
      total: documents.length,
    },
    actions: [],
    tasks: [],
    threads,
    databaseRecords: true,
    localCatalog: data?.catalog ?? { payers: [] },
  };
}
