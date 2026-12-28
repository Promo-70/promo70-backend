import type { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { configureCors } from './common/cors.js';
import { helmetOptions } from './security/helmet.options.js';
import { parseTrustProxy } from './security/security.config.js';

/** HTTP setup shared by main.ts and the e2e suite: proxy trust, security headers and CORS. */
export function configureHttp(app: NestExpressApplication, config: ConfigService): void {
  // Behind Coolify's proxy, req.ip must be the client's address or every client shares one rate limit.
  const trustProxy = parseTrustProxy({ TRUST_PROXY: config.get('TRUST_PROXY') });
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);
  app.use(helmet(helmetOptions(config.get('NODE_ENV') === 'production')));
  // CORS_ORIGINS lists the allowed front-end origins; unset allows every origin.
  configureCors(app, config.get<string>('CORS_ORIGINS'));
}
