import type { AuthUser } from '../auth/auth.repository.js';
import { CatalogPolicy } from './catalog.policy.js';

const userWith = (roles: string[], permissions: string[]): AuthUser => ({
  id: 1n,
  publicId: '00000000-0000-7000-8000-000000000001',
  username: 'demo',
  email: 'demo@example.test',
  fullName: 'Demo User',
  emailVerified: true,
  roles,
  permissions,
});

describe('CatalogPolicy', () => {
  const policy = new CatalogPolicy();

  it('allows users with catalog.write permission', () => {
    expect(policy.write(userWith(['CATALOGO'], ['catalog.write']))).toBe(true);
    expect(policy.write(userWith(['GERENTE'], ['catalog.write', 'price_list.write']))).toBe(true);
  });

  it('denies guests, customers, and users without catalog.write', () => {
    expect(policy.write(null)).toBe(false);
    expect(policy.write(userWith([], []))).toBe(false);
    expect(policy.write(userWith(['VENDEDOR'], []))).toBe(false);
    expect(policy.write(userWith(['OTRO'], ['price_list.write']))).toBe(false);
  });
});
