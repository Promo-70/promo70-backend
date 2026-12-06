import { randomUUID } from 'node:crypto';
import type { GraphQLFormattedError } from 'graphql';

/** Ensures extensions.traceId on every GraphQL error (contract PL-04). */
export function formatGraphQLError(error: GraphQLFormattedError): GraphQLFormattedError {
  const extensions = { ...error.extensions };
  if (typeof extensions.traceId !== 'string') extensions.traceId = randomUUID();
  return { ...error, extensions };
}
