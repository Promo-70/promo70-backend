import type { SystemParameterService } from '../../system-parameters/system-parameters.service.js';
import type { CostingMethod } from '../../system-parameters/system-parameters.rules.js';

/** SystemParameterService stand-in for InventoryService: only COSTING_METHOD, changeable by tests. */
export function costingParameters(method: CostingMethod = 'AVERAGE') {
  const state = { method };
  const service = {
    get: (key: string) =>
      key === 'COSTING_METHOD'
        ? Promise.resolve(state.method)
        : Promise.reject(new Error(`costingParameters: no ${key}`)),
  } as unknown as SystemParameterService;
  return Object.assign(service, {
    use(next: CostingMethod) {
      state.method = next;
    },
  });
}
