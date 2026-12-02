const keys = [
  "id",
  "type",
  "sourceEventId",
  "practiceId",
  "requirementId",
  "versionId",
  "occurredAt",
  "recordedAt",
  "label",
  "currentDisposition",
  "currentlyApproved",
];
const id = (value) => typeof value === "string" && value.length > 0;
const record = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const fail = (message) => {
  throw new Error(message);
};
/** Local presentation observer only. It never acknowledges a domain command,
 * writes business state, creates staff credit or sends a notification. */
export function createDocumentFeedbackObserver({
  actorId,
  practiceId,
  contractVersion = 1,
  readPage,
  handle,
  storage,
  isCurrent = () => true,
}) {
  if (
    !id(actorId) ||
    !id(practiceId) ||
    contractVersion !== 1 ||
    typeof readPage !== "function" ||
    typeof handle !== "function"
  )
    fail("Unsupported feedback observer context.");
  const storageKey = `phorzen-local-document-feedback:${JSON.stringify([contractVersion, actorId, practiceId])}`;
  let cursor = null,
    seen = new Set(),
    hydrated = false,
    disposed = false,
    inflight;
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) ?? "null");
    if (
      record(saved) &&
      saved.contractVersion === 1 &&
      saved.actorId === actorId &&
      saved.practiceId === practiceId &&
      (saved.cursor === null || id(saved.cursor)) &&
      Array.isArray(saved.seen) &&
      saved.seen.length <= 256 &&
      saved.seen.every(id)
    ) {
      cursor = saved.cursor;
      seen = new Set(saved.seen);
    }
  } catch {}
  const current = () => !disposed && isCurrent();
  function validate(page, after) {
    if (
      !record(page) ||
      page.contractVersion !== 1 ||
      page.mode !== "synthetic-local-only" ||
      page.practiceId !== practiceId ||
      page.delivery !== "none" ||
      page.creditSource !== false ||
      !Array.isArray(page.events) ||
      page.events.length > 100 ||
      typeof page.hasMore !== "boolean" ||
      !(page.nextCursor === null || id(page.nextCursor))
    )
      fail("Feedback page could not be confirmed.");
    const pageIds = new Set();
    for (const e of page.events) {
      if (
        !record(e) ||
        Object.keys(e).length !== keys.length ||
        !keys.every((k) => Object.hasOwn(e, k)) ||
        !keys
          .filter((k) => !["currentlyApproved"].includes(k))
          .every((k) => typeof e[k] === "string") ||
        !["DocumentReceived", "StaffDocumentApproved"].includes(e.type) ||
        e.id !== e.sourceEventId ||
        !id(e.id) ||
        !id(e.versionId) ||
        !id(e.requirementId) ||
        e.practiceId !== practiceId ||
        !["pending", "approved", "returned", "void"].includes(
          e.currentDisposition,
        ) ||
        typeof e.currentlyApproved !== "boolean" ||
        pageIds.has(e.id)
      )
        fail("Feedback event could not be confirmed.");
      if (
        e.label !==
          (e.type === "DocumentReceived"
            ? "Document received"
            : "Document approved by the team") ||
        !Number.isFinite(Date.parse(e.occurredAt)) ||
        !Number.isFinite(Date.parse(e.recordedAt))
      )
        fail("Feedback provenance could not be confirmed.");
      pageIds.add(e.id);
    }
    if (
      page.nextCursor !== (page.events.at(-1)?.id ?? after) ||
      (page.hasMore && (!page.events.length || page.nextCursor === after))
    )
      fail("Feedback cursor could not be confirmed.");
  }
  function save(next) {
    const bounded = [...seen].slice(-256);
    // Persist only opaque IDs and scope. Drafts, evidence, text and actor details
    // never enter this store. Cursor advances only after handling the whole page.
    storage?.setItem(
      storageKey,
      JSON.stringify({
        contractVersion,
        actorId,
        practiceId,
        cursor: next,
        seen: bounded,
      }),
    );
    cursor = next;
    seen = new Set(bounded);
  }
  async function run() {
    let suppress = !hydrated,
      resynchronized = false,
      handled = 0;
    for (let pageNumber = 0; pageNumber < 200; pageNumber++) {
      if (!current()) return { state: "cancelled", handled };
      let page;
      try {
        page = await readPage({
          actorId,
          practiceId,
          ...(cursor !== null ? { after: cursor } : {}),
        });
      } catch (error) {
        if (error?.code === "STALE_FEEDBACK_CURSOR" && !resynchronized) {
          cursor = null;
          hydrated = false;
          suppress = true;
          resynchronized = true;
          continue;
        }
        throw error;
      }
      if (!current()) return { state: "cancelled", handled };
      validate(page, cursor);
      for (const event of page.events) {
        if (!current()) return { state: "cancelled", handled };
        if (!seen.has(event.sourceEventId) && !suppress) {
          // A historic approval may no longer be the current valid evidence gate.
          // Keep it in history without dispatching current-approval feedback.
          if (
            event.type !== "StaffDocumentApproved" ||
            event.currentlyApproved
          ) {
            await handle(Object.freeze({ ...event }));
            if (!current()) return { state: "cancelled", handled };
            handled++;
          }
        }
        seen.add(event.sourceEventId);
      }
      if (!current()) return { state: "cancelled", handled };
      save(page.nextCursor);
      if (!page.hasMore) {
        hydrated = true;
        return {
          state: resynchronized
            ? "resynchronized"
            : suppress
              ? "hydrated"
              : "live",
          handled,
          cursor,
        };
      }
    }
    fail("Feedback history exceeds the bounded local synchronization window.");
  }
  return {
    storageKey,
    dispose() {
      disposed = true;
    },
    synchronize() {
      if (!inflight)
        inflight = run().finally(() => {
          inflight = undefined;
        });
      return inflight;
    },
  };
}
