import { createPublicKey } from "node:crypto";
import { bounded } from "../staging/bounded.mjs";
import { AdapterError } from "../staging/config.mjs";
import { databaseTarget } from "./pg-provider.mjs";
import {
  assertServiceTarget,
  serviceOrigin,
  serviceHttp,
  responseJson,
  rejectResponse,
} from "./http.mjs";
const uuid = (x) =>
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
    x ?? "",
  );
const fail = (code, status = 503) => {
  throw new AdapterError(code, status);
};
export const syntheticAuthEmails = Object.freeze([
  "client@synthetic.invalid",
  "portal-v2-maya@synthetic.invalid",
  "portal-v2-noah@synthetic.invalid",
  "portal-v2-admin@synthetic.invalid",
  "jules@synthetic.invalid",
  "clinic1@synthetic.invalid",
]);
export function createSupabaseAuth({
  projectRef,
  publishableKey,
  sessionLookup,
  accountMode = "synthetic",
  fetchImpl,
  milliseconds,
}) {
  assertServiceTarget(projectRef);
  if (!/^sb_publishable_[A-Za-z0-9_-]{8,200}$/.test(publishableKey ?? ""))
    fail("PUBLISHABLE_AUTH_KEY_REQUIRED");
  if (typeof sessionLookup !== "function")
    fail("AUTHORITATIVE_SESSION_LOOKUP_REQUIRED");
  const http = serviceHttp({ key: publishableKey, fetchImpl, milliseconds });
  const active = async ({
    subject,
    sessionId,
    issuer,
    signal,
    databaseClient,
  }) => {
    if (
      issuer !== serviceOrigin + "/auth/v1" ||
      !uuid(subject) ||
      !uuid(sessionId)
    )
      return false;
    try {
      return (
        (await bounded(
          (abort) =>
            sessionLookup({
              subject,
              sessionId,
              signal: abort,
              databaseClient,
            }),
          {
            signal,
            milliseconds: milliseconds ?? 2000,
            code: "SESSION_LOOKUP_TIMEOUT",
          },
        )) === true
      );
    } catch {
      fail("AUTHORITATIVE_SESSION_UNAVAILABLE");
    }
  };
  const provider = {
    kind: "auth",
    projectRef: databaseTarget.projectRef,
    async keys({ signal } = {}) {
      const response = await http("/auth/v1/.well-known/jwks.json", { signal });
      if (response.status !== 200)
        rejectResponse(response, "AUTH_KEYS_UNAVAILABLE");
      const body = await responseJson(response, { signal, milliseconds });
      if (
        !Array.isArray(body.keys) ||
        body.keys.length < 1 ||
        body.keys.length > 20 ||
        body.keys.some(
          (k) =>
            !k ||
            typeof k.kid !== "string" ||
            k.d ||
            k.k ||
            (k.use && k.use !== "sig") ||
            !["RSA", "EC"].includes(k.kty) ||
            (k.kty === "EC" &&
              (k.crv !== "P-256" || (k.alg && k.alg !== "ES256"))) ||
            (k.kty === "RSA" && k.alg && k.alg !== "RS256"),
        )
      )
        fail("ASYMMETRIC_AUTH_KEYS_REQUIRED");
      if (new Set(body.keys.map((k) => k.kid)).size !== body.keys.length)
        fail("ASYMMETRIC_AUTH_KEYS_REQUIRED");
      try {
        for (const key of body.keys) createPublicKey({ key, format: "jwk" });
      } catch {
        fail("ASYMMETRIC_AUTH_KEYS_REQUIRED");
      }
      return body.keys;
    },
    async signIn({ email, password, signal }) {
      if (
        typeof email !== "string" ||
        (accountMode !== "profiles" && !syntheticAuthEmails.includes(email)) ||
        typeof password !== "string" ||
        password.length < 1 ||
        password.length > 512
      )
        fail("SYNTHETIC_SIGN_IN_REQUIRED", 401);
      const response = await http("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: JSON.stringify({
          email: accountMode === "profiles" ? email.trim() : email,
          password,
        }),
        signal,
      });
      if (response.status !== 200)
        rejectResponse(response, "AUTH_SIGN_IN_REJECTED", 401);
      const result = await responseJson(response, { signal, milliseconds });
      if (
        !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(
          result.access_token ?? "",
        ) ||
        result.access_token.length > 12000 ||
        result.token_type?.toLowerCase() !== "bearer"
      )
        fail("INVALID_PROVIDER_SESSION", 401);
      // Signature/session/binding validation remains in the accepted identity layer.
      // Refresh tokens and user metadata are deliberately never returned or stored.
      return { accessToken: result.access_token };
    },
    async checkSession(input) {
      return {
        active: await active(input),
        subject: input.subject,
        sessionId: input.sessionId,
        issuer: input.issuer,
      };
    },
    async signOut({ token, subject, sessionId, signal }) {
      if (
        !uuid(subject) ||
        !uuid(sessionId) ||
        typeof token !== "string" ||
        !/^[A-Za-z0-9_.-]{20,12000}$/.test(token)
      )
        fail("INVALID_PROVIDER_SESSION", 401);
      const response = await http("/auth/v1/logout?scope=local", {
        method: "POST",
        token,
        signal,
      });
      if (response.status !== 204)
        rejectResponse(response, "AUTH_REVOCATION_UNCONFIRMED");
      const stillActive = await active({
        subject,
        sessionId,
        issuer: serviceOrigin + "/auth/v1",
        signal,
      });
      return { revoked: stillActive === false };
    },
    async probe({ signal } = {}) {
      try {
        await provider.keys({ signal });
        if (
          typeof sessionLookup.probe !== "function" ||
          (
            await bounded((abort) => sessionLookup.probe({ signal: abort }), {
              signal,
              milliseconds: milliseconds ?? 2000,
              code: "SESSION_LOOKUP_TIMEOUT",
            })
          )?.ready !== true
        )
          return {
            ready: false,
            code: "AUTHORITATIVE_SESSION_LOOKUP_UNVERIFIED",
            productionReady: false,
          };
        return {
          ready: true,
          productionReady: false,
          syntheticOnly: accountMode !== "profiles",
        };
      } catch {
        return {
          ready: false,
          code: "AUTH_PROVIDER_UNVERIFIED",
          productionReady: false,
        };
      }
    },
  };
  return provider;
}
