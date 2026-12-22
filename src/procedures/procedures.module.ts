import { Module } from '@nestjs/common';
import { AssistantModule } from '../assistant/assistant.module.js';
import { PrismaProcedureRepository } from './prisma-procedure.repository.js';
import { PROCEDURE_REPOSITORY } from './procedure.repository.js';
import { ProcedureResolver } from './procedure.resolver.js';
import { ProcedureService } from './procedure.service.js';

/** Internal procedures, technical cases, and training material lookup (TH-01 / TH-02). */
@Module({
  imports: [AssistantModule],
  providers: [
    ProcedureService,
    ProcedureResolver,
    { provide: PROCEDURE_REPOSITORY, useClass: PrismaProcedureRepository },
  ],
  exports: [ProcedureService],
})
export class ProceduresModule {}
