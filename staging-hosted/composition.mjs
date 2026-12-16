// Hosted dependency composition for the Vercel entry point: auth/session,
// PostgreSQL domain store, Supabase REST data adapters, and private storage.
import { validateConfig, AdapterError } from "../staging/config.mjs";
import { createDeployment } from "../staging/deployment.mjs";
import { createPgProvider, databaseTarget } from "./pg-provider.mjs";
import { createSessionLookup } from "./session-lookup.mjs";
import { createSupabaseAuth } from "./auth-provider.mjs";
import { createSupabaseObjects } from "./object-provider.mjs";
import { createUploadBroker } from "./upload-broker.mjs";
import { createSupabaseClientData } from "./client-data.mjs";
import { createSupabaseStaffData } from "./staff-data.mjs";
export async function createHostedComposition({
  input,
  verifiedTargets,
  readSetting,
  makePool = createPgProvider,
  fetchImpl,
  clock,
  deadlines,
}) {
  const config = validateConfig(input, verifiedTargets);
  if (
    config.projectRef !== databaseTarget.projectRef ||
    config.vercelProjectId !== databaseTarget.vercelProjectId ||
    config.environmentId !== databaseTarget.environmentId
  )
    throw new AdapterError("UNVERIFIED_HOSTED_TARGET");
  if (typeof readSetting !== "function")
    throw new AdapterError("SERVER_CONFIGURATION_REQUIRED");
  let databaseUrl, publishableKey, serverKey, standardDocuments;
  try {
    if (readSetting("NODE_TLS_REJECT_UNAUTHORIZED") === "0")
      throw new AdapterError("INSECURE_TLS_CONFIGURATION");
    databaseUrl = readSetting("PORTAL_DATABASE_URL");
    publishableKey = readSetting("PORTAL_SUPABASE_PUBLISHABLE_KEY");
    serverKey = readSetting("PORTAL_SUPABASE_SERVER_SECRET");
    standardDocuments = readSetting("PORTAL_STANDARD_DOCUMENT_UPLOADS") === "1";
  } catch (e) {
    if (e instanceof AdapterError) throw e;
    throw new AdapterError("HOSTED_PROVIDER_CONFIGURATION_MISSING");
  }
  if (!databaseUrl || !publishableKey || !serverKey)
    throw new AdapterError("HOSTED_PROVIDER_CONFIGURATION_MISSING");
  let dataPool, authPool;
  try {
    dataPool = makePool({
      connectionString: databaseUrl,
      target: databaseTarget,
      poolSize: 3,
      deadlines,
    });
    authPool = makePool({
      connectionString: databaseUrl,
      target: databaseTarget,
      poolSize: 1,
      deadlines,
    });
    const sessionLookup = createSessionLookup({ pool: authPool, deadlines }),
      auth = createSupabaseAuth({
        projectRef: config.projectRef,
        publishableKey,
        sessionLookup,
        fetchImpl,
        milliseconds: deadlines?.auth,
      }),
      objects = createSupabaseObjects({
        projectRef: config.projectRef,
        serverKey,
        fetchImpl,
        milliseconds: deadlines?.storage,
      }),
      clientData = createSupabaseClientData({
        objects,
        pool: dataPool,
        standardDocuments,
        publishableKey,
        fetchImpl,
        milliseconds: deadlines?.data,
      }),
      staffData = createSupabaseStaffData({
        publishableKey,
        objects,
        fetchImpl,
        milliseconds: deadlines?.data,
      });
    const deployed = await createDeployment({
      input,
      verifiedTargets,
      clock,
      deadlines,
      sessionMaxAgeSeconds: 15 * 60,
      providers: {
        postgres: async () => dataPool,
        auth: async () => auth,
        storage: async () => objects,
        clientData: async () => clientData,
        staffData: async () => staffData,
        uploadBroker: (options) => createUploadBroker(options),
      },
    });
    return {
      ...deployed,
      close: async () => {
        await Promise.allSettled([dataPool.close(), authPool.close()]);
      },
    };
  } catch (error) {
    await Promise.allSettled([dataPool?.close(), authPool?.close()]);
    if (error instanceof AdapterError) throw error;
    throw new AdapterError("HOSTED_COMPOSITION_UNAVAILABLE");
  }
}
