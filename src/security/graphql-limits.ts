import { t } from '@nestjs/i18n';
import {
  type ASTVisitor,
  type FragmentDefinitionNode,
  GraphQLError,
  Kind,
  type OperationDefinitionNode,
  type SelectionSetNode,
  type ValidationContext,
  type ValidationRule,
} from 'graphql';
import type { GraphqlLimitSettings } from './security.config.js';

export interface OperationMeasure {
  /** Deepest field nesting (a root field is depth 1). */
  depth: number;
  /** Fields selected, fragments expanded once per spread. */
  fields: number;
  /** Fields carrying an alias. */
  aliases: number;
}

/**
 * Measures one operation. Introspection fields (`__schema`, `__type`, `__typename`) are not counted
 * or entered: introspection is off in production and its own query is deep by design.
 */
export function measureOperation(
  operation: OperationDefinitionNode,
  fragments: Record<string, FragmentDefinitionNode | undefined>,
): OperationMeasure {
  const measure: OperationMeasure = { depth: 0, fields: 0, aliases: 0 };

  const walk = (selectionSet: SelectionSetNode, depth: number, visiting: Set<string>) => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        if (selection.name.value.startsWith('__')) continue;
        measure.fields += 1;
        if (selection.alias) measure.aliases += 1;
        measure.depth = Math.max(measure.depth, depth);
        if (selection.selectionSet) walk(selection.selectionSet, depth + 1, visiting);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        walk(selection.selectionSet, depth, visiting);
      } else {
        const name = selection.name.value;
        const fragment = fragments[name];
        // A fragment cycle is reported by graphql's own NoFragmentCycles rule; stop here.
        if (!fragment || visiting.has(name)) continue;
        visiting.add(name);
        walk(fragment.selectionSet, depth, visiting);
        visiting.delete(name);
      }
    }
  };

  walk(operation.selectionSet, 1, new Set());
  return measure;
}

type LimitMessage =
  | 'errors.security.queryTooDeep'
  | 'errors.security.queryTooManyFields'
  | 'errors.security.queryTooManyAliases';

function limitError(key: LimitMessage, actual: number, limit: number): GraphQLError {
  return new GraphQLError(t(key, { args: { actual, limit } }), {
    extensions: { code: 'QUERY_TOO_COMPLEX', actual, limit },
  });
}

/**
 * Apollo validation rule that rejects, before anything runs, operations nested deeper than
 * GRAPHQL_MAX_DEPTH, selecting more than GRAPHQL_MAX_FIELDS fields or using more than
 * GRAPHQL_MAX_ALIASES aliases. One nested or aliased query could otherwise make the API and the
 * database do the work of thousands of requests while counting as one hit for the rate limit.
 */
export function graphqlLimitsRule(limits: GraphqlLimitSettings): ValidationRule {
  return (context: ValidationContext): ASTVisitor => ({
    OperationDefinition(operation) {
      const fragments: Record<string, FragmentDefinitionNode> = {};
      for (const definition of context.getDocument().definitions) {
        if (definition.kind === Kind.FRAGMENT_DEFINITION) fragments[definition.name.value] = definition;
      }
      const measure = measureOperation(operation, fragments);
      if (measure.depth > limits.maxDepth) {
        context.reportError(limitError('errors.security.queryTooDeep', measure.depth, limits.maxDepth));
      }
      if (measure.fields > limits.maxFields) {
        context.reportError(
          limitError('errors.security.queryTooManyFields', measure.fields, limits.maxFields),
        );
      }
      if (measure.aliases > limits.maxAliases) {
        context.reportError(
          limitError('errors.security.queryTooManyAliases', measure.aliases, limits.maxAliases),
        );
      }
    },
  });
}
