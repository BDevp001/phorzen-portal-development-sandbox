import { DomainError, type State } from "../domain/model.js";
import { actorFor, view } from "../domain/service.js";

export interface DocumentInteraction {
  id: string;
  type: "DocumentReceived" | "StaffDocumentApproved";
  sourceEventId: string;
  practiceId: string;
  requirementId: string;
  versionId: string;
  occurredAt: string;
  recordedAt: string;
  label: "Document received" | "Document approved by the team";
  currentDisposition: "pending" | "approved" | "returned" | "void";
  currentlyApproved: boolean;
}

/** Read-only aliases of committed audit events. Never a second event writer,
 * notification sender, approval gate or staff-credit source. */
export function documentInteractions(
  s: State,
  actorId: string,
  options: { practiceId?: string; after?: string; limit?: number } = {},
) {
  const actor = actorFor(s, actorId);
  if (actor.role !== "client")
    throw new DomainError(
      "FORBIDDEN",
      "This feedback feed requires the current client identity.",
    );
  const authorized = view(s, actorId, options.practiceId);
  const practiceId = authorized.practice.id;
  const limit = options.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new DomainError(
      "INVALID_INPUT",
      "Feedback limit must be an integer from 1 to 100.",
    );
  const visibleHistory = new Set(authorized.history.map((e) => e.id));
  const visibleRequirements = new Set(authorized.requirements.map((r) => r.id));
  const interactions: DocumentInteraction[] = [];
  const seen = new Set<string>();
  // Persisted append order is intentional: a late-entered occurrence must not
  // move behind the reader's cursor or rewrite already observed history.
  for (const e of s.events) {
    const type =
      e.type === "document.received"
        ? "DocumentReceived"
        : e.type === "document.reviewed" && e.details.decision === "approved"
          ? "StaffDocumentApproved"
          : undefined;
    if (
      !type ||
      e.practiceId !== practiceId ||
      !visibleHistory.has(e.id) ||
      !e.requirementId ||
      !visibleRequirements.has(e.requirementId)
    )
      continue;
    const v = s.versions.find((v) => v.id === e.details.versionId);
    // A moved version no longer emits feedback in the original wrong context.
    // Its immutable source history remains in the existing history projection.
    if (!v || v.requirementId !== e.requirementId) continue;
    // The canonical command already checked reviewer authority when it saved.
    // Preserve that historic actor attribution if their current role changes.
    if (
      type === "StaffDocumentApproved" &&
      (e.credit !== "review" || !v.reviewerId || e.actorId !== v.reviewerId)
    )
      continue;
    const logicalKey = `${type}:${v.id}`;
    if (seen.has(logicalKey) || interactions.some((i) => i.id === e.id))
      throw new DomainError(
        "FEEDBACK_INTEGRITY",
        "Feedback provenance requires review; no duplicate feedback was emitted.",
      );
    seen.add(logicalKey);
    const requirement = authorized.requirements.find(
      (r) => r.id === e.requirementId,
    )!;
    interactions.push({
      id: e.id,
      sourceEventId: e.id,
      type,
      practiceId,
      requirementId: e.requirementId,
      versionId: v.id,
      occurredAt: e.occurredAt,
      recordedAt: e.recordedAt,
      label:
        type === "DocumentReceived"
          ? "Document received"
          : "Document approved by the team",
      currentDisposition: v.status,
      currentlyApproved: requirement.approvedVersionId === v.id,
    });
  }
  let start = 0;
  if (options.after !== undefined) {
    const index = interactions.findIndex((i) => i.id === options.after);
    if (index < 0)
      throw new DomainError(
        "STALE_FEEDBACK_CURSOR",
        "Feedback cursor is unavailable in the current scope; resynchronize history without replaying feedback.",
      );
    start = index + 1;
  }
  const events = interactions.slice(start, start + limit);
  return {
    contractVersion: 1 as const,
    mode: "synthetic-local-only" as const,
    practiceId,
    timeZone: authorized.practice.timeZone,
    delivery: "none" as const,
    creditSource: false as const,
    events,
    nextCursor: events.at(-1)?.id ?? options.after ?? null,
    hasMore: start + events.length < interactions.length,
  };
}
