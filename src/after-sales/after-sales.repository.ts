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

export interface AfterSalesRepository {
  findSaleLineForClaim(
    saleLinePublicId: string,
    tx: Tx,
  ): Promise<SaleLineForClaim | null>;
  /** Acquires SELECT ... FOR UPDATE on SaleLine so concurrent claims serialize (RT-05). */
  lockSaleLine(tx: Tx, saleLineId: bigint): Promise<void>;
  /** Sum of claimedQty on non-REJECTED claims for this saleLine (RF-03). */
  sumActiveClaimedQty(saleLineId: bigint, tx: Tx): Promise<Prisma.Decimal>;
  /** Generates a correlative claim number inside the transaction (RT-04). */
  nextClaimSequence(tx: Tx): Promise<bigint>;
  findClaimByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<WarrantyClaim | null>;
  createClaim(tx: Tx, data: NewWarrantyClaim): Promise<WarrantyClaim>;
  listClaims(
    filter: WarrantyClaimFilter,
    skip: number,
    take: number,
  ): Promise<WarrantyClaim[]>;
}
