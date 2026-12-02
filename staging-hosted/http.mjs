import { AdapterError } from "../staging/config.mjs";
import { bounded } from "../staging/bounded.mjs";
import { databaseTarget } from "./pg-provider.mjs";
export const serviceOrigin = `${"https:"}//${databaseTarget.projectRef}.supabase.co`;
export function assertServiceTarget(projectRef) {
  if (projectRef !== databaseTarget.projectRef)
    throw new AdapterError("PROTECTED_OR_UNVERIFIED_SERVICE_TARGET");
}
export async function responseBytes(
  response,
  limit,
  { signal, milliseconds = 2000 } = {},
) {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  return bounded(
    async (abort) => {
      const cancel = () => {
        reader.cancel().catch(() => {});
      };
      abort.addEventListener("abort", cancel, { once: true });
      const chunks = [];
      let size = 0;
      try {
        while (true) {
          if (abort.aborted) throw new AdapterError("OPERATION_CANCELLED");
          const r = await reader.read();
          if (abort.aborted) throw new AdapterError("OPERATION_CANCELLED");
          if (r.done) break;
          size += r.value.byteLength;
          if (size > limit) {
            cancel();
            throw new AdapterError("PROVIDER_RESPONSE_TOO_LARGE");
          }
          chunks.push(r.value);
        }
        return new Uint8Array(Buffer.concat(chunks));
      } finally {
        abort.removeEventListener("abort", cancel);
        reader.releaseLock();
      }
    },
    { signal, milliseconds, code: "PROVIDER_BODY_TIMEOUT" },
  );
}
export function rejectResponse(response, code, status = 503) {
  response.body?.cancel().catch(() => {});
  throw new AdapterError(code, status);
}
export function serviceHttp({ key, fetchImpl = fetch, milliseconds = 2000 }) {
  return async (
    path,
    {
      method = "GET",
      token,
      body,
      contentType = "application/json",
      extraHeaders = {},
      signal,
    } = {},
  ) => {
    if (
      typeof path !== "string" ||
      !/^\/(?:auth|storage)\/v1\//.test(path) ||
      path.includes("\\") ||
      path.includes("..")
    )
      throw new AdapterError("INVALID_PROVIDER_PATH");
    const url = new URL(path, serviceOrigin);
    if (
      !/^\/(?:auth|storage)\/v1\//.test(url.pathname) ||
      url.origin !== serviceOrigin ||
      url.username ||
      url.password ||
      url.hash
    )
      throw new AdapterError("INVALID_PROVIDER_PATH");
    if (
      Object.keys(extraHeaders).some((k) =>
        ["apikey", "authorization"].includes(k.toLowerCase()),
      )
    )
      throw new AdapterError("INVALID_PROVIDER_HEADERS");
    try {
      return await bounded(
        (abort) =>
          fetchImpl(url.href, {
            method,
            headers: {
              apikey: key,
              Accept: "application/json",
              ...(body !== undefined ? { "Content-Type": contentType } : {}),
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              ...extraHeaders,
            },
            ...(body !== undefined ? { body } : {}),
            redirect: "error",
            cache: "no-store",
            signal: abort,
          }),
        { milliseconds, signal, code: "PROVIDER_HTTP_TIMEOUT" },
      );
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      throw new AdapterError("PROVIDER_HTTP_UNAVAILABLE");
    }
  };
}
export async function responseJson(response, options) {
  const bytes = await responseBytes(response, 65536, options);
  try {
    return JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    throw new AdapterError("INVALID_PROVIDER_RESPONSE");
  }
}
