function acknowledgementRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function acknowledgementId(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function matchingOperation(pending, data) {
  if (
    !acknowledgementRecord(pending) ||
    !acknowledgementRecord(pending.command) ||
    !acknowledgementId(pending.command.actorId) ||
    !acknowledgementId(pending.command.key)
  )
    return false;
  if (
    pending.acknowledgementVersion !== undefined &&
    pending.acknowledgementVersion !== 1
  )
    return false;
  const operation = data.operation;
  if (operation === undefined)
    return pending.acknowledgementVersion === undefined;
  return (
    acknowledgementRecord(operation) &&
    operation.version === 1 &&
    operation.actorId === pending.command.actorId &&
    operation.key === pending.command.key
  );
}
function matchingResult(pending, result) {
  if (!acknowledgementRecord(result) || !acknowledgementId(result.practiceId))
    return false;
  const c = pending.command,
    practice = pending.practiceId ?? c.practiceId;
  if (practice !== undefined && result.practiceId !== practice) return false;
  if (c.practiceId !== undefined && result.practiceId !== c.practiceId)
    return false;
  if (
    result.requirementId !== undefined &&
    c.requirementId !== undefined &&
    result.requirementId !== c.requirementId
  )
    return false;
  if (
    result.applicationId !== undefined &&
    c.applicationId !== undefined &&
    result.applicationId !== c.applicationId
  )
    return false;
  const task = acknowledgementId(result.taskId),
    version = acknowledgementId(result.versionId);
  switch (c.type) {
    case "practice.reassign":
      return (
        result.ownerId === c.newOwnerId &&
        acknowledgementId(result.ownerId) &&
        Array.isArray(result.affectedOpenTaskIds) &&
        result.affectedOpenTaskIds.every(acknowledgementId)
      );
    case "upload":
      return result.state === "confirmed" && task && version;
    case "request":
      return (
        task &&
        (result.state === "requested" ||
          (result.state === "awaiting-review" && version))
      );
    case "review":
      return (
        task &&
        version &&
        result.versionId === c.versionId &&
        result.state === c.decision &&
        ["approved", "returned"].includes(result.state)
      );
    case "payer.submit":
      return (
        acknowledgementId(result.submissionId) &&
        ["Application Submitted", "already-recorded"].includes(result.state)
      );
    case "payer.followup.record":
      return (
        result.state === "completed" &&
        (c.taskId !== undefined
          ? task && result.taskId === c.taskId
          : acknowledgementId(result.followupId))
      );
    case "support.open":
      return task && acknowledgementId(result.threadId);
    case "support.reply":
    case "support.resolve":
    case "support.reopen":
      return (
        task &&
        result.threadId === c.threadId &&
        acknowledgementId(result.threadId)
      );
    case "effect.run":
      return (
        result.jobId === c.jobId &&
        acknowledgementId(result.jobId) &&
        ["pending", "complete"].includes(result.state)
      );
    case "local.retry-activation":
      return (
        result.state === "retry-recorded" && result.practiceId === c.practiceId
      );
    default:
      return false;
  }
}
function commandAcknowledged(pending, data) {
  return (
    acknowledgementRecord(data) &&
    data.ok === true &&
    data.error === undefined &&
    typeof data.replayed === "boolean" &&
    matchingOperation(pending, data) &&
    matchingResult(pending, data.result)
  );
}
function classifyRecovery(pending, data) {
  if (
    !acknowledgementRecord(data) ||
    data.error !== undefined ||
    (data.ok !== undefined && data.ok !== true) ||
    !matchingOperation(pending, data)
  )
    return "uncertain";
  if (data.state === "confirmed")
    return matchingResult(pending, data.result) ? "confirmed" : "uncertain";
  if (
    (data.state === "unknown" || data.state === "pending-finalization") &&
    data.result === undefined
  )
    return data.state;
  return "uncertain";
}

export { commandAcknowledged, classifyRecovery };
