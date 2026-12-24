import { Prisma } from '../../generated/prisma/client.js';
import type {
  CashClosingRepository,
  CashClosingSessionRow,
  MethodCurrencyLookup,
  NewCashClosingLine,
} from '../cash-closing.repository.js';
import type { VerifiedSessionPayment } from '../cash-closing.rules.js';

/** In-memory CashClosingRepository for AF-05 unit tests. */
export class FakeCashClosingRepository implements CashClosingRepository {
  readonly sessions = new Map<string, CashClosingSessionRow>();
  readonly verifiedPayments = new Map<bigint, VerifiedSessionPayment[]>();
  readonly reportedCounts = new Map<bigint, number>();
  readonly methods = new Map<string, MethodCurrencyLookup>();
  readonly lockedSessionIds: bigint[] = [];

  seedSession(session: CashClosingSessionRow) {
    this.sessions.set(session.publicId, session);
  }

  seedMethod(m: MethodCurrencyLookup) {
    this.methods.set(
      `${m.paymentMethodCode.toUpperCase()}::${m.currencyCode.toUpperCase()}`,
      m,
    );
  }

  async findSessionByPublicId(
    publicId: string,
  ): Promise<CashClosingSessionRow | null> {
    const s = this.sessions.get(publicId);
    return s ? { ...s, lines: [...s.lines] } : null;
  }

  async lockSession(_tx: unknown, sessionId: bigint): Promise<void> {
    this.lockedSessionIds.push(sessionId);
  }

  async verifiedPaymentsForSession(
    sessionId: bigint,
  ): Promise<VerifiedSessionPayment[]> {
    return this.verifiedPayments.get(sessionId) ?? [];
  }

  async countReportedPaymentsForSession(sessionId: bigint): Promise<number> {
    return this.reportedCounts.get(sessionId) ?? 0;
  }

  async findMethodAndCurrency(
    paymentMethodCode: string,
    currencyCode: string,
  ): Promise<MethodCurrencyLookup | null> {
    return (
      this.methods.get(
        `${paymentMethodCode.toUpperCase()}::${currencyCode.toUpperCase()}`,
      ) ?? null
    );
  }

  async markClosingControlConditional(
    _tx: unknown,
    sessionId: bigint,
  ): Promise<boolean> {
    for (const [key, s] of this.sessions) {
      if (s.id === sessionId) {
        if (s.status !== 'OPEN') return false;
        this.sessions.set(key, { ...s, status: 'CLOSING_CONTROL' });
        return true;
      }
    }
    return false;
  }

  async closeSessionConditional(
    _tx: unknown,
    sessionId: bigint,
    data: {
      status: 'CLOSED_MATCHED' | 'CLOSED_WITH_DIFFERENCE';
      closedAt: Date;
      differenceAuthorizedBy: bigint | null;
      differenceAuthorizationReason: string | null;
      lines: NewCashClosingLine[];
    },
  ): Promise<boolean> {
    for (const [key, s] of this.sessions) {
      if (s.id === sessionId) {
        if (s.status !== 'CLOSING_CONTROL') return false;
        const resolvedLines = data.lines.map((l) => {
          const found = [...this.methods.values()].find(
            (m) =>
              m.paymentMethodId === l.paymentMethodId &&
              m.currencyId === l.currencyId,
          );
          return {
            paymentMethodCode: found?.paymentMethodCode ?? 'UNKNOWN',
            paymentMethodName: found?.paymentMethodName ?? 'Unknown',
            currencyCode: found?.currencyCode ?? 'USD',
            expectedAmount: new Prisma.Decimal(l.expectedAmount),
            countedAmount: new Prisma.Decimal(l.countedAmount),
            differenceAmount: new Prisma.Decimal(l.differenceAmount),
          };
        });
        this.sessions.set(key, {
          ...s,
          status: data.status,
          closedAt: data.closedAt,
          differenceAuthorizedBy: data.differenceAuthorizedBy,
          differenceAuthorizationReason: data.differenceAuthorizationReason,
          lines: resolvedLines,
        });
        return true;
      }
    }
    return false;
  }
}
