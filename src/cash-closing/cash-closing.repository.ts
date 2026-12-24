import type { POSSessionStatus, Prisma } from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';
import type { VerifiedSessionPayment } from './cash-closing.rules.js';

export const CASH_CLOSING_REPOSITORY = Symbol('CASH_CLOSING_REPOSITORY');

export interface CashClosingLineRow {
  paymentMethodCode: string;
  paymentMethodName: string;
  currencyCode: string;
  expectedAmount: Prisma.Decimal;
  countedAmount: Prisma.Decimal;
  differenceAmount: Prisma.Decimal;
}

export interface CashClosingSessionRow {
  id: bigint;
  publicId: string;
  posCode: string;
  cashierId: bigint;
  status: POSSessionStatus;
  openedAt: Date;
  closedAt: Date | null;
  differenceAuthorizedBy: bigint | null;
  differenceAuthorizationReason: string | null;
  lines: CashClosingLineRow[];
}

export interface NewCashClosingLine {
  paymentMethodId: bigint;
  currencyId: bigint;
  expectedAmount: string;
  countedAmount: string;
  differenceAmount: string;
}

export interface MethodCurrencyLookup {
  paymentMethodId: bigint;
  paymentMethodCode: string;
  paymentMethodName: string;
  currencyId: bigint;
  currencyCode: string;
}

export interface CashClosingRepository {
  findSessionByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<CashClosingSessionRow | null>;
  lockSession(tx: Tx, sessionId: bigint): Promise<void>;
  verifiedPaymentsForSession(
    sessionId: bigint,
    tx: Tx,
  ): Promise<VerifiedSessionPayment[]>;
  countReportedPaymentsForSession(sessionId: bigint, tx: Tx): Promise<number>;
  findMethodAndCurrency(
    paymentMethodCode: string,
    currencyCode: string,
    tx: Tx,
  ): Promise<MethodCurrencyLookup | null>;
  markClosingControlConditional(
    tx: Tx,
    sessionId: bigint,
    updatedAt: Date,
  ): Promise<boolean>;
  closeSessionConditional(
    tx: Tx,
    sessionId: bigint,
    data: {
      status: 'CLOSED_MATCHED' | 'CLOSED_WITH_DIFFERENCE';
      closedAt: Date;
      differenceAuthorizedBy: bigint | null;
      differenceAuthorizationReason: string | null;
      lines: NewCashClosingLine[];
    },
  ): Promise<boolean>;
}
