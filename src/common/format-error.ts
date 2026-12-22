import { randomUUID } from 'node:crypto';
import type { GraphQLFormattedError } from 'graphql';
import { getRequestTraceId } from './request-context.js';

/** Ensures extensions.traceId on every GraphQL error, matching AuditLog.traceId (PL-03 / PL-04). */
export function formatGraphQLError(error: GraphQLFormattedError): GraphQLFormattedError {
  const extensions = { ...error.extensions };
  if (typeof extensions.traceId !== 'string') {
    extensions.traceId = getRequestTraceId() ?? randomUUID();
  }
  return { ...error, extensions };
}
