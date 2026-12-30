import { createObserveModule } from '@nestjs/observe';
import { traceIdForRequest } from './common/request-context.js';

/**
 * NestJS Observe (traces, errors, logs and runtime metrics). The trace id is the same one the API
 * returns in `x-request-id`, in `extensions.traceId` and writes to `AuditLog.trace_id`, so a trace in
 * the dashboard and an audit row or a user's error report point at each other.
 */
export const { ObserveModule, ObserveInstrument } = createObserveModule({
  traceIdGenerator: (req) => traceIdForRequest(req),
});
