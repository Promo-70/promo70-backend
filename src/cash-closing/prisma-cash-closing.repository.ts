import { Injectable } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CashClosingRepository,
  CashClosingSessionRow,
  MethodCurrencyLookup,
  NewCashClosingLine,
} from './cash-closing.repository.js';
import type { VerifiedSessionPayment } from './cash-closing.rules.js';

@Injectable()
export class PrismaCashClosingRepository implements CashClosingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findSessionByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<CashClosingSessionRow | null> {
    const client = tx ?? this.prisma;
    const row = await client.pOSSession.findUnique({
      where: { publicId },
      include: {
        pos: { select: { code: true } },
        posSessionLines: {
          include: {
            paymentMethod: { select: { code: true, name: true } },
            currency: { select: { code: true } },
          },
          orderBy: { id: 'asc' },
        },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      publicId: row.publicId,
      posCode: row.pos.code,
      cashierId: row.cashierId,
      status: row.status,
      openedAt: row.openedAt,
      closedAt: row.closedAt,
      differenceAuthorizedBy: row.differenceAuthorizedBy,
      differenceAuthorizationReason: row.differenceAuthorizationReason,
      lines: row.posSessionLines.map((l) => ({
        paymentMethodCode: l.paymentMethod.code,
        paymentMethodName: l.paymentMethod.name,
        currencyCode: l.currency.code.trim(),
        expectedAmount: l.expectedAmount,
        countedAmount: l.countedAmount,
        differenceAmount: l.differenceAmount,
      })),
    };
  }

  async lockSession(tx: Tx, sessionId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "POSSession" WHERE id = ${sessionId} FOR UPDATE`;
  }

  async verifiedPaymentsForSession(
    sessionId: bigint,
    tx: Tx,
  ): Promise<VerifiedSessionPayment[]> {
    const rows = await tx.payment.findMany({
      where: { posSessionId: sessionId, status: 'VERIFIED' },
      select: {
        paymentMethodId: true,
        currencyId: true,
        amountOriginal: true,
        paymentMethod: { select: { code: true, name: true } },
        currency: { select: { code: true } },
      },
    });
    return rows.map((r) => ({
      paymentMethodId: r.paymentMethodId,
      paymentMethodCode: r.paymentMethod.code,
      paymentMethodName: r.paymentMethod.name,
      currencyId: r.currencyId,
      currencyCode: r.currency.code.trim(),
      amountOriginal: r.amountOriginal,
    }));
  }

  countReportedPaymentsForSession(sessionId: bigint, tx: Tx): Promise<number> {
    return tx.payment.count({
      where: { posSessionId: sessionId, status: 'REPORTED' },
    });
  }

  async findMethodAndCurrency(
    paymentMethodCode: string,
    currencyCode: string,
    tx: Tx,
  ): Promise<MethodCurrencyLookup | null> {
    const method = await tx.paymentMethod.findUnique({
      where: { code: paymentMethodCode },
      select: {
        id: true,
        code: true,
        name: true,
        currency: { select: { id: true, code: true } },
      },
    });
    if (!method) return null;
    if (method.currency.code.trim().toUpperCase() !== currencyCode.toUpperCase()) {
      return null;
    }
    return {
      paymentMethodId: method.id,
      paymentMethodCode: method.code,
      paymentMethodName: method.name,
      currencyId: method.currency.id,
      currencyCode: method.currency.code.trim(),
    };
  }

  async markClosingControlConditional(
    tx: Tx,
    sessionId: bigint,
    updatedAt: Date,
  ): Promise<boolean> {
    const { count } = await tx.pOSSession.updateMany({
      where: { id: sessionId, status: 'OPEN' },
      data: { status: 'CLOSING_CONTROL', updatedAt },
    });
    return count === 1;
  }

  async closeSessionConditional(
    tx: Tx,
    sessionId: bigint,
    data: {
      status: 'CLOSED_MATCHED' | 'CLOSED_WITH_DIFFERENCE';
      closedAt: Date;
      differenceAuthorizedBy: bigint | null;
      differenceAuthorizationReason: string | null;
      lines: NewCashClosingLine[];
    },
  ): Promise<boolean> {
    const { count } = await tx.pOSSession.updateMany({
      where: { id: sessionId, status: 'CLOSING_CONTROL' },
      data: {
        status: data.status,
        closedAt: data.closedAt,
        differenceAuthorizedBy: data.differenceAuthorizedBy,
        differenceAuthorizationReason: data.differenceAuthorizationReason,
        updatedAt: data.closedAt,
      },
    });
    if (count !== 1) return false;

    if (data.lines.length > 0) {
      await tx.pOSSessionLine.createMany({
        data: data.lines.map((l) => ({
          posSessionId: sessionId,
          paymentMethodId: l.paymentMethodId,
          currencyId: l.currencyId,
          expectedAmount: l.expectedAmount,
          countedAmount: l.countedAmount,
          differenceAmount: l.differenceAmount,
        })),
      });
    }
    return true;
  }
}
