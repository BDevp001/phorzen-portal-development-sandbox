const screens = ["documents", "applications", "activity", "support"];
const invalid = () => {
  throw Error("CLIENT_SNAPSHOT_UNCONFIRMED");
};
/** In-memory presentation snapshots only. No credentials, persistence or server authority. */
export function createClientCache({
  now = () => Date.now(),
  freshForMs = 10000,
} = {}) {
  let saved = null,
    serial = 0;
  const freeze = (x) => {
    if (x && typeof x === "object" && !Object.isFrozen(x)) {
      Object.freeze(x);
      for (const v of Object.values(x)) freeze(v);
    }
    return x;
  };
  const copy = (x) => freeze(JSON.parse(JSON.stringify(x)));
  function clear() {
    saved = null;
    serial++;
  }
  function install(bootstrap, { epoch, startedAt = now() } = {}) {
    const c = bootstrap?.client,
      actor = bootstrap?.actor;
    if (
      !Number.isSafeInteger(epoch) ||
      actor?.role !== "client" ||
      !actor.id ||
      !bootstrap.practiceId ||
      c?.contractVersion !== 1 ||
      c.data?.actor?.id !== actor.id ||
      c.data?.actor?.role !== "client" ||
      c.data?.practice?.id !== bootstrap.practiceId ||
      !Array.isArray(c.data.requirements) ||
      !Array.isArray(c.data.applications) ||
      !Number.isFinite(c.validForMs) ||
      c.validForMs < 0 ||
      c.validForMs > 300000 ||
      !c.profiles ||
      Object.keys(c.profiles).sort().join(",") !== [...screens].sort().join(",")
    )
      invalid();
    const actions = new Map();
    for (const screen of screens) {
      const p = c.profiles[screen];
      if (
        p?.screen?.id !== screen ||
        !Array.isArray(p.actions) ||
        p.actions.some(
          (a) =>
            !a ||
            typeof a.id !== "string" ||
            typeof a.kind !== "string" ||
            ![
              "document.upload",
              "support.open",
              "support.reply",
              "support.reopen",
            ].includes(a.kind),
        )
      )
        invalid();
      for (const a of p.actions) {
        if (
          actions.has(a.id) &&
          JSON.stringify(actions.get(a.id)) !== JSON.stringify(a)
        )
          invalid();
        actions.set(a.id, a);
      }
    }
    const expiresAt = Math.min(startedAt + c.validForMs, now() + c.validForMs);
    if (
      saved &&
      (saved.epoch !== epoch ||
        saved.actorId !== actor.id ||
        saved.practiceId !== bootstrap.practiceId)
    )
      clear();
    saved = {
      epoch,
      actorId: actor.id,
      practiceId: bootstrap.practiceId,
      expiresAt,
      receivedAt: now(),
      snapshot: copy(c),
      actions: copy([...actions.values()]),
      revision: c.data.revision,
    };
    serial++;
    return { expiresAt, revision: saved.revision, serial };
  }
  function get(screen, { epoch, actorId, practiceId } = {}) {
    if (!saved || now() >= saved.expiresAt) {
      clear();
      return null;
    }
    if (
      saved.epoch !== epoch ||
      saved.actorId !== actorId ||
      saved.practiceId !== practiceId ||
      !screens.includes(screen)
    )
      return null;
    const c = saved.snapshot;
    return {
      workspace: {
        contractVersion: 1,
        environment: c.environment,
        authorizedPracticeChoices: c.authorizedPracticeChoices,
        navigation: c.navigation,
        screen: c.profiles[screen].screen,
        data: c.data,
        actions: saved.actions,
      },
      fresh: now() - saved.receivedAt < freshForMs,
      expiresAt: saved.expiresAt,
      revision: saved.revision,
      serial,
    };
  }
  return {
    install,
    get,
    clear,
    get serial() {
      return serial;
    },
  };
}
