import type { AuthUser } from '../auth/auth.repository.js';

/** Marker rule for operations accessible to any authenticated user without a specific permission code. */
export const ANY_AUTHENTICATED = Symbol('ANY_AUTHENTICATED');

export type RuleTarget = readonly string[] | typeof ANY_AUTHENTICATED;
export type RuleMap = Record<string, RuleTarget>;

export interface RbacContext {
  req?: { user?: AuthUser | null };
  permissions?: Set<string>;
}

/**
 * Combines generated CRUD rules and hand-written rules into a single lookup map.
 * Fails fast on startup if a coordinate is duplicated across sources or overlaps `PUBLIC_COORDINATES`.
 */
export function mergeRules(
  generated: RuleMap,
  manual: RuleMap,
  publicCoordinates: ReadonlySet<string>,
  /** Defaults for non-root fields (inverse relations); a manual or public entry for the same coordinate wins. */
  fieldDefaults: RuleMap = {},
): Map<string, RuleTarget> {
  const merged = new Map<string, RuleTarget>();

  for (const [coord, rule] of Object.entries(generated)) {
    if (publicCoordinates.has(coord)) {
      throw new Error(`RBAC rule conflict: "${coord}" is declared in both PUBLIC_COORDINATES and GENERATED_RULES.`);
    }
    merged.set(coord, rule);
  }

  for (const [coord, rule] of Object.entries(manual)) {
    if (publicCoordinates.has(coord)) {
      throw new Error(`RBAC rule conflict: "${coord}" is declared in both PUBLIC_COORDINATES and MANUAL_RULES.`);
    }
    if (merged.has(coord)) {
      throw new Error(`RBAC rule conflict: "${coord}" is declared in both GENERATED_RULES and MANUAL_RULES.`);
    }
    merged.set(coord, rule);
  }

  for (const [coord, rule] of Object.entries(fieldDefaults)) {
    if (!merged.has(coord) && !publicCoordinates.has(coord)) merged.set(coord, rule);
  }

  return merged;
}
