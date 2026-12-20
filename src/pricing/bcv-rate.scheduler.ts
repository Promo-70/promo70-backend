import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, SchedulerRegistry } from '@nestjs/schedule';
import { RateService } from './rate.service.js';

const JOB = 'bcv-rate-sync';

/**
 * Brings the BCV rate every hour from 8:00 to 22:00 (Caracas) and once at startup.
 *
 * The BCV publishes the next business day's rate in the afternoon; the hours before and after only
 * find the rate already saved, so they change nothing. If the page fails or changes, the error is
 * logged and the last saved rate stays in force (`registerRate` loads one by hand).
 *
 * Off when `BCV_SYNC_ENABLED=false` and under tests. With several instances each one runs it: the
 * per-date lock and unique index keep a single row.
 */
@Injectable()
export class BcvRateScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(BcvRateScheduler.name);

  constructor(
    private readonly rates: RateService,
    private readonly registry: SchedulerRegistry,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    if (!this.enabled()) {
      this.registry.deleteCronJob(JOB);
      return;
    }
    void this.sync();
  }

  @Cron('0 0 8-22 * * *', { name: JOB, timeZone: 'America/Caracas' })
  async sync(): Promise<void> {
    try {
      const { rate, created } = await this.rates.syncFromBcv();
      if (created) {
        this.logger.log('BCV rate saved', {
          rateValue: rate.rateValue.toString(),
          effectiveDate: rate.effectiveDate.toISOString(),
        });
      }
    } catch (error) {
      this.logger.warn(
        `BCV rate sync failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private enabled(): boolean {
    if (this.config.get<string>('NODE_ENV') === 'test') return false;
    return (
      this.config.get<string>('BCV_SYNC_ENABLED')?.trim().toLowerCase() !==
      'false'
    );
  }
}
