import { syntheticSeed } from "./seed.js";
import { emptyPayerState } from "./lifecycle-model.js";
export function syntheticLifecycleSeed() {
  const s = syntheticSeed();
  s.payer = emptyPayerState();
  for (const app of s.applications) {
    app.providerId = `synthetic-provider-${app.id}`;
    app.payerId =
      app.payer === "Aetna"
        ? "synthetic-payer-aetna"
        : app.payer === "UnitedHealthcare"
          ? "synthetic-payer-united"
          : "synthetic-payer-example";
    app.locationIds = [`synthetic-location-${app.practiceId}`];
  }
  return s;
}
