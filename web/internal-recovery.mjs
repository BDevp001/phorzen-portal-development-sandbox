import { classifyRecovery } from "./acknowledgements.mjs";
/** Receipt-only recovery across a changed visible practice. Server receipt and
 * current binding/role/coverage authorization remain mandatory; no write retry. */
export function createInternalRecovery({
  state,
  api,
  pendingSave,
  onConfirmed,
  onUnconfirmed,
}) {
  return async () => {
    const p = state.pending;
    if (!p) return;
    if (!state.session || p.command?.actorId !== state.session.actor.id)
      throw Error("PENDING_ACTOR_MISMATCH");
    const owner = {
      session: state.session,
      actorId: state.session.actor.id,
      displayPractice: state.session.practiceId,
      modelPractice: state.model?.practice.id,
      generation: state.generation,
      epoch: state.sessionEpoch,
      pending: p,
      snapshot: JSON.stringify(p),
    };
    const owns = () =>
      state.session === owner.session &&
      state.session?.actor.id === owner.actorId &&
      state.session?.practiceId === owner.displayPractice &&
      state.model?.practice.id === owner.modelPractice &&
      state.generation === owner.generation &&
      state.sessionEpoch === owner.epoch &&
      state.pending === owner.pending &&
      JSON.stringify(state.pending) === owner.snapshot;
    try {
      const response = await api(
        `/api/recovery?${new URLSearchParams({ key: p.command.key })}`,
      );
      if (!owns()) return;
      const status = classifyRecovery(p, response);
      if (status === "confirmed") {
        if (pendingSave(owner.actorId, null, p.command.key) === false)
          throw Error(
            "The saved receipt could not be reconciled with browser storage.",
          );
        state.pending = null;
        await onConfirmed();
      } else {
        const next = { ...p, recoveryState: status };
        if (pendingSave(owner.actorId, next, p.command.key) === false)
          throw Error("The pending receipt check could not be retained.");
        state.pending = next;
        await onUnconfirmed(status);
      }
    } catch (error) {
      if (owns()) throw error;
    }
  };
}
