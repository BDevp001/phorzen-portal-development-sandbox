import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { buildReleaseArtifact } from "../staging/release-artifact.mjs";
const root = fileURLToPath(new URL("..", import.meta.url));
if (process.argv.length !== 4)
  throw Error(
    "Supply exactly a reviewed nonsecret attestation JSON and NEW external artifact directory",
  );
const git = (...args) =>
  execFileSync("git", ["--no-optional-locks", "-C", root, ...args], {
    encoding: "utf8",
  }).trim();
if (git("status", "--porcelain"))
  throw Error("COMMIT_RELEASE_SOURCE_BEFORE_PACKAGING");
const sourceCommit = git("rev-parse", "HEAD"),
  attestation = JSON.parse(readFileSync(resolve(process.argv[2]), "utf8"));
execFileSync(process.execPath, ["tools/typescript/bin/tsc"], {
  cwd: root,
  encoding: "utf8",
});
const manifest = buildReleaseArtifact({
  sourceRoot: root,
  destination: resolve(process.argv[3]),
  sourceCommit,
  attestation,
});
console.log(
  JSON.stringify({
    sourceCommit,
    artifact: resolve(process.argv[3]),
    files: Object.keys(manifest.sha256).length,
    stage: manifest.activation.stage,
    readyForPortalUse: false,
    hostedValidationPending: true,
    credentialsIncluded: false,
    cloudActions: 0,
  }),
);
