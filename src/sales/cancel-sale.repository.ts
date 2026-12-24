import type { Tx } from '../common/transaction.js';
import type {
  Invoice,
  Sale,
  WarrantyStatus,
} from '../generated/prisma/client.js';

export const CANCEL_SALE_REPOSITORY = Symbol('CANCEL_SALE_REPOSITORY');

export interface ActiveReservation {
  id: bigint;
  productId: bigint;
  locationId: bigint;
  qty: string;
}

export interface InvoiceLineRow {
  productId: bigint;
  qty: string;
  unitPriceUsd: string;
  subtotalUsd: string;
  taxAmountUsd: string;
  totalUsd: string;
}

export type InvoiceWithLines = Invoice & { lines: InvoiceLineRow[] };

export interface NewCreditNote {
  publicId: string;
  documentNumber: string;
  parentId: bigint;
  saleId: bigint;
  warrantyClaimId?: bigint | null;
  partnerId: bigint;
  issueDate: Date;
  rateId: bigint;
  rate: string;
  totalUsd: string;
  totalVes: string;
  lines: InvoiceLineRow[];
}

/** A warranty claim of the sale (SC-02), as the annulment needs it. */
export interface SaleClaim {
  saleLineId: bigint;
  status: WarrantyStatus;
  resolutionType: string | null;
  claimedQty: string;
}

export interface SaleAnnulment {
  cancelledBy: bigint;
  cancelReason: string;
  cancelledAt: Date;
}

/** Data access of the annulment of a confirmed sale (GC-10). */
export interface CancelSaleRepository {
  findByPublicId(publicId: string): Promise<Sale | null>;
  findById(tx: Tx, id: bigint): Promise<Sale | null>;
  /** Locks the sale row until the transaction ends. */
  lock(tx: Tx, id: bigint): Promise<void>;
  activeReservations(tx: Tx, saleId: bigint): Promise<ActiveReservation[]>;
  /** ACTIVE to RELEASED (ORDER_CANCELLED); false when it was no longer active. */
  releaseReservation(tx: Tx, id: bigint, now: Date): Promise<boolean>;
  /** USD applied to the sale by VERIFIED payments. */
  collectedUsd(tx: Tx, saleId: bigint): Promise<string>;
  /** The sale's FC receipt with its lines, or null when none was issued. */
  receipt(tx: Tx, saleId: bigint): Promise<InvoiceWithLines | null>;
  /** The sale's annulment credit note (not one of a warranty claim), or null. */
  creditNote(saleId: bigint, tx?: Tx): Promise<Invoice | null>;
  /** The sale's warranty claims (SC-02). */
  claims(tx: Tx, saleId: bigint): Promise<SaleClaim[]>;
  /** USD already credited by warranty credit notes (NC with warrantyClaimId) of the sale. */
  warrantyCreditUsd(tx: Tx, saleId: bigint): Promise<string>;
  findInvoice(publicId: string, tx?: Tx): Promise<Invoice | null>;
  nextInvoiceSequence(tx: Tx): Promise<bigint>;
  createCreditNote(tx: Tx, data: NewCreditNote): Promise<Invoice>;
  /**
   * CONFIRMED to CANCELLED (status and fulfillment) with who, why and when, and the balance due to
   * 0; false when another request changed it first.
   */
  annul(tx: Tx, id: bigint, data: SaleAnnulment): Promise<boolean>;
  /** Subtracts a warranty credit from the balance due of a credit sale (SC-02). */
  reduceSaleBalance(tx: Tx, saleId: bigint, amountUsd: string): Promise<void>;
  /** Subtracts the cancelled balance from the customer's current balance. */
  reduceCustomerBalance(
    tx: Tx,
    partnerId: bigint,
    amountUsd: string,
  ): Promise<void>;
}
