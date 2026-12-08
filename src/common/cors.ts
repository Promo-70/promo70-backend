import type { INestApplication } from '@nestjs/common';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

/** Headers the front ends send: JSON body, bearer token and Apollo's CSRF preflight header. */
const ALLOWED_HEADERS = ['content-type', 'authorization', 'apollo-require-preflight', 'x-apollo-operation-name', 'x-lang', 'accept-language'];

/**
 * Parses CORS_ORIGINS: a comma-separated list of origins (`https://app.example.com,http://localhost:5173`).
 * Empty or unset allows every origin (the request's origin is echoed back).
 */
export function parseCorsOrigins(value: string | undefined): true | string[] {
  const origins = (value ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0);
  return origins.length > 0 ? origins : true;
}

export function buildCorsOptions(value: string | undefined): CorsOptions {
  return {
    origin: parseCorsOrigins(value),
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ALLOWED_HEADERS,
    maxAge: 600,
  };
}

export function configureCors(app: INestApplication, value: string | undefined): void {
  app.enableCors(buildCorsOptions(value));
}
