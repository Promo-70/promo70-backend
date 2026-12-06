import { Public } from '@nestjs/authentication';
import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { DatabaseHealthIndicator } from './database.health.js';

/** Probes for infrastructure (load balancers, orchestrators, uptime monitors). */
@Public()
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
  ) {}

  /** Liveness: the process is up. Never touches dependencies, so a database outage does not trigger restarts. */
  @Get('health')
  live() {
    return { status: 'ok' };
  }

  /** Readiness: the service can handle traffic. 503 when a dependency is down or the app is shutting down. */
  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([() => this.database.isHealthy('database')]);
  }
}
