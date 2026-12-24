import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RbacModule } from '../rbac/rbac.module.js';
import { FirebasePushGateway } from './firebase-push.gateway.js';
import { LogPushGateway } from './log-push.gateway.js';
import { NOTIFICATIONS_REPOSITORY } from './notifications.repository.js';
import { NotificationsResolver } from './notifications.resolver.js';
import { NotificationService } from './notifications.service.js';
import { PrismaNotificationsRepository } from './prisma-notifications.repository.js';
import { PUSH_GATEWAY } from './push-gateway.js';

@Global()
@Module({
  imports: [RbacModule],
  providers: [
    NotificationService,
    NotificationsResolver,
    {
      provide: NOTIFICATIONS_REPOSITORY,
      useClass: PrismaNotificationsRepository,
    },
    {
      provide: PUSH_GATEWAY,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const json = config.get<string>('FIREBASE_SERVICE_ACCOUNT_JSON');
        const path = config.get<string>('FIREBASE_SERVICE_ACCOUNT_PATH');
        if (json || path) {
          return new FirebasePushGateway({
            serviceAccountJson: json,
            serviceAccountPath: path,
          });
        }
        const logger = new Logger('NotificationsModule');
        logger.warn(
          'FIREBASE_SERVICE_ACCOUNT_JSON not set — using LogPushGateway (development/test only).',
        );
        return new LogPushGateway();
      },
    },
  ],
  exports: [NotificationService, PUSH_GATEWAY],
})
export class NotificationsModule {}
