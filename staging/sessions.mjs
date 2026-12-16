import { bounded, budgets } from "./bounded.mjs";
import { AdapterError } from "./config.mjs";
export const sessionCookie = "__Host-portal_session";
export function accessToken(request) {
  const bearer = request.headers.get("authorization");
  if (bearer)
    return /^Bearer [A-Za-z0-9_.-]{20,12000}$/.test(bearer)
      ? bearer.slice(7)
      : "";
  const entries = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((x) => x.trim())
    .filter((x) => x.startsWith(sessionCookie + "="));
  if (entries.length !== 1) return "";
  const token = entries[0].slice(sessionCookie.length + 1);
  return /^[A-Za-z0-9_.-]{20,12000}$/.test(token) ? token : "";
}
export function cookieIdentity(boundary) {
  return (request) => {
    const headers = new Headers(request.headers),
      token = accessToken(request);
    if (token && !headers.has("authorization"))
      headers.set("authorization", `Bearer ${token}`);
    return boundary(
      new Request(request.url, { headers, signal: request.signal }),
    );
  };
}
const cookie = (token, seconds) =>
  `${sessionCookie}=${token}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`;
export function createSessions({
  config,
  provider,
  identity,
  store,
  now = () => Date.now(),
  deadlines,
}) {
  const limits = budgets(deadlines);
  return {
    configured:
      typeof provider.signIn === "function" &&
      typeof provider.signOut === "function",
    async signIn(request, input) {
      if (typeof provider.signIn !== "function")
        throw new AdapterError("AUTH_SIGN_IN_UNCONFIGURED");
      if (
        typeof input?.email !== "string" ||
        input.email.length > 320 ||
        !input.email.includes("@") ||
        typeof input.password !== "string" ||
        input.password.length < 1 ||
        input.password.length > 512
      )
        throw new AdapterError("SIGN_IN_DETAILS_REQUIRED", 400);
      const result = await bounded(
        (signal) =>
          provider.signIn({
            email: input.email,
            password: input.password,
            signal,
          }),
        {
          milliseconds: limits.auth,
          code: "AUTH_SIGN_IN_TIMEOUT",
          signal: request.signal,
        },
      );
      if (typeof result?.accessToken !== "string")
        throw new AdapterError("SIGN_IN_FAILED", 401);
      const principal = await identity(
        new Request(config.origin, {
          headers: { authorization: `Bearer ${result.accessToken}` },
          signal: request.signal,
        }),
      );
      // Resolve the initial workspace only after the token passes the shared identity checks.
      const current = await store.read(principal, { kind: "bootstrap" });
      const seconds = Math.floor((principal.sessionExpiresAt - now()) / 1000);
      if (!Number.isSafeInteger(seconds) || seconds <= 0)
        throw new AdapterError("INVALID_SESSION", 401);
      return {
        body: { ok: true, ...current },
        cookie: cookie(result.accessToken, seconds),
      };
    },
    async signOut(request) {
      const clear = cookie("", 0);
      if (typeof provider.signOut !== "function")
        return {
          body: {
            ok: false,
            code: "AUTH_SIGN_OUT_UNCONFIGURED",
            localSessionCleared: true,
            revocationConfirmed: false,
          },
          cookie: clear,
          status: 503,
        };
      try {
        const principal = await identity(request);
        const result = await bounded(
          (signal) =>
            provider.signOut({
              token: accessToken(request),
              subject: principal.subject,
              sessionId: principal.sessionId,
              signal,
            }),
          {
            milliseconds: limits.auth,
            code: "AUTH_SIGN_OUT_TIMEOUT",
            signal: request.signal,
          },
        );
        return {
          body: {
            ok: result?.revoked === true,
            localSessionCleared: true,
            revocationConfirmed: result?.revoked === true,
          },
          cookie: clear,
          status: result?.revoked === true ? 200 : 503,
        };
      } catch {
        return {
          body: {
            ok: false,
            localSessionCleared: true,
            revocationConfirmed: false,
          },
          cookie: clear,
          status: 503,
        };
      }
    },
  };
}
