import { Injectable } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  ParameterRecord,
  SystemParametersRepository,
} from './system-parameters.repository.js';

@Injectable()
export class PrismaSystemParametersRepository implements SystemParametersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByKey(key: string): Promise<ParameterRecord | null> {
    return this.prisma.systemParameter.findUnique({ where: { paramKey: key } });
  }

  list(skip: number, take: number): Promise<ParameterRecord[]> {
    return this.prisma.systemParameter.findMany({
      orderBy: { paramKey: 'asc' },
      skip,
      take,
    });
  }

  async lockByKey(tx: Tx, key: string): Promise<ParameterRecord | null> {
    await tx.$queryRaw`SELECT 1 FROM "SystemParameter" WHERE param_key = ${key} FOR UPDATE`;
    return tx.systemParameter.findUnique({ where: { paramKey: key } });
  }

  update(
    tx: Tx,
    id: bigint,
    value: string,
    userId: bigint,
  ): Promise<ParameterRecord> {
    return tx.systemParameter.update({
      where: { id },
      data: { paramValue: value, updatedBy: userId, updatedAt: new Date() },
    });
  }
}
