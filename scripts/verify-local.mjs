import { access, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

if (Number(process.versions.node.split(".")[0]) < 22)
  throw new Error("Node.js 22 or newer is required.");
const files = [
  "testing-local/start-internal.mjs",
  "testing-local/fixture-app.mjs",
  "testing-local/runtime-fixture.mjs",
  "server/local-database.mjs",
  "server/local-staff-data.mjs",
  "server/local-upload-store.mjs",
  "staging/deployment.mjs",
  "web/portal.mjs",
  "web/internal-model.mjs",
  "web/internal-workspace.mjs",
  "web/internal-management-pages.mjs",
  "database/seed-clinic1.sql",
  "database/local-app-role.sql",
];
for (const file of files) await access(new URL(`../${file}`, import.meta.url));
const modules = files.filter((file) => file.endsWith(".mjs"));
for (const file of modules) {
  const result = spawnSync(process.execPath, ["--check", file], {
    encoding: "utf8",
  });
  if (result.status !== 0)
    throw new Error(`Syntax check failed for ${file}: ${result.stderr.trim()}`);
}
const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
if (
  packageJson.scripts.dev !==
  "node testing-local/start-internal.mjs --synthetic-only --port=58579"
)
  throw new Error(
    "Local synthetic dev entrypoint is not configured for the fixed local port.",
  );
process.stdout.write(
  "Local project structure and JavaScript syntax verified.\n",
);
