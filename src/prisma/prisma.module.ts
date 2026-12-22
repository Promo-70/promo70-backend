import { Global, Module } from '@nestjs/common';
import { TransactionService } from '../common/transaction.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [PrismaService, TransactionService],
  exports: [PrismaService, TransactionService],
})
export class PrismaModule {}
