// Entry point for the older isolated local lifecycle/operations slices. The
// current client/internal portal preview starts at testing-local/start-internal.mjs.
import { installNoOutboundGuard } from "./network-guard.mjs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalDatabase } from "./local-database.mjs";

// Read the real local secret file from AppData, outside the repository.
const localEnvPath =
  process.env.PHORZEN_ENV_FILE ??
  (process.env.LOCALAPPDATA
    ? resolve(process.env.LOCALAPPDATA, "Phorzen", ".env")
    : undefined);
if (localEnvPath) {
  try {
    process.loadEnvFile(localEnvPath);
  } catch (error) {
    if (error.code !== "ENOENT")
      throw new Error("LOCAL_DATABASE_ENV_FILE_INVALID");
  }
}
installNoOutboundGuard();
const { createApp } = await import("./app.mjs");
if (process.env.HOST && process.env.HOST !== "127.0.0.1")
  throw new Error("Only 127.0.0.1 is permitted.");
if (process.env.NODE_ENV === "production")
  throw new Error("Local V2 cannot start as production.");
const slice = process.env.LOCAL_SLICE ?? "foundation";
if (
  ![
    "foundation",
    "lifecycle",
    "operations",
    "journeys",
    "portal",
    "document-feedback",
  ].includes(slice)
)
  throw new Error("Unknown local slice.");
const variant = process.env.LOCAL_FIXTURE_VARIANT ?? "";
if (
  variant !== "" &&
  !(
    slice === "lifecycle" &&
    ["lifecycle-remediation", "proof-task-remediation"].includes(variant)
  )
)
  throw new Error("Unknown isolated fixture variant.");
const port = Number(
  process.env.PORT ??
    (slice === "document-feedback"
      ? 4795
      : slice === "portal"
        ? 4796
        : slice === "journeys"
          ? 4792
          : slice === "operations"
            ? 4791
            : slice === "lifecycle"
              ? 4787
              : 4786),
);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("Invalid local port.");
const statePath = resolve(
  fileURLToPath(new URL("..", import.meta.url)),
  "data",
  slice === "document-feedback"
    ? "document-feedback-state.json"
    : slice === "portal"
      ? "portal-state.json"
      : slice === "journeys"
        ? "journeys-state.json"
        : slice === "operations"
          ? "operations-state.json"
          : variant === "proof-task-remediation"
            ? "proof-task-remediation-state.json"
            : variant === "lifecycle-remediation"
              ? "lifecycle-remediation-state.json"
              : slice === "lifecycle"
                ? "lifecycle-state.json"
                : "local-state.json",
);
const database = createLocalDatabase();
let databaseStatus;
try {
  databaseStatus = await database.verify();
} catch {
  await database.close();
  throw new Error("LOCAL_DATABASE_CONNECTION_FAILED");
}
const { server, store } = createApp({ slice, statePath, database });
server.once("close", () => database.close());
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close(() => process.exit(0)));
server.once("error", (error) => {
  store.close();
  database.close();
  process.stderr.write(`Local listener failed: ${error.code ?? "UNKNOWN"}\n`);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  const { port: boundPort } = server.address();
  process.stdout.write(
    `Phorzen V2 local workspace: http://127.0.0.1:${boundPort}\nPostgreSQL connected: ${databaseStatus.database} as ${databaseStatus.role}.\nExternal delivery and non-local network connections disabled.\n`,
  );
});
