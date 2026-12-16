import { bounded, budgets } from "./bounded.mjs";
const databaseCodes = new Set([
  "DATABASE_CONTRACT_READY",
  "SYNTHETIC_SNAPSHOT_UNCONFIGURED",
  "DATABASE_AUTHENTICATION_REJECTED",
  "DATABASE_PERMISSION_DENIED",
  "DATABASE_TLS_REJECTED",
  "DATABASE_SENTINEL_MISMATCH",
  "DATABASE_PRIVILEGE_MISMATCH",
  "DATABASE_TLS_REQUIRED",
  "DATABASE_CONNECT_TIMEOUT",
  "DATABASE_PROBE_TIMEOUT",
  "DATABASE_PROBE_UNAVAILABLE",
  "DATABASE_DNS_UNAVAILABLE",
  "DATABASE_NETWORK_UNREACHABLE",
  "DATABASE_CONNECTION_REFUSED",
  "DATABASE_CONNECTION_RESET",
  "DATABASE_CONNECTION_REJECTED",
  "DATABASE_CONNECTION_CAPACITY",
  "DATABASE_SERVER_NOT_READY",
  "DATABASE_NAME_REJECTED",
  "DATABASE_SERVER_INTERNAL_REJECTION",
  "DATABASE_POOLER_IDENTITY_NOT_FOUND",
]);
const databaseSummary = (result) => ({
  connected: typeof result?.connected === "boolean" ? result.connected : null,
  foundationVerified:
    typeof result?.foundationVerified === "boolean"
      ? result.foundationVerified
      : null,
  code: databaseCodes.has(result?.code) ? result.code : null,
});
const scope = {
  verificationScope: "provider-readiness-only",
  loginVerification: "not-performed-by-health",
};
export const unconfiguredHealth = () => ({
  ok: false,
  ready: false,
  productionReady: false,
  mode: "synthetic-staging",
  dependencies: {
    database: "unconfigured",
    authentication: "unconfigured",
    storage: "unconfigured",
  },
  databaseValidation: databaseSummary(),
  ...scope,
  features: { syntheticTextUpload: false, realDocuments: false },
  code: "STAGING_PROVIDERS_NOT_INSTALLED",
});
export function createHealth({
  config,
  pool,
  auth,
  objects,
  deadlines,
  clientData,
}) {
  const limits = budgets(deadlines);
  return async () => {
    const dependencies = {};
    let databaseValidation = databaseSummary();
    await Promise.all(
      [
        ["database", pool],
        ["authentication", auth],
        ["storage", objects],
      ].map(async ([name, provider]) => {
        if (typeof provider.probe !== "function") {
          dependencies[name] = "not-verified";
          return;
        }
        try {
          const r = await bounded((signal) => provider.probe({ signal }), {
            milliseconds: limits.auth,
            code: "HEALTH_PROBE_TIMEOUT",
          });
          dependencies[name] = r?.ready === true ? "ready" : "unconfigured";
          if (name === "database") databaseValidation = databaseSummary(r);
        } catch {
          dependencies[name] = "unavailable";
          if (name === "database")
            databaseValidation = databaseSummary({
              code: "DATABASE_PROBE_UNAVAILABLE",
            });
        }
      }),
    );
    let clientDataReady = false;
    if (clientData && typeof clientData.probe === "function")
      try {
        clientDataReady =
          (
            await bounded((signal) => clientData.probe({ signal }), {
              milliseconds: limits.auth,
              code: "CLIENT_DATA_HEALTH_TIMEOUT",
            })
          )?.ready === true;
      } catch {}
    const ready =
      Object.values(dependencies).every((v) => v === "ready") &&
      typeof auth.signIn === "function" &&
      typeof auth.signOut === "function" &&
      typeof objects.read === "function" &&
      (!clientData || clientDataReady);
    return {
      ok: ready,
      ready,
      productionReady: false,
      mode: "synthetic-staging",
      providerMode: pool.diagnosticMode ?? "configured-provider",
      dependencies,
      databaseValidation,
      ...scope,
      features: {
        syntheticTextUpload: ready,
        realDocuments: false,
        clientData: clientDataReady,
        ...(clientDataReady && clientData.documentSizeLimit
          ? { documentSizeLimit: clientData.documentSizeLimit }
          : {}),
      },
      ...(clientDataReady
        ? { clientData: true, clientDataMode: clientData.kind ?? "configured" }
        : {}),
      delivery: "simulation",
      storageOrigin: config.supabaseOrigin,
    };
  };
}
