import type helmet from 'helmet';

/**
 * Security headers (helmet). Outside production the Content-Security-Policy is left off: Apollo
 * Sandbox on GET /graphql loads its scripts from Apollo's CDN. The API only answers JSON, so in
 * production helmet's defaults apply unchanged.
 */
export function helmetOptions(production: boolean): Parameters<typeof helmet>[0] {
  return production ? {} : { contentSecurityPolicy: false, crossOriginEmbedderPolicy: false };
}
