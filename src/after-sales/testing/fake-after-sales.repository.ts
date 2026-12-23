import { Prisma, type WarrantyClaim } from '../../generated/prisma/client.js';
import type {
  AfterSalesRepository,
  NewWarrantyClaim,
  SaleLineForClaim,
  WarrantyClaimFilter,
} from '../after-sales.repository.js';

/** In-memory AfterSalesRepository for SC-01 unit tests. */
export class FakeAfterSalesRepository implements AfterSalesRepository {
  private seq = 1n;
  readonly saleLines = new Map<string, SaleLineForClaim>();
  readonly claims = new Map<string, WarrantyClaim>();
  readonly lockedSaleLineIds: bigint[] = [];

  seedSaleLine(line: SaleLineForClaim) {
    this.saleLines.set(line.publicId, line);
  }

  async findSaleLineForClaim(
    saleLinePublicId: string,
  ): Promise<SaleLineForClaim | null> {
    return this.saleLines.get(saleLinePublicId) ?? null;
  }

  async lockSaleLine(_tx: unknown, saleLineId: bigint): Promise<void> {
    this.lockedSaleLineIds.push(saleLineId);
  }

  async sumActiveClaimedQty(saleLineId: bigint): Promise<Prisma.Decimal> {
    let total = new Prisma.Decimal(0);
    for (const c of this.claims.values()) {
      if (c.saleLineId === saleLineId && c.status !== 'REJECTED') {
        total = total.plus(c.claimedQty);
      }
    }
    return total;
  }

  async nextClaimSequence(): Promise<bigint> {
    return BigInt(this.claims.size + 1);
  }

  async findClaimByPublicId(publicId: string): Promise<WarrantyClaim | null> {
    return this.claims.get(publicId) ?? null;
  }

  async createClaim(
    _tx: unknown,
    data: NewWarrantyClaim,
  ): Promise<WarrantyClaim> {
    const now = new Date();
    const row: WarrantyClaim = {
      id: this.seq++,
      publicId: data.publicId,
      claimNumber: data.claimNumber,
      saleId: data.saleId,
      saleLineId: data.saleLineId,
      customerId: data.customerId,
      productId: data.productId,
      claimedQty: new Prisma.Decimal(data.claimedQty),
      status: 'UNDER_REVIEW',
      customerDeclaredReason: data.customerDeclaredReason,
      evidenceUrls: data.evidenceUrls as unknown as Prisma.JsonValue,
      verifiedTechnicalCause: null,
      resolutionType: null,
      resolutionNotes: null,
      evaluatedBy: null,
      createdAt: now,
      resolvedAt: null,
      updatedAt: now,
    };
    this.claims.set(row.publicId, row);
    return row;
  }

  async listClaims(
    filter: WarrantyClaimFilter,
    skip: number,
    take: number,
  ): Promise<WarrantyClaim[]> {
    return [...this.claims.values()]
      .filter((c) =>
        filter.customerId === undefined || filter.customerId === null
          ? true
          : c.customerId === filter.customerId,
      )
      .filter((c) => (!filter.status ? true : c.status === filter.status))
      .slice(skip, skip + take);
  }
}
