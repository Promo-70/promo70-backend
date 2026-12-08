import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

const ALLOWED_METHODS = ['GET', 'HEAD', 'POST', 'OPTIONS'];
const ALLOWED_HEADERS = [
  'Content-Type',
  'Authorization',
  'x-lang',
  'Accept-Language',
  'apollo-require-preflight',
  'x-apollo-operation-name',
];

export const parseCorsOrigins = (raw: string | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0);

/**
 * Builds CORS options from environment variables so no environment-specific URLs
 * are hardcoded in source:
 * - If `CORS_ORIGINS` is set (comma-separated), only those origins are allowed.
 * - If `CORS_ORIGINS=*`, all origins are allowed without credentials.
 * - If `CORS_ORIGINS` is unset/empty:
 *   - outside production: reflects the request origin for local development;
 *   - in production: denies cross-origin requests by default.
 */
export const corsOptions = (env: NodeJS.ProcessEnv = process.env): CorsOptions => {
  const origins = parseCorsOrigins(env.CORS_ORIGINS);

  if (origins.includes('*')) {
    return {
      origin: '*',
      methods: ALLOWED_METHODS,
      allowedHeaders: ALLOWED_HEADERS,
      credentials: false,
      optionsSuccessStatus: 204,
    };
  }

  if (origins.length > 0) {
    return {
      origin: origins,
      methods: ALLOWED_METHODS,
      allowedHeaders: ALLOWED_HEADERS,
      credentials: true,
      optionsSuccessStatus: 204,
    };
  }

  const isProduction = env.NODE_ENV === 'production';

  return {
    origin: !isProduction,
    methods: ALLOWED_METHODS,
    allowedHeaders: ALLOWED_HEADERS,
    credentials: !isProduction,
    optionsSuccessStatus: 204,
  };
};
