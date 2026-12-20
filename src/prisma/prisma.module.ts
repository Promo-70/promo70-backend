import { Global, Module } from '@nestjs/common';
import { AUDIT_RECORDER, PrismaAuditRecorder } from '../common/audit.js';
import { TransactionService } from '../common/transaction.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [
    PrismaService,
    TransactionService,
    { provide: AUDIT_RECORDER, useClass: PrismaAuditRecorder },
  ],
  exports: [PrismaService, TransactionService, AUDIT_RECORDER],
})
export class PrismaModule {}
