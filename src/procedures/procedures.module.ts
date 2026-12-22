import { Module } from '@nestjs/common';
import { AssistantModule } from '../assistant/assistant.module.js';
import { PrismaProcedureRepository } from './prisma-procedure.repository.js';
import {
  NullProcedureIndexingGateway,
  PROCEDURE_INDEXING_GATEWAY,
} from './procedure-indexing.gateway.js';
import { PROCEDURE_REPOSITORY } from './procedure.repository.js';
import { ProcedureResolver } from './procedure.resolver.js';
import { ProcedureService } from './procedure.service.js';

/** Internal procedures, technical cases, training material, and supervised practices (TH-01 / TH-02). */
@Module({
  imports: [AssistantModule],
  providers: [
    ProcedureService,
    ProcedureResolver,
    { provide: PROCEDURE_REPOSITORY, useClass: PrismaProcedureRepository },
    { provide: PROCEDURE_INDEXING_GATEWAY, useClass: NullProcedureIndexingGateway },
  ],
  exports: [ProcedureService],
})
export class ProceduresModule {}
