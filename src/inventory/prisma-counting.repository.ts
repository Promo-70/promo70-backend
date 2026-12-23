import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  quantKey,
  type CountFilter,
  type CountingRepository,
  type CountReview,
  type NewCount,
  type QuantQty,
} from './counting.repository.js';

const WITH_LINES = {
  stockInventoryCountLines: { orderBy: { id: 'asc' } },
} as const satisfies Prisma.StockInventoryCountInclude;

type Row = Prisma.StockInventoryCountGetPayload<{ include: typeof WITH_LINES }>;

@Injectable()
export class PrismaCountingRepository implements CountingRepository {
  constructor(private readonly prisma: PrismaService) {}

  location(id: bigint) {
    return this.prisma.stockLocation.findUnique({
      where: { id },
      select: {
        id: true,
        warehouseId: true,
        locationType: true,
        isActive: true,
      },
    });
  }

  async activeProducts(ids: bigint[]) {
    const rows = await this.prisma.product.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  async lotsOf(pairs: Array<{ productId: bigint; lotId: bigint }>) {
    if (!pairs.length) return new Set<bigint>();
    const rows = await this.prisma.lot.findMany({
      where: {
        OR: pairs.map((p) => ({ id: p.lotId, productId: p.productId })),
      },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  async findByPublicId(publicId: string, tx?: Tx) {
    const row = await (tx ?? this.prisma).stockInventoryCount.findUnique({
      where: { publicId },
      include: WITH_LINES,
    });
    return row && toCount(row);
  }

  list(filter: CountFilter, skip: number, take: number) {
    return this.prisma.stockInventoryCount.findMany({
      where: where(filter),
      orderBy: [{ countedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  count(filter: CountFilter) {
    return this.prisma.stockInventoryCount.count({ where: where(filter) });
  }

  lock(tx: Tx, id: bigint) {
    return lockRow(tx, 'StockInventoryCount', id);
  }

  async quants(
    tx: Tx,
    locationId: bigint,
    items: Array<{ productId: bigint; lotId: bigint | null }>,
    lock: boolean,
  ) {
    const result = new Map<string, QuantQty>();
    if (!items.length) return result;
    const productIds = [...new Set(items.map((i) => i.productId))];
    const rows = lock
      ? await tx.$queryRaw<
          Array<{
            product_id: bigint;
            lot_id: bigint | null;
            qty_on_hand: Prisma.Decimal;
            qty_reserved: Prisma.Decimal;
          }>
        >`SELECT product_id, lot_id, qty_on_hand, qty_reserved FROM "StockQuant"
          WHERE location_id = ${locationId} AND condition = 'AVAILABLE'
            AND product_id IN (${Prisma.join(productIds)})
          ORDER BY id FOR UPDATE`
      : (
          await tx.stockQuant.findMany({
            where: {
              locationId,
              condition: 'AVAILABLE',
              productId: { in: productIds },
            },
            select: {
              productId: true,
              lotId: true,
              qtyOnHand: true,
              qtyReserved: true,
            },
          })
        ).map((q) => ({
          product_id: q.productId,
          lot_id: q.lotId,
          qty_on_hand: q.qtyOnHand,
          qty_reserved: q.qtyReserved,
        }));
    for (const q of rows)
      result.set(quantKey(q.product_id, q.lot_id), {
        onHand: q.qty_on_hand.toString(),
        reserved: q.qty_reserved.toString(),
      });
    return result;
  }

  async create(tx: Tx, { lines, ...data }: NewCount) {
    const row = await tx.stockInventoryCount.create({
      data: { ...data, stockInventoryCountLines: { create: lines } },
      include: WITH_LINES,
    });
    return toCount(row);
  }

  async review(tx: Tx, id: bigint, data: CountReview) {
    const { count } = await tx.stockInventoryCount.updateMany({
      where: { id, status: 'PENDING_APPROVAL' },
      data: { ...data, updatedAt: data.reviewedAt },
    });
    return count === 1;
  }

  async setLineReason(tx: Tx, countId: bigint, reasonId: bigint) {
    await tx.stockInventoryCountLine.updateMany({
      where: { inventoryCountId: countId, differenceQty: { not: 0 } },
      data: { reasonId },
    });
  }

  async productCosts(tx: Tx, ids: bigint[]) {
    const rows = await tx.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, costUsd: true },
    });
    return new Map(rows.map((r) => [r.id, r.costUsd.toString()]));
  }
}

function where(filter: CountFilter): Prisma.StockInventoryCountWhereInput {
  return {
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.locationId != null ? { locationId: filter.locationId } : {}),
  };
}

function toCount({ stockInventoryCountLines, ...count }: Row) {
  return {
    ...count,
    lines: stockInventoryCountLines.map((l) => ({
      id: l.id,
      productId: l.productId,
      lotId: l.lotId,
      systemQty: l.systemQty.toString(),
      countedQty: l.countedQty.toString(),
      differenceQty: l.differenceQty.toString(),
    })),
  };
}
