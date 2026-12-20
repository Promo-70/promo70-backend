import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_RECORDER,
  lockRow,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, db, notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { Prisma, type Rate } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RATE_SOURCE, type RateSource } from './bcv-rate.source.js';
import { rateValue } from './rate.rules.js';

export interface RegisterRateInput {
  /** UUIDv7 from the client: a retry with the same id returns the same rate. */
  publicId?: string | null;
  /** USD to VES, up to 6 decimals, greater than zero. */
  rateValue?: string | null;
  /** When it applies from; now when omitted. A future date is saved and applies when it arrives. */
  effectiveDate?: Date | null;
}

export interface UpdateRateInput {
  rateValue?: string | null;
  effectiveDate?: Date | null;
}

export interface RateRegistration {
  rate: Rate;
  /** False when the same rate was already registered (repeated sync or retry). */
  created: boolean;
}

/** User that signs the automatic BCV sync (created by prisma/seed.ts, cannot sign in). */
export const SYSTEM_USERNAME = 'sistema';

const USD_VES = {
  fromCurrency: { code: 'USD' },
  toCurrency: { code: 'VES' },
} as const;

/**
 * Official USD to VES rate (GC-01). The only place that reads or writes `Rate`.
 *
 * A new rate is a new row with its date. A rate can be corrected or deleted by hand (for example, a
 * typo while the BCV page is down) only while no sale, purchase, invoice or payment uses it, so
 * confirmed documents keep the rate they were made with. Every write records its audit entry in the
 * same transaction.
 */
@Injectable()
export class RateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(RATE_SOURCE) private readonly source: RateSource,
  ) {}

  /** The rate in force now: the latest effective date that is not in the future. */
  current(): Promise<Rate | null> {
    return this.at(new Date());
  }

  /** The rate in force at `date`. */
  at(date: Date): Promise<Rate | null> {
    return db(() =>
      this.prisma.rate.findFirst({
        where: { ...USD_VES, effectiveDate: { lte: date } },
        orderBy: [{ effectiveDate: 'desc' }, { id: 'desc' }],
      }),
    );
  }

  /** History, newest first (future rates included). */
  list(skip?: number | null, take?: number | null): Promise<Rate[]> {
    return db(() =>
      this.prisma.rate.findMany({
        where: USD_VES,
        orderBy: [{ effectiveDate: 'desc' }, { id: 'desc' }],
        ...page(skip, take),
      }),
    );
  }

  /**
   * Registers a rate. The same value for the same date returns the existing row (`created: false`);
   * another value for a date already registered is a CONFLICT on `effectiveDate`.
   */
  register(
    input: RegisterRateInput,
    actor: AuditActor,
  ): Promise<RateRegistration> {
    const value = rateValue(input.rateValue);
    const effectiveDate = input.effectiveDate ?? new Date();
    return this.transactions.run(async (tx) => {
      const insert = () =>
        this.insert(
          tx,
          { value, effectiveDate, publicId: input.publicId ?? undefined },
          actor,
        );
      if (!input.publicId) return insert();
      let created = false;
      const rate = await idempotent(input.publicId, {
        find: () =>
          tx.rate.findUnique({ where: { publicId: input.publicId! } }),
        create: async () => {
          const result = await insert();
          created = result.created;
          return result.rate;
        },
        same: (existing) =>
          existing.rateValue.equals(value) &&
          existing.effectiveDate.getTime() === effectiveDate.getTime(),
      });
      return { rate, created };
    });
  }

  /**
   * Corrects a rate typed or read wrong. A rate already used by a sale, purchase, invoice or payment
   * cannot change (CONFLICT): those documents keep the rate they were made with.
   */
  update(id: bigint, input: UpdateRateInput, actor: AuditActor): Promise<Rate> {
    const value =
      input.rateValue == null ? undefined : rateValue(input.rateValue);
    const effectiveDate = input.effectiveDate ?? undefined;
    return this.transactions.run(async (tx) => {
      const current = await this.lockUnused(tx, id);
      if (
        effectiveDate &&
        effectiveDate.getTime() !== current.effectiveDate.getTime()
      ) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rate:${effectiveDate.toISOString()}`}))`;
        const taken = await tx.rate.findFirst({
          where: {
            fromCurrencyId: current.fromCurrencyId,
            toCurrencyId: current.toCurrencyId,
            effectiveDate,
            id: { not: id },
          },
          select: { id: true },
        });
        if (taken)
          throw conflictError(
            'effectiveDate',
            t('errors.pricing.rateDateTaken'),
          );
      }
      const updated = await tx.rate.update({
        where: { id },
        data: {
          ...(value ? { rateValue: new Prisma.Decimal(value) } : {}),
          ...(effectiveDate ? { effectiveDate } : {}),
        },
      });
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Rate',
          entityPublicId: updated.publicId,
          oldValues: current,
          newValues: updated,
        },
        tx,
      );
      return updated;
    });
  }

  /** Deletes a rate registered by mistake. A rate already used by a document cannot be deleted (CONFLICT). */
  delete(id: bigint, actor: AuditActor): Promise<Rate> {
    return this.transactions.run(async (tx) => {
      const current = await this.lockUnused(tx, id);
      await tx.rate.delete({ where: { id } });
      await this.audit.record(
        actor,
        {
          action: 'DELETE',
          entityName: 'Rate',
          entityPublicId: current.publicId,
          oldValues: current,
        },
        tx,
      );
      return current;
    });
  }

  private async lockUnused(tx: Tx, id: bigint): Promise<Rate> {
    await lockRow(tx, 'Rate', id);
    const current = await tx.rate.findUnique({ where: { id } });
    if (!current) throw notFoundError();
    const uses = await Promise.all([
      tx.sale.count({ where: { rateId: id } }),
      tx.purchase.count({ where: { rateId: id } }),
      tx.invoice.count({ where: { rateId: id } }),
      tx.payment.count({ where: { rateId: id } }),
    ]);
    if (uses.some((n) => n > 0))
      throw conflictError('id', t('errors.pricing.rateInUse'));
    return current;
  }

  /** Reads the BCV page and registers its USD rate. Repeating it the same day changes nothing. */
  async syncFromBcv(actor?: AuditActor): Promise<RateRegistration> {
    const published = await this.source.fetchUsdRate();
    return this.register(
      { rateValue: published.value, effectiveDate: published.effectiveDate },
      actor ?? (await this.systemActor()),
    );
  }

  private async insert(
    tx: Tx,
    data: { value: string; effectiveDate: Date; publicId?: string },
    actor: AuditActor,
  ): Promise<RateRegistration> {
    const [usd, ves] = await Promise.all([
      tx.currency.findUnique({ where: { code: 'USD' }, select: { id: true } }),
      tx.currency.findUnique({ where: { code: 'VES' }, select: { id: true } }),
    ]);
    if (!usd || !ves)
      throw new GraphQLError(t('errors.pricing.currencyMissing'), {
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      });

    // One rate per date: two syncs at the same time wait for each other here (the unique index backs it up).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rate:${data.effectiveDate.toISOString()}`}))`;
    const sameDate = await tx.rate.findFirst({
      where: {
        fromCurrencyId: usd.id,
        toCurrencyId: ves.id,
        effectiveDate: data.effectiveDate,
      },
    });
    if (sameDate) {
      if (sameDate.rateValue.equals(data.value))
        return { rate: sameDate, created: false };
      throw conflictError('effectiveDate', t('errors.pricing.rateDateTaken'));
    }

    const rate = await tx.rate.create({
      data: {
        ...(data.publicId ? { publicId: data.publicId } : {}),
        fromCurrencyId: usd.id,
        toCurrencyId: ves.id,
        rateValue: new Prisma.Decimal(data.value),
        effectiveDate: data.effectiveDate,
        registeredBy: actor.userId,
      },
    });
    await this.audit.record(
      actor,
      {
        action: 'CREATE',
        entityName: 'Rate',
        entityPublicId: rate.publicId,
        newValues: rate,
      },
      tx,
    );
    return { rate, created: true };
  }

  private async systemActor(): Promise<AuditActor> {
    const user = await this.prisma.user.findUnique({
      where: { username: SYSTEM_USERNAME },
      select: { id: true },
    });
    if (!user)
      throw new Error(
        `User "${SYSTEM_USERNAME}" does not exist: run pnpm db:seed`,
      );
    return { userId: user.id, traceId: `bcv-sync-${randomUUID()}` };
  }
}
