/**
 * Normalizes a part code for comparison: uppercase, no spaces or hyphens.
 * "90915-YZZE1", "90915 yzze1" and "90915YZZE1" are the same code.
 */
export function normalizeCode(code: string): string {
  return code.replace(/[\s-]+/g, '').toUpperCase();
}
