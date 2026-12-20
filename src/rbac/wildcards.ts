/**
 * Evaluates permission codes with wildcard support:
 * - `*`: grants everything
 * - `<module>.*`: grants every code under `<module>.` (e.g. `catalog.*`)
 * - `*.*.<action>`: grants `<action>` on any 3-part `<module>.<entity>.<action>` code (e.g. `*.*.read`)
 * - general segment wildcard `*` per dot-separated segment
 */
export function matchesPermission(granted: string, required: string): boolean {
  if (!granted || !required) return false;
  if (granted === '*' || granted === required) return true;

  if (granted.endsWith('.*')) {
    const prefix = granted.slice(0, -1); // keep trailing dot, e.g. "catalog."
    if (required.startsWith(prefix)) return true;
  }

  const grantedParts = granted.split('.');
  const requiredParts = required.split('.');
  if (grantedParts.length !== requiredParts.length) return false;

  return grantedParts.every((part, idx) => part === '*' || part === requiredParts[idx]);
}

export function hasAnyPermission(userPermissions: Iterable<string>, required: readonly string[]): boolean {
  if (required.length === 0) return false;
  for (const granted of userPermissions) {
    for (const req of required) {
      if (matchesPermission(granted, req)) return true;
    }
  }
  return false;
}

/**
 * Expands granted permission codes (including wildcards such as `*`, `catalog.*`, `*.*.read`)
 * against the catalog of concrete non-wildcard permissions. Returns a sorted, deduplicated list.
 */
export function expandPermissions(granted: Iterable<string>, concreteCatalog: Iterable<string>): string[] {
  const grantedList = [...granted];
  const expanded = new Set<string>();

  for (const code of grantedList) {
    if (code && !code.includes('*')) {
      expanded.add(code);
    }
  }

  for (const candidate of concreteCatalog) {
    if (!candidate || candidate.includes('*')) continue;
    if (grantedList.some((pattern) => matchesPermission(pattern, candidate))) {
      expanded.add(candidate);
    }
  }

  return [...expanded].sort();
}
