import { createPublicKey, verify } from "node:crypto";
import { fail, assertStagingTransport } from "./config.mjs";
import { bounded, budgets } from "./bounded.mjs";

const decode = (value) => {
  if (!/^[A-Za-z0-9_-]+$/.test(value ?? "")) fail("INVALID_SESSION", 401);
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    fail("INVALID_SESSION", 401);
  }
};
/** Offline signature verification plus an obligatory authoritative session check.
 * JWKS/session provider is injected server-side; this module never fetches a URL from a token.
 */
export function createIdentityBoundary({
  config,
  provider,
  now = () => Date.now(),
  sessionMaxAgeSeconds = Infinity,
  deadlines,
}) {
  const limits = budgets(deadlines);
  assertStagingTransport(config, provider, "auth");
  if (
    typeof provider.keys !== "function" ||
    typeof provider.checkSession !== "function"
  )
    fail("AUTH_PROVIDER_UNCONFIGURED");
  return async (request) => {
    // Synthetic impersonation headers are not supported by this deployment boundary.
    if (
      ["x-actor-id", "x-user-id", "x-practice-id", "x-synthetic-identity"].some(
        (k) => request.headers.has(k),
      )
    )
      fail("SYNTHETIC_IDENTITY_DISABLED", 401);
    const header = request.headers.get("authorization") ?? "";
    if (!/^Bearer [A-Za-z0-9_.-]{20,12000}$/.test(header))
      fail("SESSION_REQUIRED", 401);
    const token = header.slice(7),
      parts = token.split(".");
    if (parts.length !== 3) fail("INVALID_SESSION", 401);
    const head = decode(parts[0]),
      claims = decode(parts[1]);
    if (
      !["RS256", "ES256"].includes(head.alg) ||
      typeof head.kid !== "string" ||
      head.kid.length > 160 ||
      head.crit ||
      head.jku ||
      head.jwk ||
      head.x5u
    )
      fail("INVALID_SESSION", 401);
    if (
      claims.iss !== config.issuer ||
      claims.aud !== config.audience ||
      claims.role !== "authenticated" ||
      claims.is_anonymous === true
    )
      fail("INVALID_SESSION", 401);
    const seconds = Math.floor(now() / 1000);
    if (
      !Number.isInteger(claims.exp) ||
      !Number.isInteger(claims.iat) ||
      claims.iat > seconds + 30 ||
      claims.exp <= claims.iat ||
      (claims.nbf !== undefined &&
        (!Number.isInteger(claims.nbf) || claims.nbf > seconds))
    )
      fail("INVALID_SESSION", 401);
    if (
      !/^[0-9a-f-]{36}$/i.test(claims.sub ?? "") ||
      !/^[0-9a-f-]{36}$/i.test(claims.session_id ?? "")
    )
      fail("INVALID_SESSION", 401);
    const expires = Math.min(claims.exp, claims.iat + sessionMaxAgeSeconds);
    if (expires <= seconds) fail("INVALID_SESSION", 401);
    const keys = await bounded((signal) => provider.keys({ signal }), {
      milliseconds: limits.auth,
      code: "AUTH_KEYS_TIMEOUT",
      signal: request.signal,
    });
    if (!Array.isArray(keys)) fail("AUTH_KEYS_UNAVAILABLE");
    const matches = keys.filter(
      (k) =>
        k.kid === head.kid &&
        (!k.alg || k.alg === head.alg) &&
        (!k.use || k.use === "sig"),
    );
    if (matches.length !== 1) fail("INVALID_SESSION", 401);
    const jwk = matches[0];
    if (
      (head.alg === "RS256" && jwk.kty !== "RSA") ||
      (head.alg === "ES256" && (jwk.kty !== "EC" || jwk.crv !== "P-256")) ||
      jwk.d ||
      jwk.k
    )
      fail("INVALID_SESSION", 401);
    let valid = false;
    try {
      valid = verify(
        "sha256",
        Buffer.from(`${parts[0]}.${parts[1]}`),
        {
          key: createPublicKey({ key: jwk, format: "jwk" }),
          ...(head.alg === "ES256" ? { dsaEncoding: "ieee-p1363" } : {}),
        },
        Buffer.from(parts[2], "base64url"),
      );
    } catch {}
    if (!valid) fail("INVALID_SESSION", 401);
    // JWT roles/metadata never select a domain actor, practice or privilege.
    const revalidateSession = async () => {
      if (expires <= Math.floor(now() / 1000)) fail("INVALID_SESSION", 401);
      const session = await bounded(
        (signal) =>
          provider.checkSession({
            token,
            subject: claims.sub,
            sessionId: claims.session_id,
            issuer: config.issuer,
            signal,
          }),
        {
          milliseconds: limits.auth,
          code: "AUTH_SESSION_TIMEOUT",
          signal: request.signal,
        },
      );
      if (
        session?.active !== true ||
        session.subject !== claims.sub ||
        session.sessionId !== claims.session_id ||
        session.issuer !== config.issuer
      )
        fail("SESSION_REVOKED", 401);
    };
    await revalidateSession();
    return Object.freeze({
      subject: claims.sub,
      sessionId: claims.session_id,
      issuer: config.issuer,
      revalidateSession,
      sessionExpiresAt: expires * 1000,
    });
  };
}
