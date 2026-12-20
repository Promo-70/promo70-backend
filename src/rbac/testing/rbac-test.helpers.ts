import type { AuthUser } from '../../auth/auth.repository.js';
import type { RbacContext } from '../rbac.types.js';

export const TEST_USER: AuthUser = {
  id: 1n,
  publicId: '00000000-0000-7000-8000-000000000001',
  username: 'test.user',
  email: 'test.user@example.test',
  fullName: 'Test User',
  emailVerified: true,
  roles: [],
};

/**
 * Unit-test helper: builds a GraphQL `RbacContext` pre-populated with `codes`
 * and an authenticated user, without touching the database.
 */
export function withPermissions(codes: readonly string[], user: AuthUser | null = TEST_USER): RbacContext {
  return {
    req: { user },
    permissions: new Set(codes),
  };
}

/**
 * E2E-test helper: creates a lightweight `RbacService` replacement holding `codes`
 * in memory (no database roles needed). Call `.set(nextCodes)` to switch permissions between assertions.
 */
export function asUser(initialCodes: readonly string[] = []) {
  let current = new Set(initialCodes);
  return {
    set(codes: readonly string[]) {
      current = new Set(codes);
    },
    async loadUserPermissions() {
      return new Set(current);
    },
    async warmUserPermissions() {
      return new Set(current);
    },
    async invalidateUser() {},
    async invalidateAll() {},
    async getPermissionsForContext(ctx: RbacContext) {
      if (ctx.permissions) return ctx.permissions;
      ctx.permissions = new Set(current);
      return ctx.permissions;
    },
  };
}
