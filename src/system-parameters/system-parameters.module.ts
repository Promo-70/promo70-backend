import { Module } from '@nestjs/common';
import { PrismaSystemParametersRepository } from './prisma-system-parameters.repository.js';
import { SYSTEM_PARAMETERS_REPOSITORY } from './system-parameters.repository.js';
import { SystemParametersResolver } from './system-parameters.resolver.js';
import { SystemParameterService } from './system-parameters.service.js';

/** Business parameters (PL-17): typed reads for other modules, validated and audited changes. */
@Module({
  providers: [
    SystemParameterService,
    SystemParametersResolver,
    {
      provide: SYSTEM_PARAMETERS_REPOSITORY,
      useClass: PrismaSystemParametersRepository,
    },
  ],
  exports: [SystemParameterService],
})
export class SystemParametersModule {}
