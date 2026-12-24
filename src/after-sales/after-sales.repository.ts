import type {
  Prisma,
  SaleStatus,
  WarrantyClaim,
  WarrantyStatus,
} from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';

export const AFTER_SALES_REPOSITORY = Symbol('AFTER_SALES_REPOSITORY');

export interface SaleLineForClaim {
  id: bigint;
  publicId: string;
  saleId: bigint;
  salePublicId: string;
  saleCustomerId: bigint;
  saleStatus: SaleStatus;
  deliveredAt: Date | null;
  confirmedAt: Date | null;
  productId: bigint;
  warrantyCoverageDays: number;
  boughtQty: Prisma.Decimal;
}

export interface NewWarrantyClaim {
  publicId: string;
  claimNumber: string;
  saleId: bigint;
  saleLineId: bigint;
  customerId: bigint;
  productId: bigint;
  claimedQty: string;
  customerDeclaredReason: string;
  evidenceUrls: string[];
}

export interface WarrantyClaimFilter {
  customerId?: bigint | null;
  status?: WarrantyStatus | null;
}

export interface ClaimResolutionContext {
  claim: WarrantyClaim;
  salePublicId: string;
  saleStatus: SaleStatus;
  unitPriceUsd: Prisma.Decimal;
}

export interface UpdateWarrantyClaimData {
  status?: WarrantyStatus;
  verifiedTechnicalCause?: string;
  resolutionType?: string;
  resolutionNotes?: string;
  evaluatedBy?: bigint;
  resolvedAt?: Date;
  updatedAt: Date;
}

export interface AfterSalesRepository {
  findSaleLineForClaim(
    saleLinePublicId: string,
    tx: Tx,
  ): Promise<SaleLineForClaim | null>;
  /**
   * Acquires SELECT ... FOR UPDATE on the Sale. Opening and resolving a claim lock the sale first,
   * as the annulment of the sale does (GC-10), so a claim and an annulment never interleave.
   */
  lockSale(tx: Tx, saleId: bigint): Promise<void>;
  /** Acquires SELECT ... FOR UPDATE on SaleLine so concurrent claims serialize (RT-05). */
  lockSaleLine(tx: Tx, saleLineId: bigint): Promise<void>;
  /** Acquires SELECT ... FOR UPDATE on WarrantyClaim so concurrent transitions serialize (SC-02 RT-06). */
  lockClaim(tx: Tx, claimId: bigint): Promise<void>;
  /** Sum of claimedQty on non-REJECTED claims for this saleLine (RF-03). */
  sumActiveClaimedQty(saleLineId: bigint, tx: Tx): Promise<Prisma.Decimal>;
  /** Generates a correlative claim number inside the transaction (RT-04). */
  nextClaimSequence(tx: Tx): Promise<bigint>;
  findClaimByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<WarrantyClaim | null>;
  findClaimWithContext(
    publicId: string,
    tx: Tx,
  ): Promise<ClaimResolutionContext | null>;
  /** Units already received on the claim's INCOMING_RETURN pickings (not cancelled). */
  returnedQty(claimId: bigint, tx: Tx): Promise<Prisma.Decimal>;
  findPickingByPublicId(
    publicId: string,
    tx: Tx,
  ): Promise<{ id: bigint; pickingType: string; warrantyClaimId: bigint | null } | null>;
  findInvoiceByPublicId(
    publicId: string,
    tx: Tx,
  ): Promise<{ id: bigint; warrantyClaimId: bigint | null } | null>;
  createClaim(tx: Tx, data: NewWarrantyClaim): Promise<WarrantyClaim>;
  updateClaim(
    tx: Tx,
    claimId: bigint,
    data: UpdateWarrantyClaimData,
  ): Promise<WarrantyClaim>;
  listClaims(
    filter: WarrantyClaimFilter,
    skip: number,
    take: number,
  ): Promise<WarrantyClaim[]>;
}
