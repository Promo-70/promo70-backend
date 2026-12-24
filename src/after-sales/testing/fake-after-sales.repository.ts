import {
  Prisma,
  type SaleStatus,
  type WarrantyClaim,
} from '../../generated/prisma/client.js';
import type {
  AfterSalesRepository,
  ClaimResolutionContext,
  NewWarrantyClaim,
  SaleLineForClaim,
  UpdateWarrantyClaimData,
  WarrantyClaimFilter,
} from '../after-sales.repository.js';

/** In-memory AfterSalesRepository for SC-01 and SC-02 unit tests. */
export class FakeAfterSalesRepository implements AfterSalesRepository {
  private seq = 1n;
  readonly saleLines = new Map<string, SaleLineForClaim>();
  readonly claims = new Map<string, WarrantyClaim>();
  readonly claimContexts = new Map<
    string,
    { salePublicId: string; unitPriceUsd: Prisma.Decimal }
  >();
  readonly pickings = new Map<
    string,
    { id: bigint; pickingType: string; warrantyClaimId: bigint | null }
  >();
  readonly invoices = new Map<
    string,
    { id: bigint; warrantyClaimId: bigint | null }
  >();
  readonly lockedSaleIds: bigint[] = [];
  readonly lockedSaleLineIds: bigint[] = [];
  readonly lockedClaimIds: bigint[] = [];
  /** Every lock, in order ("Sale:10", "WarrantyClaim:1"...), to check the lock order. */
  readonly locks: string[] = [];
  /** Status of each sale for resolutions (default CONFIRMED). */
  readonly saleStatuses = new Map<bigint, SaleStatus>();
  /** Units already received per claim id. */
  readonly returned = new Map<bigint, Prisma.Decimal>();
  /** Runs when a sale is locked: simulates what another transaction committed before the lock. */
  onLockSale?: (saleId: bigint) => void;

  seedSaleLine(line: SaleLineForClaim) {
    this.saleLines.set(line.publicId, line);
  }

  seedClaim(
    claim: WarrantyClaim,
    ctx: { salePublicId: string; unitPriceUsd: string | Prisma.Decimal } = {
      salePublicId: '01950000-0000-7000-8000-000000000099',
      unitPriceUsd: '50.00',
    },
  ) {
    this.claims.set(claim.publicId, claim);
    this.claimContexts.set(claim.publicId, {
      salePublicId: ctx.salePublicId,
      unitPriceUsd: new Prisma.Decimal(ctx.unitPriceUsd),
    });
  }

  async findSaleLineForClaim(
    saleLinePublicId: string,
  ): Promise<SaleLineForClaim | null> {
    return this.saleLines.get(saleLinePublicId) ?? null;
  }

  async lockSale(_tx: unknown, saleId: bigint): Promise<void> {
    this.lockedSaleIds.push(saleId);
    this.locks.push(`Sale:${saleId}`);
    this.onLockSale?.(saleId);
  }

  async lockSaleLine(_tx: unknown, saleLineId: bigint): Promise<void> {
    this.lockedSaleLineIds.push(saleLineId);
    this.locks.push(`SaleLine:${saleLineId}`);
  }

  async lockClaim(_tx: unknown, claimId: bigint): Promise<void> {
    this.lockedClaimIds.push(claimId);
    this.locks.push(`WarrantyClaim:${claimId}`);
  }

  async returnedQty(claimId: bigint): Promise<Prisma.Decimal> {
    return this.returned.get(claimId) ?? new Prisma.Decimal(0);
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

  async findClaimWithContext(
    publicId: string,
  ): Promise<ClaimResolutionContext | null> {
    const claim = this.claims.get(publicId);
    if (!claim) return null;
    const ctx = this.claimContexts.get(publicId) ?? {
      salePublicId: '01950000-0000-7000-8000-000000000099',
      unitPriceUsd: new Prisma.Decimal('50.00'),
    };
    return {
      claim,
      salePublicId: ctx.salePublicId,
      saleStatus: this.saleStatuses.get(claim.saleId) ?? 'CONFIRMED',
      unitPriceUsd: ctx.unitPriceUsd,
    };
  }

  async findPickingByPublicId(publicId: string) {
    return this.pickings.get(publicId) ?? null;
  }

  async findInvoiceByPublicId(publicId: string) {
    return this.invoices.get(publicId) ?? null;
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

  async updateClaim(
    _tx: unknown,
    claimId: bigint,
    data: UpdateWarrantyClaimData,
  ): Promise<WarrantyClaim> {
    for (const [key, claim] of this.claims.entries()) {
      if (claim.id === claimId) {
        const updated: WarrantyClaim = {
          ...claim,
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.verifiedTechnicalCause !== undefined
            ? { verifiedTechnicalCause: data.verifiedTechnicalCause }
            : {}),
          ...(data.resolutionType !== undefined
            ? { resolutionType: data.resolutionType }
            : {}),
          ...(data.resolutionNotes !== undefined
            ? { resolutionNotes: data.resolutionNotes }
            : {}),
          ...(data.evaluatedBy !== undefined
            ? { evaluatedBy: data.evaluatedBy }
            : {}),
          ...(data.resolvedAt !== undefined
            ? { resolvedAt: data.resolvedAt }
            : {}),
          updatedAt: data.updatedAt,
        };
        this.claims.set(key, updated);
        return updated;
      }
    }
    throw new Error(`Claim ${claimId} not found`);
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
