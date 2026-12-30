import { parseDurationMs } from '../config/env.validation.js';

/** Requests per window a signed-in user (or an anonymous IP) may make (PL-02 hardening). */
export const DEFAULT_RATE_LIMIT_MAX = 600;
/** Sign-in, sign-up and password-reset attempts per window from one IP. */
export const DEFAULT_RATE_LIMIT_AUTH_MAX = 20;
/** Length of the rate-limit window. */
export const DEFAULT_RATE_LIMIT_TTL = '60s';
/** Deepest selection set a GraphQL operation may nest. */
export const DEFAULT_GRAPHQL_MAX_DEPTH = 10;
/** Most fields (fragments expanded) one GraphQL operation may select. */
export const DEFAULT_GRAPHQL_MAX_FIELDS = 500;
/** Most aliased fields one GraphQL operation may carry (aliases multiply the work of one request). */
export const DEFAULT_GRAPHQL_MAX_ALIASES = 30;
/** Name the service reports to NestJS Observe. */
export const DEFAULT_OBSERVE_SERVICE_ID = 'karsys-api';

export interface RateLimitSettings {
  enabled: boolean;
  ttlMs: number;
  max: number;
  authMax: number;
}

export interface GraphqlLimitSettings {
  maxDepth: number;
  maxFields: number;
  maxAliases: number;
}

type Env = Record<string, unknown>;

function text(env: Env, name: string): string {
  const value = env[name];
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return typeof value === 'string' ? value.trim() : '';
}

function positive(env: Env, name: string, fallback: number): number {
  const raw = text(env, name);
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`);
  return value;
}

function flag(env: Env, name: string, fallback: boolean): boolean {
  const raw = text(env, name).toLowerCase();
  if (!raw) return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`${name} must be true or false.`);
}

/**
 * Rate limiting. On by default; the unit and e2e suites (NODE_ENV=test) turn it off unless
 * RATE_LIMIT_ENABLED=true, since they sign in many times from one address.
 */
export function rateLimitSettings(env: Env): RateLimitSettings {
  const ttl = text(env, 'RATE_LIMIT_TTL') || DEFAULT_RATE_LIMIT_TTL;
  return {
    enabled: flag(env, 'RATE_LIMIT_ENABLED', env.NODE_ENV !== 'test'),
    ttlMs: parseDurationMs(ttl, 'RATE_LIMIT_TTL'),
    max: positive(env, 'RATE_LIMIT_MAX', DEFAULT_RATE_LIMIT_MAX),
    authMax: positive(env, 'RATE_LIMIT_AUTH_MAX', DEFAULT_RATE_LIMIT_AUTH_MAX),
  };
}

export function graphqlLimitSettings(env: Env): GraphqlLimitSettings {
  return {
    maxDepth: positive(env, 'GRAPHQL_MAX_DEPTH', DEFAULT_GRAPHQL_MAX_DEPTH),
    maxFields: positive(env, 'GRAPHQL_MAX_FIELDS', DEFAULT_GRAPHQL_MAX_FIELDS),
    maxAliases: positive(env, 'GRAPHQL_MAX_ALIASES', DEFAULT_GRAPHQL_MAX_ALIASES),
  };
}

/**
 * TRUST_PROXY, Express's `trust proxy`: empty trusts no proxy (req.ip is the socket address);
 * `true`, a hop count (`1` behind Coolify's Traefik) or a comma-separated list of addresses/subnets.
 * Without it behind a proxy every client shares the proxy's address and its rate limit.
 */
export function parseTrustProxy(env: Env): boolean | number | string[] | undefined {
  const raw = text(env, 'TRUST_PROXY');
  if (!raw || raw.toLowerCase() === 'false') return undefined;
  if (raw.toLowerCase() === 'true') return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  const list = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (list.some((part) => !/^[\w.:/[\]-]+$/.test(part))) {
    throw new Error('TRUST_PROXY must be true, a hop count or a comma-separated list of addresses.');
  }
  return list;
}

export interface ObserveSettings {
  enabled: boolean;
  appKey: string;
  appSecret: string;
  serviceId: string;
}

/**
 * NestJS Observe reports only in production and only once linked (OBSERVE_APP_KEY and
 * OBSERVE_APP_SECRET set): without the pair it records and sends nothing.
 */
export function observeSettings(env: Env): ObserveSettings {
  const appKey = text(env, 'OBSERVE_APP_KEY');
  const appSecret = text(env, 'OBSERVE_APP_SECRET');
  if (Boolean(appKey) !== Boolean(appSecret)) {
    throw new Error('OBSERVE_APP_KEY and OBSERVE_APP_SECRET must be set together.');
  }
  return {
    enabled: env.NODE_ENV === 'production' && Boolean(appKey && appSecret),
    appKey,
    appSecret,
    serviceId: text(env, 'OBSERVE_SERVICE_ID') || DEFAULT_OBSERVE_SERVICE_ID,
  };
}

/** Validates every security variable at boot so a typo stops the app instead of weakening it. */
export function validateSecurity(env: Env): Env {
  const rate = rateLimitSettings(env);
  const gql = graphqlLimitSettings(env);
  parseTrustProxy(env);
  const observe = observeSettings(env);
  return {
    RATE_LIMIT_ENABLED: rate.enabled,
    RATE_LIMIT_TTL: text(env, 'RATE_LIMIT_TTL') || DEFAULT_RATE_LIMIT_TTL,
    RATE_LIMIT_MAX: rate.max,
    RATE_LIMIT_AUTH_MAX: rate.authMax,
    GRAPHQL_MAX_DEPTH: gql.maxDepth,
    GRAPHQL_MAX_FIELDS: gql.maxFields,
    GRAPHQL_MAX_ALIASES: gql.maxAliases,
    OBSERVE_SERVICE_ID: observe.serviceId,
  };
}
