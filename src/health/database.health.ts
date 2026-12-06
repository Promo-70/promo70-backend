import { Injectable, Logger } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class DatabaseHealthIndicator {
  private readonly logger = new Logger(DatabaseHealthIndicator.name);

  constructor(
    private readonly indicators: HealthIndicatorService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Pings the database with SELECT 1. The real error is logged; the response only
   * says the database is down, so connection details never reach the caller.
   */
  isHealthy(key: string) {
    return this.indicators
      .check(key)
      .attempt(async () => {
        try {
          await this.prisma.$queryRawUnsafe('SELECT 1');
        } catch (error) {
          this.logger.error('Database health check failed', { error: (error as Error).message });
          throw new Error('Database unreachable');
        }
      })
      .withTimeout('1500ms');
  }
}
