import { validateConfig } from "./config.mjs";
import { createIdentityBoundary } from "./identity.mjs";
import { PostgresStore } from "./postgres-store.mjs";
import { PrivateStorage } from "./private-storage.mjs";
import { createHandler, unavailable } from "./handler.mjs";
import { cookieIdentity, createSessions } from "./sessions.mjs";
import { createHealth } from "./health.mjs";

/** Factories are invoked only AFTER protected-target/allowlist/effect validation.
 * Production composition must supply reviewed real providers. This module has no
 * environment/credentials reads, SDK import, synthetic default or network client.
 */
export async function createDeployment({
  input,
  verifiedTargets,
  providers,
  clock,
  deadlines,
  sessionMaxAgeSeconds,
}) {
  const config = validateConfig(input, verifiedTargets);
  if (
    !providers ||
    !["postgres", "auth", "storage"].every(
      (k) => typeof providers[k] === "function",
    )
  )
    throw new Error("STAGING_PROVIDERS_REQUIRED");
  const pool = await providers.postgres(config),
    auth = await providers.auth(config);
  let objects = await providers.storage(config);
  const store = new PostgresStore({ config, pool, clock, deadlines });
  const uploadBroker = providers.uploadBroker
    ? await providers.uploadBroker({ config, store, objects, clock, deadlines })
    : null;
  if (uploadBroker) objects = uploadBroker.storage;
  const identity = cookieIdentity(
    createIdentityBoundary({
      config,
      provider: auth,
      sessionMaxAgeSeconds,
      deadlines,
      ...(clock ? { now: () => Date.parse(clock.now()) } : {}),
    }),
  );
  const storage = new PrivateStorage({
    config,
    store,
    provider: objects,
    deadlines,
  });
  const clientData = providers.clientData
    ? await providers.clientData(config)
    : null;
  const staffData = providers.staffData
    ? await providers.staffData(config)
    : null;
  const sessions = createSessions({
      config,
      provider: auth,
      identity,
      store,
      ...(clock ? { now: () => Date.parse(clock.now()) } : {}),
      deadlines,
    }),
    health = createHealth({
      config,
      pool,
      auth,
      objects,
      deadlines,
      clientData,
    });
  return {
    fetch: createHandler({
      config,
      identity,
      store,
      storage,
      sessions,
      health,
      uploadBroker,
      clientData,
      staffData,
    }),
    store,
    storage,
    ...(uploadBroker ? { uploadBroker } : {}),
    ...(clientData ? { clientData } : {}),
    ...(staffData ? { staffData } : {}),
  };
}
// The checked-in entrypoint stays unavailable until an approved composition is
// installed in a separate reviewed release. A request cannot install providers.
export default { fetch: unavailable };
