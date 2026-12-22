import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaTechnicalSourceRepository } from './prisma-technical-source.repository.js';
import {
  PendingSourceIngestionGateway,
  SOURCE_INGESTION_GATEWAY,
} from './source-ingestion.gateway.js';
import { TECHNICAL_SOURCE_REPOSITORY } from './technical-source.repository.js';
import { TechnicalSourceResolver } from './technical-source.resolver.js';
import {
  TECHNICAL_SOURCE_OPTIONS,
  TechnicalSourceService,
  type TechnicalSourceOptions,
} from './technical-source.service.js';

/**
 * Technical sources for the assistant (SE-04). Files go to the storage disks of src/storage; the
 * indexing gateway is the AI team's (PendingSourceIngestionGateway until it is plugged in).
 */
@Module({
  providers: [
    TechnicalSourceService,
    TechnicalSourceResolver,
    {
      provide: TECHNICAL_SOURCE_REPOSITORY,
      useClass: PrismaTechnicalSourceRepository,
    },
    {
      provide: SOURCE_INGESTION_GATEWAY,
      useClass: PendingSourceIngestionGateway,
    },
    {
      provide: TECHNICAL_SOURCE_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): TechnicalSourceOptions => ({
        maxBytes: config.getOrThrow<number>('SOURCE_MAX_BYTES'),
      }),
    },
  ],
})
export class TechnicalSourcesModule {}
