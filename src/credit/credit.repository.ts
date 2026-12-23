import type { Partner, PartnerType, Prisma } from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';

export const CREDIT_REPOSITORY = Symbol('CREDIT_REPOSITORY');

export interface PaymentTermWithLines {
  id: bigint;
  publicId: string;
  name: string;
  isActive: boolean;
  lines: Array<{ daysDue: number; percent: Prisma.Decimal }>;
}

export interface CreditPartnerRow {
  id: bigint;
  publicId: string;
  name: string;
  partnerType: PartnerType;
  isActive: boolean;
  creditLimitUsd: Prisma.Decimal;
  currentBalanceUsd: Prisma.Decimal;
  paymentTermId: bigint | null;
  paymentTerm: PaymentTermWithLines | null;
}

export interface CreditRepository {
  findPartnerByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<CreditPartnerRow | null>;
  findPartnerById(id: bigint, tx?: Tx): Promise<CreditPartnerRow | null>;
  /** Acquires a row-level FOR UPDATE lock on Partner to serialize concurrent credit checks (RT-04). */
  lockPartner(tx: Tx, partnerId: bigint): Promise<void>;
  findPaymentTermByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<PaymentTermWithLines | null>;
  updateCustomerCredit(
    tx: Tx,
    partnerId: bigint,
    data: { creditLimitUsd: string; paymentTermId: bigint | null },
  ): Promise<Partner>;
  applyCreditUsage(
    tx: Tx,
    partnerId: bigint,
    data: { newBalanceUsd: string; newCreditLimitUsd?: string },
  ): Promise<void>;
}
