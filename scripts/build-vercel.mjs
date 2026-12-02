import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildArtifact, verifyArtifact } from "../staging/package-artifact.mjs";

const root = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const sourceCommit = process.env.VERCEL_GIT_COMMIT_SHA ||
  execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const build = join(root, "build");
const output = join(build, "hosted-static");
if (realpathSync(build) !== build ||
    (existsSync(output) && realpathSync(output) !== output)) {
  throw new Error("HOSTED_OUTPUT_PATH_INVALID");
}

const temporary = mkdtempSync(join(realpathSync(tmpdir()), "phorzen-artifact-"));
const artifact = join(temporary, "package");
try {
  // Verify the hosted UI and API graph. Vercel bundles api/index.mjs separately.
  buildArtifact({ sourceRoot: root, destination: artifact, sourceCommit });
  verifyArtifact(artifact);
  rmSync(output, { recursive: true, force: true });
  cpSync(join(artifact, "static"), output, { recursive: true });
  console.log("Verified hosted portal assets and guarded API source.");
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
