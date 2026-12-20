import { Injectable } from '@nestjs/common';
import { Prisma, type Purchase } from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  NewPurchase,
  PurchaseFilter,
  PurchasingRepository,
  RuleRow,
  SupplierRow,
} from './purchasing.repository.js';

@Injectable()
export class PrismaPurchasingRepository implements PurchasingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findRules(warehouseId: bigint | null): Promise<RuleRow[]> {
    const warehouse =
      warehouseId == null
        ? Prisma.empty
        : Prisma.sql`AND r.warehouse_id = ${warehouseId}`;
    // One query: available stock per rule (sellable locations of its warehouse) and pending per product
    const rows = await this.prisma.$queryRaw<
      Array<
        Omit<
          RuleRow,
          'minQty' | 'maxQty' | 'rotationIndex' | 'available' | 'pending'
        > &
          Record<
            'min_qty' | 'max_qty' | 'available' | 'pending',
            Prisma.Decimal
          > & { rotation_index: Prisma.Decimal | null }
      >
    >`
      SELECT r.id AS "ruleId", p.id AS "productId", p.public_id::text AS "productPublicId", p.name AS "productName",
             p.internal_sku AS "internalSku", r.warehouse_id AS "warehouseId", r.preferred_supplier_id AS "preferredSupplierId",
             r.min_qty, r.max_qty, r.rotation_index,
             COALESCE((SELECT SUM(q.qty_on_hand - q.qty_reserved) FROM "StockQuant" q
                       JOIN "StockLocation" l ON l.id = q.location_id
                       WHERE q.product_id = p.id AND q.condition = 'AVAILABLE' AND l.is_sellable AND l.warehouse_id = r.warehouse_id), 0) AS available,
             COALESCE((SELECT SUM(pl.ordered_qty - pl.received_qty) FROM "PurchaseLine" pl
                       JOIN "Purchase" pu ON pu.id = pl.purchase_id
                       WHERE pl.product_id = p.id AND pu.status IN ('APPROVED', 'PARTIALLY_RECEIVED')), 0) AS pending
      FROM "RepositionRule" r JOIN "Product" p ON p.id = r.product_id
      WHERE r.is_active AND p.is_active ${warehouse}
      ORDER BY p.name, r.id`;
    return rows.map((r) => ({
      ruleId: r.ruleId,
      productId: r.productId,
      productPublicId: r.productPublicId,
      productName: r.productName,
      internalSku: r.internalSku,
      warehouseId: r.warehouseId,
      preferredSupplierId: r.preferredSupplierId,
      minQty: r.min_qty.toString(),
      maxQty: r.max_qty.toString(),
      rotationIndex: r.rotation_index?.toString() ?? null,
      available: r.available.toString(),
      pending: r.pending.toString(),
    }));
  }

  findSupplier(id: bigint): Promise<SupplierRow | null> {
    return this.prisma.partner.findUnique({
      where: { id },
      select: { id: true, partnerType: true, isActive: true },
    });
  }

  async findActiveProductIds(ids: bigint[]): Promise<bigint[]> {
    const rows = await this.prisma.product.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  findCurrency(id: bigint) {
    return this.prisma.currency.findUnique({
      where: { id },
      select: { id: true, code: true },
    });
  }

  async findByPublicId(publicId: string, tx?: Tx) {
    const row = await (tx ?? this.prisma).purchase.findUnique({
      where: { publicId },
      include: { _count: { select: { purchaseLines: true } } },
    });
    if (!row) return null;
    const { _count, ...purchase } = row;
    return { ...purchase, lineCount: _count.purchaseLines };
  }

  async updateSupplierTerms(
    tx: Tx,
    id: bigint,
    data: {
      supplierLeadTimeDays?: number | null;
      supplierConditions?: string | null;
    },
  ) {
    await tx.$queryRaw`SELECT 1 FROM "Partner" WHERE id = ${id} FOR UPDATE`;
    const before = await tx.partner.findUniqueOrThrow({ where: { id } });
    const after = await tx.partner.update({
      where: { id },
      data: { ...data, updatedAt: new Date() },
    });
    return { before, after, publicId: after.publicId };
  }

  listSuppliers(skip: number, take: number) {
    return this.prisma.partner.findMany({
      where: { partnerType: { in: ['SUPPLIER', 'BOTH'] }, isActive: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  list(
    filter: PurchaseFilter,
    skip: number,
    take: number,
  ): Promise<Purchase[]> {
    return this.prisma.purchase.findMany({
      where: {
        status: filter.status ?? undefined,
        supplierId: filter.supplierId ?? undefined,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  async decide(
    tx: Tx,
    id: bigint,
    decision: {
      status: 'APPROVED' | 'REJECTED';
      reviewedBy: bigint;
      reviewReason: string | null;
    },
  ) {
    const now = new Date();
    const { count } = await tx.purchase.updateMany({
      where: { id, status: 'PENDING_APPROVAL' },
      data: { ...decision, reviewedAt: now, updatedAt: now },
    });
    return count === 1
      ? tx.purchase.findUniqueOrThrow({ where: { id } })
      : null;
  }

  async history(publicId: string) {
    const rows = await this.prisma.auditLog.findMany({
      where: { entityName: 'Purchase', entityPublicId: publicId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        action: true,
        userId: true,
        reason: true,
        oldValues: true,
        newValues: true,
        createdAt: true,
        user: { select: { username: true } },
      },
    });
    return rows.map(({ user, ...row }) => ({
      ...row,
      username: user?.username ?? null,
    }));
  }

  async nextOrderSequence(tx: Tx): Promise<bigint> {
    const [row] = await tx.$queryRaw<
      { value: bigint }[]
    >`SELECT nextval('purchase_order_number_seq') AS value`;
    return row.value;
  }

  create(tx: Tx, data: NewPurchase): Promise<Purchase> {
    const { lines, ...purchase } = data;
    return tx.purchase.create({
      data: {
        ...purchase,
        status: 'PENDING_APPROVAL',
        purchaseLines: {
          create: lines.map((l) => ({
            ...l,
            subtotalWithTaxUsd: l.subtotalUsd,
          })),
        },
      },
    });
  }
}
