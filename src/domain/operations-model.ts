import type { SentVersion } from "./lifecycle-model.js";
export interface MaintenanceConfig {
  enabled: boolean;
  changedAt: string;
  changedBy: string;
  reason: string;
}
export interface RenewalWork {
  id: string;
  taskId: string;
  cycle: number;
  actorId: string;
  occurredAt: string;
  recordedAt: string;
  reference?: string;
  versionId?: string;
  proofSnapshot?: SentVersion;
  summary: string;
}
export interface RenewalEpisode {
  id: string;
  practiceId: string;
  applicationId: string;
  episodeKey: string;
  recordedAt: string;
  recordedBy: string;
  reference?: string;
  versionId?: string;
  proofSnapshot?: SentVersion;
  sourceAt?: string;
  cycleMonths?: number;
  calculationBasis?: "utc-calendar-months";
  dueAt?: string;
  remindAdminAt?: string;
  adminReminderSchedule?: {
    at: string;
    changedAt: string;
    changedBy: string;
    reason: string;
  };
  dateBasis: "explicit" | "calendar-months" | "unknown";
  taskId?: string;
  workCycle: number;
  workLog: RenewalWork[];
  originalEnrollment: { status: string; submittedAt?: string };
}
export interface RenewalAdminNotice {
  id: string;
  episodeId: string;
  practiceId: string;
  applicationId: string;
  at: string;
  kind: "renewal-admin";
  state: "simulated";
}
export interface OperationsState {
  maintenanceByPractice: Record<string, MaintenanceConfig>;
  renewals: RenewalEpisode[];
  adminNotices: RenewalAdminNotice[];
}
export interface SupportActionLink {
  id: string;
  practiceId: string;
  targetType: "requirement" | "task";
  targetId: string;
  createdBy: string;
  createdAt: string;
  reason: string;
}
export const emptyOperationsState = (): OperationsState => ({
  maintenanceByPractice: {},
  renewals: [],
  adminNotices: [],
});
