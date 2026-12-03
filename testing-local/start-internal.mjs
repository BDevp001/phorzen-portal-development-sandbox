// EXCLUDED from deployment. Local client/internal portal entry point: creates a
// synthetic-only server, local PostgreSQL adapters, and the shared API deployment.
import { resolve } from "node:path";
import process from "node:process";
import localDbConfig from "../local-db.config.json" with { type: "json" };
const envFile =
  process.env.PHORZEN_ENV_FILE ??
  (process.env.LOCALAPPDATA
    ? resolve(process.env.LOCALAPPDATA, localDbConfig.appDataEnvFile)
    : undefined);
// The root config points to the credentials stored outside this checkout.
if (envFile) {
  try {
    process.loadEnvFile(envFile);
  } catch (error) {
    if (error.code !== "ENOENT")
      throw new Error("LOCAL_DATABASE_ENV_FILE_INVALID");
  }
}
const { installNoOutboundGuard } = await import("../server/network-guard.mjs");
installNoOutboundGuard();
const { createLocalDatabase } = await import("../server/local-database.mjs");
const { createLocalUploadStore } = await import(
  "../server/local-upload-store.mjs"
);
import { createFixtureApp } from "./fixture-app.mjs";
const args = process.argv.slice(2);
if (!args.includes("--synthetic-only"))
  throw Error("SYNTHETIC_PREVIEW_FLAG_REQUIRED");
const portArg = args.find((arg) => arg.startsWith("--port=")),
  port = portArg ? Number(portArg.slice("--port=".length)) : 58579;
if (args.some((arg) => arg !== "--synthetic-only" && arg !== portArg))
  throw Error("INVALID_SYNTHETIC_PREVIEW_OPTION");
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error("INVALID_LOCAL_PORT");
const database = createLocalDatabase();
let databaseStatus;
const uploadStore = createLocalUploadStore();
// Fail before opening the HTTP listener if the local database is unavailable.
try {
  databaseStatus = await database.verify();
} catch {
  await database.close();
  throw new Error("LOCAL_DATABASE_CONNECTION_FAILED");
}
let app;
try {
  app = await createFixtureApp({ port, database, uploadStore });
} catch (error) {
  await database.close();
  if (error?.code === "EADDRINUSE")
    throw new Error(
      `Phorzen portal is already running at http://127.0.0.1:${port}. Open or refresh that URL; this command did not start another copy. If the portal is not open there, close the other process using port ${port} and run npm run dev again.`,
    );
  throw error;
}
process.stdout.write(`Portal: ${app.origin}\n`);
process.stdout.write("Sign in with your account credentials.\n");
process.stdout.write("Server ready. Stop with Ctrl+C.\n");
let closing = false;
const close = async () => {
  if (closing) return;
  closing = true;
  await app.close();
};
process.once("SIGINT", () =>
  close()
    .then(() => database.close())
    .then(() => process.exit(0)),
);
process.once("SIGTERM", () =>
  close()
    .then(() => database.close())
    .then(() => process.exit(0)),
);
