import { AdapterError } from "./config.mjs";

/** Bound injected provider I/O. A late result can never resume the caller after
 * timeout/cancellation. Providers must honor the supplied AbortSignal when able.
 * This is not an automatic retry or proof that a remote side effect was undone.
 */
export async function bounded(
  run,
  { milliseconds = 2000, code = "PROVIDER_UNAVAILABLE", signal } = {},
) {
  if (
    !Number.isSafeInteger(milliseconds) ||
    milliseconds < 1 ||
    milliseconds > 10000
  )
    throw new AdapterError("INVALID_PROVIDER_DEADLINE");
  if (signal?.aborted) throw new AdapterError("OPERATION_CANCELLED");
  const controller = new AbortController();
  let timer, abort;
  const stopped = new Promise((_, reject) => {
    const stop = (reason) => {
      controller.abort();
      reject(new AdapterError(reason));
    };
    abort = () => stop("OPERATION_CANCELLED");
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(() => stop(code), milliseconds);
  });
  try {
    return await Promise.race([
      Promise.resolve().then(() => {
        if (controller.signal.aborted)
          throw new AdapterError("OPERATION_CANCELLED");
        return run(controller.signal);
      }),
      stopped,
    ]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export const defaults = Object.freeze({
  connect: 2000,
  query: 6000,
  rollback: 1000,
  auth: 2000,
  storage: 3000,
});
export function budgets(overrides = {}) {
  const values = { ...defaults, ...overrides };
  if (
    Object.keys(values).some((k) => !Object.hasOwn(defaults, k)) ||
    Object.values(values).some(
      (v) => !Number.isSafeInteger(v) || v < 1 || v > 10000,
    )
  )
    throw new AdapterError("INVALID_PROVIDER_DEADLINE");
  return Object.freeze(values);
}
