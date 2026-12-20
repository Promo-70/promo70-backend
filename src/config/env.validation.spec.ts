import { DEFAULT_RBAC_CACHE_TTL, resolveRedisUrl, validateEnv } from './env.validation.js';

describe('env validation', () => {
  it('allows missing REDIS_URL outside production and defaults RBAC_CACHE_TTL to 600', () => {
    const result = validateEnv({ NODE_ENV: 'development' });
    expect(result.RBAC_CACHE_TTL).toBe(DEFAULT_RBAC_CACHE_TTL);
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
