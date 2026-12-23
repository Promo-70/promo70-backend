import type { AuthenticationRegistry, AuthenticationStorage } from '@nestjs/authentication';
import { describe, expect, it, vi } from 'vitest';
import type { AuthRepository, AuthUser } from './auth.repository.js';
import { JwtAuth } from './jwt-auth.provider.js';

const USER = { id: 1n, publicId: 'u-1', passwordUpdatedAt: null } as unknown as AuthUser;

function provider(revoked: string[]) {
  const repo = { findUserByPublicId: vi.fn(async () => USER) } as unknown as AuthRepository;
  const registry = { registerProvider: vi.fn() } as unknown as AuthenticationRegistry;
  const storage = {
    refreshTokens: {
      isRefreshTokenFamilyRevoked: vi.fn(async (fid: string) => revoked.includes(fid)),
    },
  } as unknown as AuthenticationStorage;
  const auth = new JwtAuth(repo, registry, undefined, storage);
  return (claims: Record<string, unknown>) =>
    (auth as unknown as { validate(c: unknown): Promise<AuthUser | null> }).validate(claims);
}

describe('JwtAuth session revocation (PL-02)', () => {
  it('refuses a web or mobile access token whose session was signed out', async () => {
    const validate = provider(['gone']);
    expect(await validate({ sub: 'u-1', client: 'web', fid: 'gone' })).toBeNull();
    expect(await validate({ sub: 'u-1', client: 'mobile', fid: 'live' })).toBe(USER);
  });

  it('accepts tokens without a session family (issued before the change)', async () => {
    const validate = provider(['gone']);
    expect(await validate({ sub: 'u-1', client: 'web' })).toBe(USER);
  });
});
