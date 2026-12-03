import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { buildArtifact, verifyArtifact } from "../staging/package-artifact.mjs";
const root = fileURLToPath(new URL("..", import.meta.url));
const destination = process.argv[2];
if (!destination || process.argv.length !== 3)
  throw Error("Supply exactly one NEW external artifact directory");
const git = (...args) =>
  execFileSync("git", ["--no-optional-locks", "-C", root, ...args], {
    encoding: "utf8",
  }).trim();
if (
  git(
    "ls-files",
    "--others",
    "--exclude-standard",
    "api",
    "staging",
    "staging-hosted",
    "src",
    "web",
    "package.json",
    "package-lock.json",
  )
)
  throw Error("COMMIT_RUNTIME_CHANGES_BEFORE_PACKAGING");
if (
  git(
    "diff",
    "--name-only",
    "HEAD",
    "--",
    "api",
    "staging",
    "staging-hosted",
    "src",
    "web",
    "package.json",
    "package-lock.json",
  )
)
  throw Error("COMMIT_RUNTIME_CHANGES_BEFORE_PACKAGING");
const sourceCommit = git("rev-parse", "HEAD");
const built = execFileSync(process.execPath, ["tools/typescript/bin/tsc"], {
  cwd: root,
  encoding: "utf8",
});
mkdirSync(dirname(resolve(destination)), { recursive: true });
const manifest = buildArtifact({
  sourceRoot: root,
  destination: resolve(destination),
  sourceCommit,
});
verifyArtifact(resolve(destination));
process.stdout.write(
  JSON.stringify({
    artifact: resolve(destination),
    sourceCommit,
    files: Object.keys(manifest.sha256).length,
    readyForPortalUse: false,
    providersInstalled: false,
    cloudActions: 0,
  }) + "\n",
);
