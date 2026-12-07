import type { AuthUser } from '../auth/auth.repository.js';
import { PriceListPolicy } from './price-list.policy.js';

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

describe('PriceListPolicy', () => {
  const policy = new PriceListPolicy();

  it('allows users with price_list.write permission', () => {
    expect(policy.write(userWith(['GERENTE'], ['catalog.write', 'price_list.write']))).toBe(true);
  });

  it('denies guests, customers, VENDEDOR, and CATALOGO', () => {
    expect(policy.write(null)).toBe(false);
    expect(policy.write(userWith([], []))).toBe(false);
    expect(policy.write(userWith(['VENDEDOR'], []))).toBe(false);
    expect(policy.write(userWith(['CATALOGO'], ['catalog.write']))).toBe(false);
  });
});
