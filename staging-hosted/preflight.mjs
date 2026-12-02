import { createPgProvider, databaseTarget } from "./pg-provider.mjs";
// Read only the named server variable inside a deployed caller. No environment
// value, exception text, credential or connection string enters the response.
export function databasePreflight({
  readSetting,
  vercelProjectId,
  makeProvider = createPgProvider,
}) {
  return async () => {
    if (vercelProjectId !== databaseTarget.vercelProjectId)
      return {
        ready: false,
        productionReady: false,
        code: "WRONG_VERCEL_PROJECT",
      };
    let provider;
    try {
      const url = readSetting("PORTAL_DATABASE_URL");
      if (!url)
        return {
          ready: false,
          productionReady: false,
          code: "DATABASE_VARIABLE_MISSING",
        };
      provider = makeProvider({
        connectionString: url,
        target: databaseTarget,
      });
      return await provider.probe();
    } catch {
      return {
        ready: false,
        productionReady: false,
        code: "DATABASE_CONFIGURATION_INVALID",
      };
    } finally {
      if (provider)
        try {
          await provider.close();
        } catch {}
    }
  };
}
