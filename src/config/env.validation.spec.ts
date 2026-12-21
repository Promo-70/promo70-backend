import {
  DEFAULT_RBAC_CACHE_TTL,
  DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL,
  DEFAULT_REFRESH_TOKEN_TTL,
  parseDurationMs,
  resolveRedisUrl,
  validateEnv,
} from './env.validation.js';

describe('env validation', () => {
  it('allows missing REDIS_URL outside production and applies TTL defaults', () => {
    const result = validateEnv({ NODE_ENV: 'development' });
    expect(result.RBAC_CACHE_TTL).toBe(DEFAULT_RBAC_CACHE_TTL);
    expect(result.AUTH_REFRESH_TOKEN_TTL).toBe(DEFAULT_REFRESH_TOKEN_TTL);
    expect(result.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL).toBe(DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL);
    expect(result.REDIS_URL).toBeUndefined();
  });

  it('requires REDIS_URL when NODE_ENV=production', () => {
    expect(() => validateEnv({ NODE_ENV: 'production' })).toThrow(/REDIS_URL is required/);
    const ok = validateEnv({ NODE_ENV: 'production', REDIS_URL: 'redis://default:secret@redis:6379' });
    expect(ok.REDIS_URL).toBe('redis://default:secret@redis:6379');
  });

  it('rejects invalid REDIS_URL schemes and invalid RBAC_CACHE_TTL values', () => {
    expect(() => validateEnv({ REDIS_URL: 'http://localhost:6379' })).toThrow(/redis:\/\//);
    expect(() => validateEnv({ RBAC_CACHE_TTL: '0' })).toThrow(/RBAC_CACHE_TTL/);
    expect(() => validateEnv({ RBAC_CACHE_TTL: 'abc' })).toThrow(/RBAC_CACHE_TTL/);
    expect(validateEnv({ RBAC_CACHE_TTL: '120' }).RBAC_CACHE_TTL).toBe(120);
  });

  it('validates AUTH_REFRESH_TOKEN_TTL and AUTH_REFRESH_TOKEN_ABSOLUTE_TTL', () => {
    expect(parseDurationMs('30d', 'AUTH_REFRESH_TOKEN_TTL')).toBe(30 * 86_400_000);
    expect(parseDurationMs('90d', 'AUTH_REFRESH_TOKEN_ABSOLUTE_TTL')).toBe(90 * 86_400_000);
    expect(() => validateEnv({ AUTH_REFRESH_TOKEN_TTL: 'invalid' })).toThrow(
      /AUTH_REFRESH_TOKEN_TTL/,
    );
    expect(() => validateEnv({ AUTH_REFRESH_TOKEN_ABSOLUTE_TTL: '0' })).toThrow(
      /AUTH_REFRESH_TOKEN_ABSOLUTE_TTL/,
    );
    expect(() =>
      validateEnv({ AUTH_REFRESH_TOKEN_TTL: '100d', AUTH_REFRESH_TOKEN_ABSOLUTE_TTL: '90d' }),
    ).toThrow(/must not exceed/);
    const custom = validateEnv({
      AUTH_REFRESH_TOKEN_TTL: '7d',
      AUTH_REFRESH_TOKEN_ABSOLUTE_TTL: '30d',
    });
    expect(custom.AUTH_REFRESH_TOKEN_TTL).toBe('7d');
    expect(custom.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL).toBe('30d');
  });

  it('builds REDIS_URL from REDIS_HOST, REDIS_PORT, REDIS_USERNAME, and REDIS_PASSWORD', () => {
    expect(
      resolveRedisUrl({
        REDIS_HOST: 'promo70-redis',
        REDIS_PORT: '6380',
        REDIS_USERNAME: 'appuser',
        REDIS_PASSWORD: 'p@ss:word',
      }),
    ).toBe('redis://appuser:p%40ss%3Aword@promo70-redis:6380');
  });
});
