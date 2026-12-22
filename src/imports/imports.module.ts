import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { IMPORTS_REPOSITORY } from './imports.repository.js';
import { ImportsResolver } from './imports.resolver.js';
import {
  IMPORTS_OPTIONS,
  ImportsService,
  type ImportsOptions,
} from './imports.service.js';
import { PrismaImportsRepository } from './prisma-imports.repository.js';
import { IMPORT_STRATEGIES } from './strategies/import-strategy.js';
import { ProductsStrategy } from './strategies/products.strategy.js';

/**
 * Template imports (PL-19). Phase 1: PRODUCTS. CARS, COMPATIBILITIES, PARTNERS and PRICES (phase 2)
 * and INITIAL_STOCK on InventoryService (phase 3) are added as strategies in IMPORT_STRATEGIES.
 */
@Module({
  imports: [SystemParametersModule],
  providers: [
    ImportsService,
    ImportsResolver,
    ProductsStrategy,
    { provide: IMPORTS_REPOSITORY, useClass: PrismaImportsRepository },
    {
      provide: IMPORT_STRATEGIES,
      inject: [ProductsStrategy],
      useFactory: (products: ProductsStrategy) => [products],
    },
    {
      provide: IMPORTS_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): ImportsOptions => ({
        maxBytes: config.getOrThrow<number>('IMPORT_MAX_BYTES'),
        transactionTimeoutMs: config.getOrThrow<number>(
          'IMPORT_TRANSACTION_TIMEOUT_MS',
        ),
      }),
    },
  ],
})
export class ImportsModule {}
