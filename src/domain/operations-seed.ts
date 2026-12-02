import { syntheticLifecycleSeed } from "./lifecycle-seed.js";
import { emptyOperationsState } from "./operations-model.js";
export function syntheticOperationsSeed() {
  return { ...syntheticLifecycleSeed(), operations: emptyOperationsState() };
}
