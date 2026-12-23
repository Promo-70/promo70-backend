import { Module } from '@nestjs/common';
import { StockModule } from '../stock/stock.module.js';
import {
  ASSISTANT_GATEWAY,
  NullAssistantGateway,
} from './assistant.gateway.js';
import { ASSISTANT_REPOSITORY } from './assistant.repository.js';
import { AssistantResolver } from './assistant.resolver.js';
import { AssistantService } from './assistant.service.js';
import { PrismaAssistantRepository } from './prisma-assistant.repository.js';

/** Parts assistant (SE-02). Swap NullAssistantGateway for the AI team's implementation when it is ready. */
@Module({
  imports: [StockModule],
  providers: [
    AssistantService,
    AssistantResolver,
    { provide: ASSISTANT_GATEWAY, useClass: NullAssistantGateway },
    { provide: ASSISTANT_REPOSITORY, useClass: PrismaAssistantRepository },
  ],
  exports: [ASSISTANT_GATEWAY],
})
export class AssistantModule {}
