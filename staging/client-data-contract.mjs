/** Map only the rows requested for a client screen into the shared API shape. */
export function buildClientDataResponse({
  profile,
  providers = [],
  enrollments = [],
  directoryProviders,
  directoryEnrollments = [],
  payers = [],
  plans = [],
  states = [],
  documents = [],
  statusEvents = [],
  notifications = [],
  emailLogs = [],
  payerFollowups = [],
  supportTickets = [],
  specialties = [],
  licenses = [],
  statesForCatalog = [],
  payerCatalog = [],
  planCatalog = [],
  portalCredentials = [],
  codeRequests = [],
}) {
  const byId = (items) => new Map(items.map((item) => [item.id, item]));
  const providerMap = byId(providers),
    payerMap = byId(payers),
    planMap = byId(plans),
    stateMap = byId(states),
    catalogStateMap = byId(statesForCatalog.length ? statesForCatalog : states);
  if (providerMap.size !== providers.length)
    throw Object.assign(Error("Duplicate client provider row."), {
      code: "CLIENT_DATA_RELATION_INVALID",
    });
  const directoryByProvider = new Map(
    (directoryProviders ?? []).map((v) => [v.id, []]),
  );
  for (const row of directoryEnrollments) {
    directoryByProvider.get(row.provider_id)?.push({
      id: row.id,
      payerId: row.insurance_id,
      payer: payerMap.get(row.insurance_id)?.official_name ?? "Payer",
      plan: planMap.get(row.plan_id)?.name ?? null,
      state: stateMap.get(row.state_id)?.name ?? null,
      status: row.status,
      networkParticipation: row.network_participation,
    });
  }
  return {
    ...(directoryProviders
      ? {
          practicePayerDirectory: directoryProviders.map((v) => ({
            id: v.id,
            name: v.full_name,
            enrollments: directoryByProvider.get(v.id),
          })),
        }
      : {}),
    practice: {
      id: profile.id,
      name: profile.company_name,
      clientName: profile.full_name,
      email: profile.email,
      npi: profile.npi,
      taxId: profile.tax_id,
      notificationPreferences: profile.notification_preferences ?? {},
    },
    providers: providers.map((v) => ({
      id: v.id,
      name: v.full_name,
      specialty: v.specialty,
      email: v.email,
      phone: v.phone,
      npi: v.npi ?? null,
      taxId: v.tax_id ?? null,
      dateOfBirth: v.dob ?? null,
      licenseNumber: v.license_number ?? null,
      licenses: v.licenses ?? [],
    })),
    enrollments: enrollments.map((e) => ({
      id: e.id,
      providerId: e.provider_id,
      provider: providerMap.get(e.provider_id)?.full_name ?? "Provider",
      payerId: e.insurance_id,
      payer: payerMap.get(e.insurance_id)?.official_name ?? "Payer",
      planId: e.plan_id,
      plan: planMap.get(e.plan_id)?.name ?? null,
      stateId: e.state_id,
      state: stateMap.get(e.state_id)?.name ?? null,
      status: e.status,
      networkParticipation: e.network_participation,
      submittedAt: e.submitted_at,
      updatedAt: e.updated_at,
    })),
    documents: documents.map((d) => ({
      id: d.id,
      name: d.document_name,
      status: d.status,
      required: d.is_required,
      note: d.staff_note,
      comment: d.staff_note?.startsWith("Client upload note: ")
        ? d.staff_note.slice(20)
        : null,
      providerId: d.provider_id,
      provider: providerMap.get(d.provider_id)?.full_name ?? null,
      hasFile: !!d.file_path,
      ...(typeof d.file_available === "boolean"
        ? { fileAvailable: d.file_available }
        : {}),
      updatedAt: d.updated_at,
    })),
    statusEvents: statusEvents.map((e) => ({
      id: e.id,
      enrollmentId: e.client_insurance_id,
      providerId: e.provider_id,
      fromStatus: e.from_status,
      toStatus: e.to_status,
      networkParticipation: e.network_participation,
      source: e.source,
      note: e.note,
      createdAt: e.created_at,
    })),
    notifications: notifications.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      read: n.read,
      createdAt: n.created_at,
    })),
    emailLogs: emailLogs.map((e) => ({
      id: e.id,
      subject: e.subject,
      status: e.status,
      createdAt: e.created_at,
    })),
    payerFollowups: payerFollowups.map((f) => ({
      id: f.id,
      enrollmentId: f.client_insurance_id,
      payerId: f.payer_id,
      representative: f.representative_name,
      outcome: f.outcome,
      notes: f.notes,
      reference: f.payer_reference_id,
      createdAt: f.created_at,
    })),
    supportTickets: supportTickets.map((t) => ({
      id: t.id,
      subject: t.subject,
      category: t.category,
      description: t.description,
      status: t.status,
      staffResponse: t.staff_response,
      lastResponseAt: t.last_response_at,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
    })),
    portalCredentials: portalCredentials.map((request) => ({
      id: request.id,
      providerId: request.provider_id,
      provider: request.provider_name ?? "Practice",
      fieldName: request.field_name,
      fieldType: request.field_type,
      status: request.status,
      hasResponse: request.has_response === true,
      createdAt: request.created_at,
    })),
    codeRequests: codeRequests.map((request) => ({
      id: request.id,
      providerId: request.provider_id,
      provider: request.provider_name ?? "Practice",
      portalId: request.portal_id,
      portal: request.portal_name,
      status: request.status,
      note: request.note,
      createdAt: request.created_at,
      updatedAt: request.updated_at,
      resolvedAt: request.resolved_at,
      codeLength: request.code_length ?? 6,
      codeSubmittedAt: request.code_submitted_at,
      codeExpiresAt: request.code_expires_at,
    })),
    catalog: {
      specialties: specialties.map((row) => ({ id: row.id, name: row.name })),
      states: (statesForCatalog.length ? statesForCatalog : states).map(
        (row) => ({
          id: row.id,
          name: row.name,
          abbreviation: row.abbreviation,
        }),
      ),
      licenses: licenses.map((row) => ({
        id: row.id,
        name: row.name,
        abbreviation: row.abbreviation,
      })),
      availablePayers: payerCatalog.map((payer) => ({
        id: payer.id,
        name: payer.official_name,
        type: payer.type,
        plans: planCatalog
          .filter((plan) => plan.payer_id === payer.id)
          .map((plan) => ({
            id: plan.id,
            name: plan.name,
            stateId: plan.state_id,
            state: catalogStateMap.get(plan.state_id)?.name ?? null,
          })),
      })),
      payers: payers
        .filter((p) => enrollments.some((e) => e.insurance_id === p.id))
        .map((p) => ({
          id: p.id,
          name: p.official_name,
          type: p.type,
          plans: plans
            .filter((plan) => plan.payer_id === p.id)
            .map((plan) => ({
              id: plan.id,
              name: plan.name,
              stateId: plan.state_id,
              state: stateMap.get(plan.state_id)?.name ?? null,
            })),
        })),
    },
  };
}
