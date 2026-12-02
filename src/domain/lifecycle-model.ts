export interface ApplicationScope {
  applicationId: string;
  providerId?: string;
  payerId?: string;
  planId?: string;
  state: string;
  locationIds?: string[];
}
export interface SentVersion {
  versionId: string;
  requirementId: string;
  blobId: string;
  digest: string;
  approvedBy: string;
  approvedAt: string;
  applicationId: string;
}
export interface Submission {
  id: string;
  applicationId: string;
  practiceId: string;
  actorId: string;
  occurredAt: string;
  recordedAt: string;
  method: string;
  reference?: string;
  versionId?: string;
  proofSnapshot?: SentVersion;
  sentVersions: SentVersion[];
}
export interface Followup {
  id: string;
  applicationId: string;
  practiceId: string;
  actorId: string;
  externalEventId: string;
  identity: string;
  occurredAt: string;
  recordedAt: string;
  channel: string;
  reference?: string;
  versionId?: string;
  proofSnapshot?: SentVersion;
  summary: string;
  sourceSummary: string;
  nextAction: string;
  nextFollowupAt?: string;
  internalNote?: string;
  historicalOnly?: boolean;
  taskId?: string;
}
export interface OutcomeSourceFacts {
  status: string;
  basis: string;
  occurredAt: string;
  scope: ApplicationScope;
  reference: string | null;
  versionId: string | null;
  effectiveAt: string | null;
  summary: string;
  sourceSummary: string;
  reason: string | null;
  conditionsSatisfied: boolean | null;
  contradictoryHold: boolean | null;
  finalConfirmation: boolean | null;
  writtenProofRequested: boolean | null;
  adminApprovalReason: string | null;
}
export interface PayerOutcome {
  id: string;
  applicationId: string;
  practiceId: string;
  actorId: string;
  externalEventId: string;
  identity: string;
  status: "Approved" | "Denied" | "Active in Network";
  basis: "phone" | "document";
  reference?: string;
  versionId?: string;
  proofSnapshot?: SentVersion;
  occurredAt: string;
  recordedAt: string;
  scope: ApplicationScope;
  sourceFacts?: OutcomeSourceFacts;
  summary: string;
  sourceSummary: string;
  reason?: string;
  effectiveAt?: string;
  conditionsSatisfied: boolean;
  contradictoryHold: boolean;
  writtenProofPending: boolean;
  proofRequirementId?: string;
  taskId?: string;
  activatedAt?: string;
  supersedesId?: string;
  adminApprovalReason?: string;
}
export interface PayerEvidence {
  id: string;
  applicationId: string;
  outcomeId: string;
  versionId: string;
  proofSnapshot: SentVersion;
  occurredAt: string;
  recordedAt: string;
  actorId: string;
  matchedScope: ApplicationScope;
  matchedEffectiveAt: string;
}
export interface PayerBlocker {
  id: string;
  applicationId: string;
  practiceId: string;
  requestId: string;
  title: string;
  reason: string;
  requirementId: string;
  stage: "submission" | "supplemental-response" | "activation";
  blocking: boolean;
  status: "open" | "resolved";
  dueAt?: string;
  sendTaskId?: string;
  sentAt?: string;
  sentReference?: string;
  sentVersions?: SentVersion[];
}
export interface SupplementalSend {
  id: string;
  applicationId: string;
  blockerId: string;
  actorId: string;
  occurredAt: string;
  recordedAt: string;
  method: string;
  reference: string;
  sentVersions: SentVersion[];
}
export interface PayerStatusUpdate {
  id: string;
  applicationId: string;
  practiceId: string;
  actorId: string;
  status: string;
  occurredAt: string;
  recordedAt: string;
  reference?: string;
  versionId?: string;
  proofSnapshot?: SentVersion;
  sourceSummary: string;
  identity: string;
  historicalOnly: boolean;
}
export interface PayerState {
  submissions: Submission[];
  followups: Followup[];
  outcomes: PayerOutcome[];
  evidence: PayerEvidence[];
  blockers: PayerBlocker[];
  supplementalSends: SupplementalSend[];
  statusUpdates?: PayerStatusUpdate[];
}
export const emptyPayerState = (): PayerState => ({
  submissions: [],
  followups: [],
  outcomes: [],
  evidence: [],
  blockers: [],
  supplementalSends: [],
});
