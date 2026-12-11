import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  lstatSync,
  realpathSync,
  readdirSync,
} from "node:fs";
import { resolve, relative, dirname, basename, sep } from "node:path";
import { createHash } from "node:crypto";
import { canonicalJson } from "./json-integrity.mjs";
import { configurationDifference } from "./config-diagnostic.mjs";
const hash = (b) => createHash("sha256").update(b).digest("hex");
const fail = (code) => {
  throw new Error(code);
};
const forbidden =
  /(?:^|\/)(?:\.env[^/]*|\.git|\.vercel|node_modules|data|evidence|tests|tools|public(?:-journeys|-lifecycle)?)(?:\/|$)|(?:^|\/)(?:[^/]*seed[^/]*|[^/]*fixture[^/]*|[^/]*token[^/]*|[^/]*secret[^/]*)\.(?:js|mjs|json)$/i;
const secrets =
  /(?:sb_secret_[A-Za-z0-9_-]{16,}|sbp_[A-Za-z0-9_-]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,})/;
export const containsPackageSecret = (value) =>
  secrets.test(
    typeof value === "string" ? value : Buffer.from(value).toString("utf8"),
  );
const packageJson = {
  name: "phorzen-onboarding-v2-sandbox-runtime",
  version: "0.1.0",
  private: true,
  type: "module",
  engines: { node: "24.x" },
  scripts: { build: "node scripts/check-artifact.mjs" },
};
const vercelJson = {
  version: 2,
  name: "phorzen-portal-development-sandbox",
  framework: null,
  buildCommand: "node scripts/check-artifact.mjs",
  outputDirectory: "static",
  rewrites: [
    { source: "/", destination: "/api/index" },
    { source: "/api/:path*", destination: "/api/index" },
  ],
};
const checker = (
  expectedConfig,
) => `import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
const root=realpathSync('.'),secretPattern=${secrets},forbidden=${forbidden};
const configurationDifference=${configurationDifference.toString()};
const canonicalJson=${canonicalJson.toString()},expectedConfig=${JSON.stringify(canonicalJson(JSON.stringify(expectedConfig)))};
const raw=readFileSync(resolve(root,'artifact-manifest.json'),'utf8');
if(secretPattern.test(raw))throw Error('POTENTIAL_SECRET_IN_ARTIFACT');
const m=JSON.parse(raw);
if(secretPattern.test(JSON.stringify(m)))throw Error('POTENTIAL_SECRET_IN_ARTIFACT');
if(m.readyForPortalUse!==false||m.credentialsIncluded!==false)throw Error('UNREVIEWED_ARTIFACT_MODE');
if(JSON.stringify(m.configurationIntegrity)!==JSON.stringify({path:'vercel.json',mode:'strict-canonical-json-v1',rawDigest:'source-provenance-only'}))throw Error('ARTIFACT_CONFIGURATION_MODE');
if(!Object.hasOwn(m.sha256??{},'vercel.json'))throw Error('ARTIFACT_CONFIGURATION_REQUIRED');
for(const [p,h] of Object.entries(m.sha256)){
 const target=resolve(root,p),rel=relative(root,target);
 if(p!==rel.split(sep).join('/')||rel.startsWith('..')||forbidden.test(p)||realpathSync(target)!==target||lstatSync(target).isSymbolicLink())throw Error('ARTIFACT_PATH_ESCAPE');
 const content=readFileSync(target);
 if(secretPattern.test(content.toString('utf8')))throw Error('POTENTIAL_SECRET_IN_ARTIFACT');
 if(p==='vercel.json'){const actualConfig=canonicalJson(content.toString('utf8'));if(secretPattern.test(actualConfig))throw Error('POTENTIAL_SECRET_IN_ARTIFACT');if(actualConfig!==expectedConfig)throw Error('ARTIFACT_CONFIGURATION_MISMATCH: vercel.json '+JSON.stringify(configurationDifference(expectedConfig,actualConfig)));}
 else if(createHash('sha256').update(content).digest('hex')!==h)throw Error('ARTIFACT_HASH_MISMATCH: '+(/^[A-Za-z0-9_./-]{1,200}$/.test(p)?p:'[invalid-path]'));
}
const v=JSON.parse(readFileSync('vercel.json','utf8'));
if(v.crons?.length||v.env||v.build?.env)throw Error('ARTIFACT_EXTERNAL_CONFIGURATION');
console.log('Verified guarded Node runtime source package; providers are not installed.');
`;

/** Builds a new destination from a closed relative-import graph. This is a
 * source-upload package, not Vercel's compiled .vercel/output artifact.
 */
export function buildArtifact({ sourceRoot, destination, sourceCommit }) {
  if (!/^[a-f0-9]{40}$/.test(sourceCommit ?? ""))
    fail("SOURCE_COMMIT_REQUIRED");
  const root = realpathSync(sourceRoot),
    requested = resolve(destination),
    out = resolve(realpathSync(dirname(requested)), basename(requested));
  if (out === root || !relative(root, out).startsWith(".."))
    fail("DESTINATION_MUST_BE_OUTSIDE_SOURCE");
  if (existsSync(out)) fail("DESTINATION_EXISTS");
  const files = new Map(),
    visiting = new Set();
  let databaseDriver = false;
  function visit(name) {
    if (
      forbidden.test(name) ||
      (!name.endsWith(".mjs") && !name.endsWith(".js"))
    )
      fail("FORBIDDEN_RUNTIME_PATH");
    const path = resolve(root, name),
      rel = relative(root, path).split(sep).join("/");
    if (
      rel.startsWith("../") ||
      rel === ".." ||
      !rel ||
      realpathSync(path) !== path ||
      lstatSync(path).isSymbolicLink()
    )
      fail("RUNTIME_PATH_ESCAPE");
    if (files.has(rel) || visiting.has(rel)) return;
    visiting.add(rel);
    const content = readFileSync(path, "utf8");
    if (containsPackageSecret(content)) fail("POTENTIAL_SECRET_IN_RUNTIME");
    if (/\bimport\s*\(/.test(content)) fail("DYNAMIC_IMPORT_REQUIRES_REVIEW");
    const matches = [
      ...content.matchAll(/\b(?:from\s*|import\s*)['"]([^'"]+)['"]/g),
    ];
    for (const match of matches) {
      const spec = match[1];
      if (spec.startsWith("node:")) continue;
      if (!spec.startsWith(".")) {
        if (spec === "pg" && rel === "staging-hosted/pg-provider.mjs") {
          databaseDriver = true;
          continue;
        }
        fail("UNPINNED_RUNTIME_DEPENDENCY");
      }
      visit(
        relative(root, resolve(dirname(path), spec))
          .split(sep)
          .join("/"),
      );
    }
    files.set(rel, content);
    visiting.delete(rel);
  }
  visit("api/index.mjs");
  const web = resolve(root, "web");
  let uiFiles = 0;
  if (existsSync(web)) {
    const provenance = JSON.parse(
      readFileSync(resolve(web, "r15-provenance.json"), "utf8"),
    );
    for (const [name, h] of Object.entries(provenance.copiedPresentationAssets))
      if (hash(readFileSync(resolve(web, name))) !== h)
        fail("FROZEN_R15_ASSET_CHANGED");
    function copyWeb(dir) {
      for (const item of readdirSync(dir, { withFileTypes: true })) {
        const p = resolve(dir, item.name),
          name = relative(web, p).split(sep).join("/");
        if (item.isSymbolicLink()) fail("ARTIFACT_SYMLINK");
        if (item.isDirectory()) {
          copyWeb(p);
          continue;
        }
        if (name === "r15-provenance.json") continue;
        if (
          !/\.(?:mjs|css|html|woff2|webp|png)$/.test(name) ||
          forbidden.test(name)
        )
          fail("FORBIDDEN_WEB_ASSET");
        const content = readFileSync(p);
        if (/\.(?:mjs|css|html)$/.test(name) && containsPackageSecret(content))
          fail("POTENTIAL_SECRET_IN_WEB");
        files.set("static/" + name, content);
        uiFiles++;
      }
    }
    copyWeb(web);
  }
  if (
    files.has("staging-hosted/verified-target.mjs") &&
    !/\benabled\s*:\s*false\s*,/.test(
      files.get("staging-hosted/verified-target.mjs"),
    )
  )
    fail("RUNTIME_ACTIVATION_REQUIRES_RELEASE_REVIEW");
  let runtimePackage = packageJson;
  if (databaseDriver) {
    const sourcePackage = JSON.parse(
        readFileSync(resolve(root, "package.json"), "utf8"),
      ),
      lock = JSON.parse(
        readFileSync(resolve(root, "package-lock.json"), "utf8"),
      );
    if (
      sourcePackage.dependencies?.pg !== "8.23.1" ||
      lock.packages?.["node_modules/pg"]?.version !== "8.23.1" ||
      JSON.stringify(lock.packages?.[""]?.dependencies) !==
        JSON.stringify({ pg: "8.23.1" })
    )
      fail("UNREVIEWED_DATABASE_DRIVER");
    for (const [name, entry] of Object.entries(lock.packages))
      if (
        name &&
        (!entry.resolved?.startsWith("https:" + "//registry.npmjs.org/") ||
          !/^sha512-/.test(entry.integrity ?? ""))
      )
        fail("UNVERIFIED_DEPENDENCY_SOURCE");
    runtimePackage = { ...packageJson, dependencies: { pg: "8.23.1" } };
    lock.name = packageJson.name;
    lock.packages[""].name = packageJson.name;
    lock.packages[""].engines = packageJson.engines;
    files.set("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
  }
  const runtimeConfig = {
    ...vercelJson,
    ...(databaseDriver
      ? { installCommand: "npm ci --ignore-scripts --no-audit --no-fund" }
      : {}),
    ...(uiFiles
      ? { rewrites: vercelJson.rewrites.filter((r) => r.source !== "/") }
      : {}),
  };
  const generated = {
    "package.json": JSON.stringify(runtimePackage, null, 2) + "\n",
    "vercel.json": JSON.stringify(runtimeConfig, null, 2) + "\n",
    "scripts/check-artifact.mjs": checker(runtimeConfig),
    "static/robots.txt": "User-agent: *\nDisallow: /\n",
    "README.txt":
      (uiFiles
        ? "R15 presentation and guarded service source package. Static UI is included; required hosted providers are NOT installed. Health reports unconfigured and sign-in stays unavailable until reviewed provider composition is supplied. "
        : "Guarded backend source package only. Default API returns 503 because providers are not installed. ") +
      "Not an approved hosted release. No fixture identities, credentials, database state, Git connection, schedules or external delivery are included.\n",
  };
  for (const [name, body] of Object.entries(generated)) {
    if (files.has(name)) fail("GENERATED_PATH_COLLISION");
    files.set(name, body);
  }
  const sha256 = Object.fromEntries(
    [...files]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([p, b]) => [p, hash(b)]),
  );
  const manifest = {
    manifestVersion: 1,
    configurationIntegrity: {
      path: "vercel.json",
      mode: "strict-canonical-json-v1",
      rawDigest: "source-provenance-only",
    },
    sourceCommit,
    packageKind: "vercel-node-source-upload-not-prebuilt",
    databaseDriver: databaseDriver
      ? { package: "pg", version: "8.23.1", locked: true }
      : null,
    hostedCompositionCodeIncluded: files.has("staging-hosted/composition.mjs"),
    syntheticAuthAccountNamesIncluded: files.has(
      "staging-hosted/auth-provider.mjs",
    ),
    defaultCompositionConfigured: false,
    ui: {
      included: uiFiles > 0,
      staticFiles: uiFiles,
      r15SourceCommit: uiFiles
        ? "8199ee610d999b79a4f897bdbd0aa97762e98ae6"
        : null,
    },
    permittedDestination: {
      vercelProjectId: "prj_FOm0TMi4hMP1EH7nVpSFeX3gHYzZ",
      teamSlug: "phorzen-onboarding-sandbox",
      supabaseProjectRef: "xfcbixkbsvemrykzzmcl",
    },
    readyForPortalUse: false,
    providersInstalled: false,
    credentialsIncluded: false,
    externalDelivery: false,
    includesLocalIdentities: false,
    includesRealData: false,
    sha256,
  };
  if (
    [...files.values()].some(containsPackageSecret) ||
    containsPackageSecret(JSON.stringify(manifest))
  )
    fail("POTENTIAL_SECRET_IN_ARTIFACT");
  // Validate the complete graph before creating any artifact, then never overwrite.
  mkdirSync(out, { recursive: false });
  for (const [name, body] of files) {
    const p = resolve(out, name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body, { flag: "wx", mode: 0o600 });
  }
  writeFileSync(
    resolve(out, "artifact-manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  return manifest;
}

export function verifyArtifact(path) {
  const root = realpathSync(path),
    raw = readFileSync(resolve(root, "artifact-manifest.json"), "utf8");
  if (containsPackageSecret(raw)) fail("POTENTIAL_SECRET_IN_ARTIFACT");
  const manifest = JSON.parse(raw);
  if (
    JSON.stringify(manifest.configurationIntegrity) !==
    JSON.stringify({
      path: "vercel.json",
      mode: "strict-canonical-json-v1",
      rawDigest: "source-provenance-only",
    })
  )
    fail("ARTIFACT_CONFIGURATION_MODE");
  if (containsPackageSecret(JSON.stringify(manifest)))
    fail("POTENTIAL_SECRET_IN_ARTIFACT");
  const seen = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = resolve(dir, entry.name),
        r = relative(root, p).split(sep).join("/");
      if (entry.isSymbolicLink()) fail("ARTIFACT_SYMLINK");
      if (entry.isDirectory()) walk(p);
      else seen.push(r);
    }
  }
  walk(root);
  const expected = [
    "artifact-manifest.json",
    ...Object.keys(manifest.sha256),
  ].sort();
  if (JSON.stringify(seen.sort()) !== JSON.stringify(expected))
    fail("ARTIFACT_FILESET_MISMATCH");
  for (const [name, h] of Object.entries(manifest.sha256)) {
    const p = resolve(root, name),
      r = relative(root, p).split(sep).join("/");
    if (r.startsWith("../") || forbidden.test(name))
      fail("ARTIFACT_HASH_MISMATCH");
    const content = readFileSync(p);
    if (containsPackageSecret(content)) fail("POTENTIAL_SECRET_IN_ARTIFACT");
    if (name !== "vercel.json" && hash(content) !== h)
      fail("ARTIFACT_HASH_MISMATCH");
  }
  // Select the package profile from actual files after their byte hashes pass.
  // Manifest reporting flags never select approved routing or install semantics.
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  const driver = pkg.dependencies?.pg === "8.23.1";
  const expectedPackage = {
    ...packageJson,
    ...(driver ? { dependencies: { pg: "8.23.1" } } : {}),
  };
  if (
    canonicalJson(JSON.stringify(pkg)) !==
    canonicalJson(JSON.stringify(expectedPackage))
  )
    fail("ARTIFACT_PACKAGE_PROFILE_MISMATCH");
  const ui = seen.some(
    (name) => name.startsWith("static/") && name !== "static/robots.txt",
  );
  const expectedConfig = {
    ...vercelJson,
    ...(driver
      ? { installCommand: "npm ci --ignore-scripts --no-audit --no-fund" }
      : {}),
    ...(ui
      ? { rewrites: vercelJson.rewrites.filter((r) => r.source !== "/") }
      : {}),
  };
  const actualConfig = canonicalJson(
      readFileSync(resolve(root, "vercel.json"), "utf8"),
    ),
    approvedConfig = canonicalJson(JSON.stringify(expectedConfig));
  if (containsPackageSecret(actualConfig)) fail("POTENTIAL_SECRET_IN_ARTIFACT");
  if (actualConfig !== approvedConfig)
    fail(
      "ARTIFACT_CONFIGURATION_MISMATCH: vercel.json " +
        JSON.stringify(configurationDifference(approvedConfig, actualConfig)),
    );
  const expectedDriver = driver
    ? { package: "pg", version: "8.23.1", locked: true }
    : null;
  if (
    manifest.ui?.included !== ui ||
    canonicalJson(JSON.stringify(manifest.databaseDriver ?? null)) !==
      canonicalJson(JSON.stringify(expectedDriver))
  )
    fail("ARTIFACT_PROFILE_MISMATCH");
  const v = JSON.parse(readFileSync(resolve(root, "vercel.json"), "utf8"));
  if (
    v.crons ||
    v.env ||
    v.build?.env ||
    manifest.readyForPortalUse !== false ||
    manifest.credentialsIncluded !== false
  )
    fail("ARTIFACT_EXTERNAL_CONFIGURATION");
  return manifest;
}
