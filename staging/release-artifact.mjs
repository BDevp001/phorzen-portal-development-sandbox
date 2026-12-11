import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import {
  buildArtifact,
  verifyArtifact,
  containsPackageSecret,
} from "./package-artifact.mjs";
import { createHostedRuntime } from "../staging-hosted/runtime.mjs";
import { databaseTarget } from "../staging-hosted/pg-provider.mjs";
// Set after the owner approves a reviewed release for the current TEST target.
const approvedCloudReference = null;
const fail = (code) => {
  throw Error(code);
};
const hash = (value) => createHash("sha256").update(value).digest("hex");
const reference = (value) =>
  typeof value === "string" &&
  value.trim() === value &&
  value.length > 0 &&
  value.length <= 500 &&
  /^[A-Za-z0-9 ._:/#@(),;+\-]+$/.test(value) &&
  /[A-Za-z0-9]/.test(value) &&
  !containsPackageSecret(value) &&
  !/(?:sb_secret_|sbp_|postgres(?:ql)?:)/i.test(value);
const targetModule = (target) =>
  "// Explicit protected synthetic release attestation; no request or environment can activate it.\nexport const verifiedRuntimeTarget=Object.freeze(" +
  JSON.stringify(target, null, 2) +
  ");\n";

/** Local, explicit protected-validation release. No metadata discovery, secret
 * access, provisioning, deployment, alias assignment or environment mutation.
 * The ordinary inactive-source package builder retains its existing guard.
 */
export function releaseTarget(attestation, sourceCommit) {
  if (
    !/^[a-f0-9]{40}$/.test(sourceCommit ?? "") ||
    attestation?.version !== 1 ||
    attestation.sourceCommit !== sourceCommit
  )
    fail("RELEASE_SOURCE_REVIEW_MISMATCH");
  if (containsPackageSecret(JSON.stringify(attestation)))
    fail("RELEASE_ATTESTATION_SECRET_SHAPE");
  if (
    !reference(approvedCloudReference) ||
    attestation.cloudApprovalReference !== approvedCloudReference ||
    !reference(attestation.codeReviewReference)
  )
    fail("RELEASE_APPROVAL_REQUIRED");
  const metadata = attestation.metadata;
  if (
    !metadata ||
    metadata.accountEmail !== "fahad@phorzen.com" ||
    metadata.teamSlug !== "phorzen-onboarding-sandbox" ||
    metadata.vercelAuthenticationVerified !== true ||
    !reference(metadata.verificationReference)
  )
    fail("RELEASE_METADATA_REQUIRED");
  if (
    ["projectRef", "vercelProjectId", "environmentId"].some(
      (k) => metadata[k] !== databaseTarget[k],
    )
  )
    fail("RELEASE_TARGET_MISMATCH");
  let origin;
  try {
    origin = new URL(metadata.origin);
  } catch {
    fail("RELEASE_ORIGIN_REQUIRED");
  }
  if (
    origin.protocol !== "https:" ||
    origin.origin !== metadata.origin ||
    origin.username ||
    origin.password ||
    origin.port ||
    !origin.hostname.endsWith(".vercel.app")
  )
    fail("RELEASE_ORIGIN_REQUIRED");
  const target = {
    enabled: true,
    projectRef: metadata.projectRef,
    vercelProjectId: metadata.vercelProjectId,
    environmentId: metadata.environmentId,
    origin: metadata.origin,
    verificationReference: metadata.verificationReference,
    cloudApprovalReference: attestation.cloudApprovalReference,
    reviewReference: attestation.codeReviewReference,
    vercelAuthenticationVerified: true,
  };
  // Validate through the accepted boundary without fetch, settings or providers.
  createHostedRuntime({
    target,
    readSetting() {
      fail("RELEASE_MUST_NOT_READ_SETTINGS");
    },
    compose() {
      fail("RELEASE_MUST_NOT_COMPOSE_PROVIDERS");
    },
  });
  return Object.freeze(target);
}

export function buildReleaseArtifact({
  sourceRoot,
  destination,
  sourceCommit,
  attestation,
}) {
  const target = releaseTarget(attestation, sourceCommit);
  const manifest = buildArtifact({ sourceRoot, destination, sourceCommit });
  const modulePath = "staging-hosted/verified-target.mjs",
    checkerPath = "scripts/check-artifact.mjs";
  if (!manifest.hostedCompositionCodeIncluded || !manifest.sha256[modulePath])
    fail("RELEASE_COMPOSITION_MISSING");
  const out = resolve(destination),
    activation = {
      stage: "protected-synthetic-validation",
      sourceCommit,
      target,
      hostedValidationPending: true,
    };
  const originalChecker = readFileSync(resolve(out, checkerPath), "utf8");
  if (
    !originalChecker.includes(
      "console.log('Verified guarded Node runtime source package; providers are not installed.');",
    )
  )
    fail("RELEASE_CHECKER_CONTRACT_MISMATCH");
  const files = {
    [modulePath]: targetModule(target),
    "README.txt":
      "Protected synthetic validation package. The guarded runtime is explicitly configured for the attested Testing/new Vercel target. Actual hosted readiness and workflows still require verification. No credentials, users, bindings, state, schedules or live delivery are included. Not production acceptance.\n",
    [checkerPath]: originalChecker.replace(
      "console.log('Verified guarded Node runtime source package; providers are not installed.');",
      "if(m.defaultCompositionConfigured!==true||m.hostedValidationPending!==true||m.sourceCommit!==" +
        JSON.stringify(sourceCommit) +
        "||JSON.stringify(m.activation)!==" +
        JSON.stringify(JSON.stringify(activation)) +
        ')throw Error("RELEASE_ATTESTATION_MISMATCH");\nconsole.log("Verified protected synthetic validation package; hosted readiness remains unconfirmed.");',
    ),
  };
  // Screen the complete generated bytes, including the serialized checker copy,
  // before any attestation-derived content is written to the package.
  if (Object.values(files).some(containsPackageSecret))
    fail("POTENTIAL_SECRET_IN_ARTIFACT");
  for (const [name, content] of Object.entries(files))
    manifest.sha256[name] = hash(content);
  Object.assign(manifest, {
    defaultCompositionConfigured: true,
    hostedValidationPending: true,
    activation,
  });
  const manifestBytes = JSON.stringify(manifest, null, 2) + "\n";
  if (containsPackageSecret(manifestBytes))
    fail("POTENTIAL_SECRET_IN_ARTIFACT");
  for (const [name, content] of Object.entries(files))
    writeFileSync(resolve(out, name), content);
  writeFileSync(resolve(out, "artifact-manifest.json"), manifestBytes);
  // verifyArtifact scans the manifest and every final declared file again, after
  // all insertions; hashes and credentialsIncluded=false never bypass screening.
  verifyReleaseArtifact(out);
  return manifest;
}

export function verifyReleaseArtifact(path) {
  const manifest = verifyArtifact(path),
    activation = manifest.activation;
  if (
    manifest.defaultCompositionConfigured !== true ||
    manifest.hostedValidationPending !== true ||
    activation?.stage !== "protected-synthetic-validation" ||
    activation.hostedValidationPending !== true ||
    activation.sourceCommit !== manifest.sourceCommit
  )
    fail("RELEASE_ATTESTATION_MISMATCH");
  const target = activation.target;
  const validated = releaseTarget(
    {
      version: 1,
      sourceCommit: manifest.sourceCommit,
      cloudApprovalReference: target?.cloudApprovalReference,
      codeReviewReference: target?.reviewReference,
      metadata: {
        ...target,
        accountEmail: "fahad@phorzen.com",
        teamSlug: "phorzen-onboarding-sandbox",
      },
    },
    manifest.sourceCommit,
  );
  if (JSON.stringify(target) !== JSON.stringify(validated))
    fail("RELEASE_RUNTIME_ATTESTATION_MISMATCH");
  if (
    readFileSync(
      resolve(path, "staging-hosted/verified-target.mjs"),
      "utf8",
    ) !== targetModule(validated)
  )
    fail("RELEASE_RUNTIME_ATTESTATION_MISMATCH");
  return manifest;
}
