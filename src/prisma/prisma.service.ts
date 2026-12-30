import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

/** Work that must finish while the database is still connected (e.g. pushes in flight on shutdown). */
export type BeforeDisconnectHook = () => Promise<void>;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(PrismaService.name);
  private readonly beforeDisconnectHooks: BeforeDisconnectHook[] = [];

  constructor(config: ConfigService) {
    const connectionString = config.getOrThrow<string>('DATABASE_URL');
    super({ adapter: new PrismaPg({ connectionString }) });
  }

  async onModuleInit() {
    await this.$connect();
  }

  /**
   * Registers work to await before `$disconnect()` on shutdown. The order between modules'
   * `onApplicationShutdown` hooks is not guaranteed, so a service that still needs the database
   * while it drains registers here. Hooks should bound their own wait; a failing hook is logged and
   * never blocks the disconnect.
   */
  beforeDisconnect(hook: BeforeDisconnectHook): void {
    this.beforeDisconnectHooks.push(hook);
  }

  /**
   * Disconnects last. Nest's shutdown runs onModuleDestroy, then beforeApplicationShutdown (Terminus
   * answers 503 on /ready for 2 s while traffic drains), then closes the HTTP server, then
   * onApplicationShutdown: requests still in flight during the drain keep their database.
   */
  async onApplicationShutdown() {
    const results = await Promise.allSettled(
      this.beforeDisconnectHooks.map((hook) => hook()),
    );
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.error(
          `Shutdown hook failed before disconnecting: ${String(result.reason)}`,
        );
      }
    }
    await this.$disconnect();
  }
}
