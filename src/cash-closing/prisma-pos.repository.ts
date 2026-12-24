import { Injectable } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACTIVE_SESSION_STATUSES,
  type NewPos,
  type PosChange,
  type PosRepository,
  type PosSessionFilterData,
} from './pos.repository.js';

@Injectable()
export class PrismaPosRepository implements PosRepository {
  constructor(private readonly prisma: PrismaService) {}

  listPos(isActive: boolean | null, skip: number, take: number) {
    return this.prisma.pOS.findMany({
      where: isActive === null ? {} : { isActive },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  findPosByPublicId(publicId: string, tx?: Tx) {
    return (tx ?? this.prisma).pOS.findUnique({ where: { publicId } });
  }

  async lockPos(tx: Tx, posId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "POS" WHERE id = ${posId} FOR UPDATE`;
  }

  async warehouseIsActive(warehouseId: bigint, tx?: Tx): Promise<boolean> {
    const row = await (tx ?? this.prisma).warehouse.findUnique({
      where: { id: warehouseId },
      select: { isActive: true },
    });
    return row?.isActive === true;
  }

  createPos(tx: Tx, data: NewPos) {
    return tx.pOS.create({ data });
  }

  updatePos(tx: Tx, posId: bigint, data: PosChange) {
    return tx.pOS.update({
      where: { id: posId },
      data: { ...data, updatedAt: new Date() },
    });
  }

  activeSessionOfPos(tx: Tx, posId: bigint) {
    return tx.pOSSession.findFirst({
      where: { posId, status: { in: [...ACTIVE_SESSION_STATUSES] } },
    });
  }

  activeSessionOfCashier(cashierId: bigint, tx?: Tx) {
    return (tx ?? this.prisma).pOSSession.findFirst({
      where: { cashierId, status: { in: [...ACTIVE_SESSION_STATUSES] } },
    });
  }

  createSession(
    tx: Tx,
    data: { posId: bigint; cashierId: bigint; openedAt: Date },
  ) {
    return tx.pOSSession.create({
      data: { ...data, status: 'OPEN', updatedAt: data.openedAt },
    });
  }

  listSessions(filter: PosSessionFilterData, skip: number, take: number) {
    return this.prisma.pOSSession.findMany({
      where: {
        ...(filter.posId !== undefined ? { posId: filter.posId } : {}),
        ...(filter.cashierId !== undefined
          ? { cashierId: filter.cashierId }
          : {}),
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.openedFrom || filter.openedTo
          ? {
              openedAt: {
                ...(filter.openedFrom ? { gte: filter.openedFrom } : {}),
                ...(filter.openedTo ? { lte: filter.openedTo } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }
}
