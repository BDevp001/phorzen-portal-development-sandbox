// Private presentation state only. A draft is cleared by an already-confirmed
// operation, never by an optimistic save, a failed response or text deduplication.
const fields = ["subject", "text", "applicationId"];
export const supportValues = (value) =>
  Object.fromEntries(fields.map((k) => [k, String(value?.[k] ?? "")]));
const sameValues = (a, b) =>
  fields.every((k) => supportValues(a)[k] === supportValues(b)[k]);
const sameOwner = (a, b) =>
  !!a &&
  !!b &&
  a.actorId === b.actorId &&
  a.practiceId === b.practiceId &&
  a.epoch === b.epoch;
export function rememberSupportDraft(
  draft,
  owner,
  values,
  revision,
  { edited = false } = {},
) {
  const normalized = supportValues(values);
  if (
    !edited &&
    sameOwner(draft, owner) &&
    sameValues(draft.values, normalized)
  )
    return draft;
  return { ...owner, revision, values: normalized };
}
export function supportSubmission(draft, pending, owner) {
  const c = pending?.command;
  if (
    pending?.kind !== "command" ||
    c?.type !== "support.open" ||
    !sameOwner(draft, owner) ||
    !draft.revision ||
    c.actorId !== owner.actorId ||
    c.practiceId !== owner.practiceId ||
    pending.practiceId !== owner.practiceId ||
    !c.key ||
    !sameValues(draft.values, c)
  )
    return null;
  return { ...owner, revision: draft.revision, key: c.key };
}
export function reconcileConfirmedSupportDraft(draft, pending, owner) {
  const c = pending?.command,
    b = pending?.supportSubmission;
  if (
    !b ||
    !sameOwner(draft, owner) ||
    !sameOwner(b, owner) ||
    b.revision !== draft.revision ||
    b.key !== c?.key
  )
    return draft;
  const matching = supportSubmission(draft, pending, owner);
  return matching && matching.key === b.key ? null : draft;
}
