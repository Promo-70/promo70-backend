import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { PrismaModule } from '../prisma/prisma.module.js';
import { DatabaseHealthIndicator } from './database.health.js';
import { HealthController } from './health.controller.js';
import { RedisHealthIndicator } from './redis.health.js';

@Module({
  // On SIGTERM, /ready answers 503 for 2 s while traffic drains; then the HTTP server closes and only
  // then PostgreSQL and Redis disconnect (onApplicationShutdown), so requests in flight finish.
  imports: [TerminusModule.forRoot({ gracefulShutdownTimeoutMs: 2000 }), PrismaModule],
  controllers: [HealthController],
  providers: [DatabaseHealthIndicator, RedisHealthIndicator],
})
export class HealthModule {}
