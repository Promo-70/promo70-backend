import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import { Prisma, type WarrantyClaim } from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AfterSalesRepository,
  NewWarrantyClaim,
  SaleLineForClaim,
  WarrantyClaimFilter,
} from './after-sales.repository.js';

const CLAIM_NUMBER_LOCK_KEY = 700_101n;

@Injectable()
export class PrismaAfterSalesRepository implements AfterSalesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findSaleLineForClaim(
    saleLinePublicId: string,
    tx: Tx,
  ): Promise<SaleLineForClaim | null> {
    const row = await tx.saleLine.findUnique({
      where: { publicId: saleLinePublicId },
      select: {
        id: true,
        publicId: true,
        saleId: true,
        productId: true,
        qty: true,
        sale: {
          select: {
            publicId: true,
            customerId: true,
            status: true,
            deliveredAt: true,
            confirmedAt: true,
          },
        },
        product: {
          select: {
            category: { select: { warrantyCoverageDays: true } },
          },
        },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      publicId: row.publicId,
      saleId: row.saleId,
      salePublicId: row.sale.publicId,
      saleCustomerId: row.sale.customerId,
      saleStatus: row.sale.status,
      deliveredAt: row.sale.deliveredAt,
      confirmedAt: row.sale.confirmedAt,
      productId: row.productId,
      warrantyCoverageDays: row.product.category.warrantyCoverageDays,
      boughtQty: row.qty,
    };
  }

  lockSale(tx: Tx, saleId: bigint): Promise<void> {
    return lockRow(tx, 'Sale', saleId);
  }

  async lockSaleLine(tx: Tx, saleLineId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "SaleLine" WHERE id = ${saleLineId} FOR UPDATE`;
  }

  async lockClaim(tx: Tx, claimId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "WarrantyClaim" WHERE id = ${claimId} FOR UPDATE`;
  }

  async sumActiveClaimedQty(
    saleLineId: bigint,
    tx: Tx,
  ): Promise<Prisma.Decimal> {
    const agg = await tx.warrantyClaim.aggregate({
      where: {
        saleLineId,
        status: { not: 'REJECTED' },
      },
      _sum: { claimedQty: true },
    });
    return new Prisma.Decimal(agg._sum.claimedQty ?? 0);
  }

  async nextClaimSequence(tx: Tx): Promise<bigint> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLAIM_NUMBER_LOCK_KEY})`;
    const [row] = await tx.$queryRaw<
      Array<{ next_seq: bigint }>
    >`SELECT COALESCE(MAX(id), 0) + 1 AS next_seq FROM "WarrantyClaim"`;
    return row.next_seq;
  }

  findClaimByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<WarrantyClaim | null> {
    const client = tx ?? this.prisma;
    return client.warrantyClaim.findUnique({ where: { publicId } });
  }

  async findClaimWithContext(publicId: string, tx: Tx) {
    const row = await tx.warrantyClaim.findUnique({
      where: { publicId },
      include: {
        sale: { select: { publicId: true, status: true } },
        saleLine: { select: { unitPriceUsd: true } },
      },
    });
    if (!row) return null;
    const { sale, saleLine, ...claim } = row;
    return {
      claim,
      salePublicId: sale.publicId,
      saleStatus: sale.status,
      unitPriceUsd: saleLine.unitPriceUsd,
    };
  }

  async returnedQty(claimId: bigint, tx: Tx): Promise<Prisma.Decimal> {
    const agg = await tx.stockMove.aggregate({
      where: {
        picking: {
          warrantyClaimId: claimId,
          pickingType: 'INCOMING_RETURN',
          status: { not: 'CANCELLED' },
        },
      },
      _sum: { doneQty: true },
    });
    return new Prisma.Decimal(agg._sum.doneQty ?? 0);
  }

  findPickingByPublicId(publicId: string, tx: Tx) {
    return tx.stockPicking.findUnique({
      where: { publicId },
      select: { id: true, pickingType: true, warrantyClaimId: true },
    });
  }

  findInvoiceByPublicId(publicId: string, tx: Tx) {
    return tx.invoice.findUnique({
      where: { publicId },
      select: { id: true, warrantyClaimId: true },
    });
  }

  updateClaim(
    tx: Tx,
    claimId: bigint,
    data: {
      status?: WarrantyClaim['status'];
      verifiedTechnicalCause?: string;
      resolutionType?: string;
      resolutionNotes?: string;
      evaluatedBy?: bigint;
      resolvedAt?: Date;
      updatedAt: Date;
    },
  ): Promise<WarrantyClaim> {
    return tx.warrantyClaim.update({
      where: { id: claimId },
      data,
    });
  }

  createClaim(tx: Tx, data: NewWarrantyClaim): Promise<WarrantyClaim> {
    return tx.warrantyClaim.create({
      data: {
        publicId: data.publicId,
        claimNumber: data.claimNumber,
        saleId: data.saleId,
        saleLineId: data.saleLineId,
        customerId: data.customerId,
        productId: data.productId,
        claimedQty: data.claimedQty,
        status: 'UNDER_REVIEW',
        customerDeclaredReason: data.customerDeclaredReason,
        evidenceUrls: data.evidenceUrls,
      },
    });
  }

  listClaims(
    filter: WarrantyClaimFilter,
    skip: number,
    take: number,
  ): Promise<WarrantyClaim[]> {
    return this.prisma.warrantyClaim.findMany({
      where: {
        ...(filter.customerId !== undefined && filter.customerId !== null
          ? { customerId: filter.customerId }
          : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }
}
