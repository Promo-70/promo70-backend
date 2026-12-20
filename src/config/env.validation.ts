export const DEFAULT_RBAC_CACHE_TTL = 600;

/**
 * Resolves the Redis connection URL from `REDIS_URL` or falls back to
 * composing one from `REDIS_HOST` (+ optional `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`).
 */
export function resolveRedisUrl(env: Record<string, unknown>): string | undefined {
  const direct = typeof env.REDIS_URL === 'string' ? env.REDIS_URL.trim() : '';
  if (direct) return direct;

  const host = typeof env.REDIS_HOST === 'string' ? env.REDIS_HOST.trim() : '';
  if (!host) return undefined;

  const port = typeof env.REDIS_PORT === 'string' && env.REDIS_PORT.trim() ? env.REDIS_PORT.trim() : '6379';
  const username = typeof env.REDIS_USERNAME === 'string' && env.REDIS_USERNAME.trim() ? env.REDIS_USERNAME.trim() : 'default';
  const password = typeof env.REDIS_PASSWORD === 'string' ? env.REDIS_PASSWORD : '';
  const auth = password
    ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@`
    : username !== 'default'
      ? `${encodeURIComponent(username)}@`
      : '';
  return `redis://${auth}${host}:${port}`;
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const redisUrl = resolveRedisUrl(config);
  if (redisUrl && !/^rediss?:\/\//i.test(redisUrl)) {
    throw new Error('REDIS_URL must start with redis:// or rediss://');
  }

  if (config.NODE_ENV === 'production' && !redisUrl) {
    throw new Error('REDIS_URL is required when NODE_ENV=production.');
  }

  const rawTtl = config.RBAC_CACHE_TTL;
  let rbacCacheTtl = DEFAULT_RBAC_CACHE_TTL;
  const ttlProvided =
    (typeof rawTtl === 'number' && !Number.isNaN(rawTtl)) ||
    (typeof rawTtl === 'string' && rawTtl.trim() !== '');
  if (ttlProvided) {
    const parsed = Number(rawTtl);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error('RBAC_CACHE_TTL must be a positive integer (seconds).');
    }
    rbacCacheTtl = parsed;
  }

  return {
    ...config,
    RBAC_CACHE_TTL: rbacCacheTtl,
    ...(redisUrl ? { REDIS_URL: redisUrl } : {}),
  };
}
