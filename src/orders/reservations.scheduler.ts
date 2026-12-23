import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression, SchedulerRegistry } from '@nestjs/schedule';
import { ReservationsService } from './reservations.service.js';

const JOB = 'reservation-expiry';

/**
 * Releases reservations whose RESERVATION_TTL_MINUTES ran out without a verified payment, every
 * minute (reason EXPIRED, audited with a null user). Several instances may run it: each release
 * needs the reservation still ACTIVE and locks the order, so the second finds nothing.
 * Off under tests.
 */
@Injectable()
export class ReservationsScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReservationsScheduler.name);

  constructor(
    private readonly reservations: ReservationsService,
    private readonly registry: SchedulerRegistry,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get<string>('NODE_ENV') === 'test')
      this.registry.deleteCronJob(JOB);
  }

  @Cron(CronExpression.EVERY_MINUTE, { name: JOB })
  async run(): Promise<void> {
    try {
      const released = await this.reservations.releaseExpired();
      if (released)
        this.logger.log('Expired reservations released', { released });
    } catch (error) {
      this.logger.error(
        `Reservation expiry failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
