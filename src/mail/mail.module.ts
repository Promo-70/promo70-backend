import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LogMailTransport,
  MailModule as NestMailModule,
  SmtpTransport,
} from '@nestjs/mail';
import { DEFAULT_MAIL_FROM } from '../config/env.validation.js';
import { MailService } from './mail.service.js';

/**
 * Transactional email module built on `@nestjs/mail`.
 * Uses SMTP (e.g. Resend SMTP) when `MAIL_HOST` is configured, and falls back to
 * `LogMailTransport({ body: false })` in development/test so no emails are sent
 * and links/tokens are never written to logs.
 */
@Global()
@Module({
  imports: [
    NestMailModule.forRootAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const logger = new Logger('AppMailModule');
        const host = config.get<string>('MAIL_HOST')?.trim();
        const from = config.get<string>('MAIL_FROM')?.trim() || DEFAULT_MAIL_FROM;

        if (host) {
          const port = config.get<number>('MAIL_PORT') ?? 587;
          const user = config.get<string>('MAIL_USER')?.trim();
          const pass = config.get<string>('MAIL_PASSWORD');
          logger.log(`Using SMTP mail transport (${host}:${port})`);
          return {
            from,
            transport: new SmtpTransport({
              host,
              port,
              ...(user && pass ? { auth: { user, pass } } : {}),
            }),
          };
        }

        if (config.get<string>('NODE_ENV') === 'production') {
          throw new Error('MAIL_HOST is required when NODE_ENV=production.');
        }

        logger.log('Using LogMailTransport (MAIL_HOST not configured; body logging disabled)');
        return {
          from,
          retry: false,
          transport: new LogMailTransport({ body: false }),
        };
      },
    }),
  ],
  providers: [MailService],
  exports: [MailService],
})
export class AppMailModule {}
