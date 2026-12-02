// Vercel serverless API entry point. It installs the hosted runtime and forwards
// requests to the shared staging handler; feature routes live in staging/handler.mjs.
import { createHostedRuntime } from "../staging-hosted/runtime.mjs";
import { verifiedRuntimeTarget } from "../staging-hosted/verified-target.mjs";
export default createHostedRuntime({
  target: verifiedRuntimeTarget,
  readSetting: (name) => process.env[name],
});
export { createDeployment } from "../staging/deployment.mjs";
// Inert operator/preflight export. Default remains unavailable until all hosted
// providers and the verified application origin are explicitly composed.
export { databasePreflight } from "../staging-hosted/preflight.mjs";
export { createSupabaseAuth } from "../staging-hosted/auth-provider.mjs";
export { createSupabaseObjects } from "../staging-hosted/object-provider.mjs";
export { createHostedComposition } from "../staging-hosted/composition.mjs";
export { createHostedRuntime } from "../staging-hosted/runtime.mjs";
