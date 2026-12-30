import { describe, expect, it } from 'vitest';
import { AUTH_RATE_LIMITED_COORDINATES, ipTracker, userOrIpTracker } from './gql-throttler.guard.js';

describe('rate-limit trackers', () => {
  it('counts a signed-in user by account and anyone else by address', () => {
    expect(userOrIpTracker({ ip: '10.0.0.5', user: { publicId: 'u-1' } })).toBe('user:u-1');
    expect(userOrIpTracker({ ip: '10.0.0.5', user: null })).toBe('ip:10.0.0.5');
    expect(ipTracker({ ip: '10.0.0.5', user: { publicId: 'u-1' } })).toBe('ip:10.0.0.5');
  });

  it('limits the sign-in and recovery operations, not token refresh', () => {
    expect(AUTH_RATE_LIMITED_COORDINATES.has('Mutation.login')).toBe(true);
    expect(AUTH_RATE_LIMITED_COORDINATES.has('Mutation.requestPasswordReset')).toBe(true);
    expect(AUTH_RATE_LIMITED_COORDINATES.has('Mutation.refreshToken')).toBe(false);
  });
});
