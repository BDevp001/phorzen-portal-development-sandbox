import type { PayerState } from "./lifecycle-model.js";
import type { OperationsState, SupportActionLink } from "./operations-model.js";
export type Role = "client" | "staff" | "supervisor" | "admin" | "system";
export interface Identity {
  id: string;
  name: string;
  role: Role;
  practiceIds: string[];
  designated?: boolean;
}
export interface Practice {
  id: string;
  name: string;
  ownerId: string;
  clientId: string;
  ownerOnLeave: boolean;
  timeZone: string;
}
export interface Application {
  id: string;
  practiceId: string;
  provider: string;
  providerType?: "individual" | "clinic";
  payer: string;
  providerId?: string;
  payerId?: string;
  planId?: string;
  locationIds?: string[];
  state: string;
  status: string;
  hold: boolean;
  conditionsMet: boolean;
  submittedAt?: string;
  networkParticipation?: "in_network" | "par" | "non_par" | null;
  effectiveAt?: string;
  finalReference?: string;
  pause?: { reason: string; actorId: string; at: string };
}
export interface Requirement {
  id: string;
  practiceId: string;
  title: string;
  applicationIds: string[];
  cycle: number;
  taskId: string;
  purpose?: "prerequisite" | "supplement" | "written-proof";
  requiredForSubmission?: boolean;
  linkedEvidenceVersionId?: string;
  proofOutcomeId?: string;
}
export interface DocumentVersion {
  id: string;
  number: number;
  requirementId: string;
  originRequirementId: string;
  fileName: string;
  blobId: string;
  source: "portal" | "email";
  receivedAt: string;
  uploadedAt: string;
  uploaderId: string;
  onBehalfOfId: string;
  status: "pending" | "approved" | "returned" | "void";
  valid: boolean;
  reviewerId?: string;
  reviewedAt?: string;
  reason?: string;
  contextOrder?: number;
  placementAt?: string;
}
export interface BlobRecord {
  id: string;
  content: string;
  digest: string;
  synthetic: true;
}
export interface Task {
  id: string;
  practiceId: string;
  requirementId?: string;
  applicationId?: string;
  threadId?: string;
  sourceOutcomeId?: string;
  blockerId?: string;
  episodeId?: string;
  maintenanceRequired?: boolean;
  title: string;
  kind:
    | "document"
    | "review"
    | "support"
    | "written-proof"
    | "followup"
    | "supplemental"
    | "activation"
    | "resolution"
    | "renewal";
  status: "open" | "complete";
  ownerId: string;
  completedBy?: string;
  completedAt?: string;
  dueAt?: string;
}
export interface Coverage {
  practiceId: string;
  taskId: string;
  actorId: string;
  assignedBy: string;
  reason: string;
  grantId?: string;
  assignedAt?: string;
}
export interface Event {
  id: string;
  practiceId: string;
  actorId: string;
  type: string;
  occurredAt: string;
  recordedAt: string;
  summary: string;
  clientVisible: boolean;
  reference?: string;
  requirementId?: string;
  applicationId?: string;
  clientDetails?: string;
  details: Record<string, unknown>;
  credit: "review" | "followup" | "submission" | null;
}
export interface Notice {
  id: string;
  practiceId: string;
  requirementId?: string;
  applicationId?: string;
  cycle: number;
  kind: "request" | "reminder" | "outcome";
  channels: ["in-app", "email"];
  state: "simulated";
  at: string;
  key: string;
}
export interface Reminder {
  id: string;
  practiceId: string;
  requirementId: string;
  cycle: number;
  state: "scheduled" | "cancelled";
  schedule: string;
}
export interface Message {
  id: string;
  actorId: string;
  text: string;
  at: string;
}
export interface Thread {
  id: string;
  practiceId: string;
  applicationId?: string;
  subject: string;
  status: "waiting-on-team" | "waiting-on-client" | "resolved";
  cycle: number;
  messages: Message[];
  taskId: string;
  actionLinks?: SupportActionLink[];
}
export interface ReceiptAuthorization {
  practiceId: string;
  taskId: string;
  practiceOwnerId: string;
  coveredActorId: string;
  coverageGrantId: string;
}
export interface Receipt {
  actorId: string;
  fingerprint: string;
  result: Record<string, unknown>;
  authorization?: ReceiptAuthorization;
  requiredRole?: "admin";
}
export interface LocalEffect {
  id: string;
  practiceId: string;
  noticeId: string;
  stage: "service-notice";
  environment: "local-v2";
  state: "pending" | "complete";
  attempts: number;
  createdAt: string;
  completedAt?: string;
}
export interface FailureReport {
  id: string;
  jobId: string;
  stage: "service-notice";
  environment: "local-v2";
  firstAt: string;
  lastAt: string;
  occurrences: number;
  diagnostics: "SIMULATED_LOCAL_EFFECT_FAILURE";
  retryDetails: "Retry effect only; business write preserved";
  recipient: "Fahad · local owner sink";
  state: "open" | "recovered";
}
export interface State {
  schemaVersion: 1;
  revision: number;
  serial: number;
  identities: Identity[];
  practices: Practice[];
  applications: Application[];
  requirements: Requirement[];
  versions: DocumentVersion[];
  blobs: BlobRecord[];
  tasks: Task[];
  coverage: Coverage[];
  events: Event[];
  notices: Notice[];
  reminders: Reminder[];
  threads: Thread[];
  receipts: Record<string, Receipt>;
  effects: LocalEffect[];
  failureReports: FailureReport[];
  payer?: PayerState;
  operations?: OperationsState;
  settings: {
    taskDistribution: false;
    delivery: "local-simulation";
    supportCalendar: SupportCalendar;
    reminderSchedule: string;
  };
}
export interface SupportCalendar {
  timeZone: string;
  weekdays: number[];
  openMinute: number;
  closeMinute: number;
  holidays: string[];
  response: { value: number; unit: "minutes" | "hours" | "days" };
}
export interface Command {
  actorId: string;
  key: string;
  type: string;
  [key: string]: unknown;
}
export interface Runtime {
  now(): string;
  digest(content: string): string;
}
export class DomainError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
