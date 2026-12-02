import { createHash } from "node:crypto";

export class AdapterError extends Error {
  constructor(code, status = 503) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
export const fail = (code, status) => {
  throw new AdapterError(code, status);
};
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
const liveRef = "eytylcxdpdurkiulwfsw";
const disabled = [
  "email",
  "authEmailSends",
  "sms",
  "push",
  "payments",
  "webhooks",
  "capi",
  "payerAutomation",
  "scheduledJobs",
  "automaticTicks",
  "taskDistribution",
  "productionConnections",
];

/** Server-owned, explicitly verified registry. Never derive this registry from a request/header. */
export function validateConfig(input, registry) {
  if (
    !input ||
    input.mode !== "staging" ||
    input.dataClass !== "synthetic" ||
    input.delivery !== "simulation"
  )
    fail("STAGING_CONFIGURATION_REQUIRED");
  if (
    input.projectRef === liveRef ||
    input.supabaseOrigin?.includes(liveRef) ||
    input.vercelProjectId === "prj_KoUnBIH6tijMnUkVkrGLuheuMKfS"
  )
    fail("PROTECTED_LIVE_TARGET");
  if (disabled.some((key) => input[key] !== false))
    fail("OUTBOUND_OR_AUTOMATIC_EFFECT_ENABLED");
  if (
    !/^[a-z0-9]{20}$/.test(input.projectRef ?? "") ||
    !/^[a-zA-Z0-9_-]{8,80}$/.test(input.environmentId ?? "")
  )
    fail("INVALID_TARGET_ID");
  const match = registry?.find(
    (row) =>
      row.verified === true &&
      row.projectRef === input.projectRef &&
      row.vercelProjectId === input.vercelProjectId &&
      row.environmentId === input.environmentId &&
      row.origin === input.origin,
  );
  if (!match || !match.verificationReference)
    fail("TARGET_NOT_IN_VERIFIED_ALLOWLIST");
  let origin, supabase;
  try {
    origin = new URL(input.origin);
    supabase = new URL(input.supabaseOrigin);
  } catch {
    fail("INVALID_TARGET_ORIGIN");
  }
  if (
    origin.protocol !== "https:" ||
    origin.origin !== input.origin ||
    origin.username ||
    origin.password
  )
    fail("INVALID_TARGET_ORIGIN");
  if (
    supabase.protocol !== "https:" ||
    supabase.hostname !== `${input.projectRef}.supabase.co` ||
    supabase.port ||
    supabase.username ||
    supabase.password ||
    supabase.pathname !== "/" ||
    supabase.search ||
    supabase.hash
  )
    fail("TARGET_ENDPOINT_MISMATCH");
  if (
    input.issuer !== `${supabase.origin}/auth/v1` ||
    input.audience !== "authenticated"
  )
    fail("AUTH_TARGET_MISMATCH");
  return Object.freeze({
    ...input,
    supabaseOrigin: supabase.origin,
    verificationReference: match.verificationReference,
  });
}

export function assertStagingTransport(config, transport, kind) {
  if (
    !transport ||
    transport.projectRef !== config.projectRef ||
    transport.kind !== kind
  )
    fail("TRANSPORT_TARGET_MISMATCH");
}
