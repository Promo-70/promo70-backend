import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRAPHQL_MAX_DEPTH,
  DEFAULT_RATE_LIMIT_AUTH_MAX,
  DEFAULT_RATE_LIMIT_MAX,
  graphqlLimitSettings,
  observeSettings,
  parseTrustProxy,
  rateLimitSettings,
  validateSecurity,
} from './security.config.js';

describe('rateLimitSettings', () => {
  it('is on with the defaults outside the test suites', () => {
    expect(rateLimitSettings({ NODE_ENV: 'production' })).toEqual({
      enabled: true,
      ttlMs: 60_000,
      max: DEFAULT_RATE_LIMIT_MAX,
      authMax: DEFAULT_RATE_LIMIT_AUTH_MAX,
    });
  });

  it('is off under NODE_ENV=test unless turned on explicitly', () => {
    expect(rateLimitSettings({ NODE_ENV: 'test' }).enabled).toBe(false);
    expect(rateLimitSettings({ NODE_ENV: 'test', RATE_LIMIT_ENABLED: 'true' }).enabled).toBe(true);
    expect(rateLimitSettings({ NODE_ENV: 'test', RATE_LIMIT_ENABLED: true }).enabled).toBe(true);
  });

  it('reads the window and limits', () => {
    expect(
      rateLimitSettings({ RATE_LIMIT_TTL: '2m', RATE_LIMIT_MAX: '50', RATE_LIMIT_AUTH_MAX: 5 }),
    ).toMatchObject({ ttlMs: 120_000, max: 50, authMax: 5 });
  });

  it('stops the app on a bad value instead of weakening the limit', () => {
    expect(() => rateLimitSettings({ RATE_LIMIT_MAX: '0' })).toThrow('RATE_LIMIT_MAX');
    expect(() => rateLimitSettings({ RATE_LIMIT_ENABLED: 'yes' })).toThrow('RATE_LIMIT_ENABLED');
    expect(() => rateLimitSettings({ RATE_LIMIT_TTL: 'soon' })).toThrow('RATE_LIMIT_TTL');
  });
});

describe('graphqlLimitSettings', () => {
  it('has defaults and accepts overrides', () => {
    expect(graphqlLimitSettings({}).maxDepth).toBe(DEFAULT_GRAPHQL_MAX_DEPTH);
    expect(graphqlLimitSettings({ GRAPHQL_MAX_DEPTH: '6', GRAPHQL_MAX_ALIASES: 4 })).toMatchObject({
      maxDepth: 6,
      maxAliases: 4,
    });
    expect(() => graphqlLimitSettings({ GRAPHQL_MAX_FIELDS: '-1' })).toThrow('GRAPHQL_MAX_FIELDS');
  });
});

describe('parseTrustProxy', () => {
  it('trusts nothing by default', () => {
    expect(parseTrustProxy({})).toBeUndefined();
    expect(parseTrustProxy({ TRUST_PROXY: 'false' })).toBeUndefined();
  });

  it('takes true, a hop count or a list of addresses', () => {
    expect(parseTrustProxy({ TRUST_PROXY: 'true' })).toBe(true);
    expect(parseTrustProxy({ TRUST_PROXY: '1' })).toBe(1);
    expect(parseTrustProxy({ TRUST_PROXY: 'loopback, 10.0.0.0/8' })).toEqual(['loopback', '10.0.0.0/8']);
    expect(() => parseTrustProxy({ TRUST_PROXY: 'a b' })).toThrow('TRUST_PROXY');
  });
});

describe('observeSettings', () => {
  it('reports only in production once linked', () => {
    const keys = { OBSERVE_APP_KEY: 'k', OBSERVE_APP_SECRET: 's' };
    expect(observeSettings({ NODE_ENV: 'production', ...keys }).enabled).toBe(true);
    expect(observeSettings({ NODE_ENV: 'development', ...keys }).enabled).toBe(false);
    expect(observeSettings({ NODE_ENV: 'production' })).toMatchObject({
      enabled: false,
      serviceId: 'karsys-api',
    });
  });

  it('requires the key and the secret together', () => {
    expect(() => observeSettings({ OBSERVE_APP_KEY: 'k' })).toThrow('OBSERVE_APP_SECRET');
  });
});

describe('validateSecurity', () => {
  it('returns the parsed values for ConfigService', () => {
    expect(validateSecurity({ NODE_ENV: 'production', RATE_LIMIT_MAX: '100' })).toMatchObject({
      RATE_LIMIT_ENABLED: true,
      RATE_LIMIT_MAX: 100,
      GRAPHQL_MAX_DEPTH: DEFAULT_GRAPHQL_MAX_DEPTH,
      OBSERVE_SERVICE_ID: 'karsys-api',
    });
  });
});
