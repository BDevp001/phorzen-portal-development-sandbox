import { AdapterError, validateConfig } from "../staging/config.mjs";
import { unavailable } from "../staging/handler.mjs";
import { databaseTarget } from "./pg-provider.mjs";
import { serviceOrigin } from "./http.mjs";
import { createHostedComposition } from "./composition.mjs";
const startupDiagnosticCodes = new Set([
  "DATABASE_CONFIGURATION_INVALID",
  "HOSTED_PROVIDER_CONFIGURATION_MISSING",
  "INSECURE_TLS_CONFIGURATION",
  "PUBLISHABLE_AUTH_KEY_REQUIRED",
  "SERVER_ONLY_STORAGE_KEY_REQUIRED",
]);

export function createHostedRuntime({
  target,
  readSetting,
  compose = createHostedComposition,
}) {
  if (
    !target ||
    ["projectRef", "vercelProjectId", "environmentId"].some(
      (k) => target[k] !== databaseTarget[k],
    )
  )
    throw new AdapterError("PROTECTED_OR_UNVERIFIED_RUNTIME_TARGET");
  if (target.enabled !== true)
    return { fetch: async () => unavailable(), close: async () => {} };
  if (
    !target.verificationReference ||
    !target.cloudApprovalReference ||
    !target.reviewReference ||
    target.vercelAuthenticationVerified !== true
  )
    throw new AdapterError("VERIFIED_RUNTIME_ATTESTATION_REQUIRED");
  const input = {
    mode: "staging",
    dataClass: "synthetic",
    delivery: "simulation",
    projectRef: target.projectRef,
    vercelProjectId: target.vercelProjectId,
    environmentId: target.environmentId,
    origin: target.origin,
    supabaseOrigin: serviceOrigin,
    issuer: serviceOrigin + "/auth/v1",
    audience: "authenticated",
    ...Object.fromEntries(
      [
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
      ].map((k) => [k, false]),
    ),
  };
  const verifiedTargets = [{ ...target, verified: true }];
  validateConfig(input, verifiedTargets);
  let boot;
  return {
    async fetch(request) {
      if (new URL(request.url).origin !== input.origin)
        return new Response(
          JSON.stringify({
            ok: false,
            confirmed: false,
            code: "ORIGIN_MISMATCH",
          }),
          {
            status: 403,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
            },
          },
        );
      const started = (boot ??= Promise.resolve().then(() =>
        compose({ input, verifiedTargets, readSetting }),
      ));
      let app;
      try {
        app = await started;
      } catch (error) {
        if (boot === started) {
          boot = null;
          const code =
            error instanceof AdapterError && startupDiagnosticCodes.has(error.code)
              ? error.code
              : "HOSTED_COMPOSITION_UNAVAILABLE";
          console.warn("Hosted startup failed", code);
        }
        return unavailable();
      }
      try {
        return await app.fetch(request);
      } catch {
        return unavailable();
      }
    },
    async close() {
      try {
        await (await boot)?.close();
      } catch {}
    },
  };
}
