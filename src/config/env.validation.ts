export const DEFAULT_RBAC_CACHE_TTL = 600;
export const DEFAULT_REFRESH_TOKEN_TTL = '30d';
export const DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL = '90d';

const DURATION_UNITS_MS: Record<string, number> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

/** Parses a duration string (e.g. "30d", "1h") or positive ms number into milliseconds. */
export function parseDurationMs(value: unknown, name: string): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`${name} must be a positive duration (e.g. "30d" or milliseconds).`);
    }
    return Math.round(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const ms = Number(trimmed);
      if (ms > 0) return ms;
    }
    const match = /^(\d+(?:\.\d+)?)(ms|s|m|h|d|w)$/.exec(trimmed);
    if (match) {
      const ms = Math.round(Number(match[1]) * DURATION_UNITS_MS[match[2]]);
      if (ms > 0) return ms;
    }
  }
  throw new Error(`${name} must be a positive duration (e.g. "30d", "90d", or milliseconds).`);
}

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

  const refreshTokenTtl =
    typeof config.AUTH_REFRESH_TOKEN_TTL === 'string' && config.AUTH_REFRESH_TOKEN_TTL.trim()
      ? config.AUTH_REFRESH_TOKEN_TTL.trim()
      : typeof config.AUTH_REFRESH_TOKEN_TTL === 'number'
        ? config.AUTH_REFRESH_TOKEN_TTL
        : DEFAULT_REFRESH_TOKEN_TTL;
  const refreshTokenTtlMs = parseDurationMs(refreshTokenTtl, 'AUTH_REFRESH_TOKEN_TTL');

  const refreshTokenAbsoluteTtl =
    typeof config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL === 'string' && config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL.trim()
      ? config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL.trim()
      : typeof config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL === 'number'
        ? config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL
        : DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL;
  const refreshTokenAbsoluteTtlMs = parseDurationMs(
    refreshTokenAbsoluteTtl,
    'AUTH_REFRESH_TOKEN_ABSOLUTE_TTL',
  );

  if (refreshTokenTtlMs > refreshTokenAbsoluteTtlMs) {
    throw new Error('AUTH_REFRESH_TOKEN_TTL must not exceed AUTH_REFRESH_TOKEN_ABSOLUTE_TTL.');
  }

  return {
    ...config,
    RBAC_CACHE_TTL: rbacCacheTtl,
    AUTH_REFRESH_TOKEN_TTL: refreshTokenTtl,
    AUTH_REFRESH_TOKEN_ABSOLUTE_TTL: refreshTokenAbsoluteTtl,
    ...(redisUrl ? { REDIS_URL: redisUrl } : {}),
  };
}
