import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type Sale } from '../generated/prisma/client.js';
import type { SalesChannel } from '../graphql/generated/enums.js';
import '../i18n/translations.js';
import { isCustomer } from '../partners/partners.rules.js';
import { PricingService } from '../pricing/pricing.service.js';
import { RateService } from '../pricing/rate.service.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  QUOTES_REPOSITORY,
  type NewQuote,
  type QuotesRepository,
  type QuoteWithLines,
} from './quotes.repository.js';
import {
  isExpired,
  lineAmounts,
  quoteLines,
  quoteTotals,
  saleNumber,
  validUntil,
  type QuoteLineInput,
} from './sales.rules.js';

/** Permission check of the caller, computed by the resolver. */
export type Can = (permission: string) => boolean;

export const QUOTE_READ = 'sales.quote.read';
export const QUOTE_CREATE = 'sales.quote.create';

const CHANNELS = [
  'WEB',
  'MOBILE',
  'COUNTER',
] as const satisfies readonly SalesChannel[];

/** Who asks: the user, their partner record and the audit actor. */
export interface QuoteCaller {
  actor: AuditActor;
  partnerId: bigint | null;
  can: Can;
}

export interface RequestQuoteInput {
  publicId?: string | null;
  /** Staff with sales.quote.create quote for any customer; customers always for themselves. */
  customerId?: bigint | null;
  channel?: string | null;
  lines?: QuoteLineInput[] | null;
}

/**
 * Quotations (GC-04): prices from the server only (customer price list, GC-02) and the official
 * rate in force, frozen on the lines, with a validity of QUOTE_VALIDITY_DAYS. Quoting reserves no
 * stock. A quotation in force becomes an order with the same prices and rate.
 */
@Injectable()
export class QuotesService {
  constructor(
    @Inject(QUOTES_REPOSITORY) private readonly repo: QuotesRepository,
    private readonly pricing: PricingService,
    private readonly rates: RateService,
    private readonly parameters: SystemParameterService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** The caller's own quotations. */
  mine(caller: QuoteCaller, skip?: number | null, take?: number | null) {
    if (caller.partnerId == null) return Promise.resolve([]);
    const p = page(skip, take);
    return this.repo.list({ customerId: caller.partnerId }, p.skip, p.take);
  }

  /** Every quotation, for staff (sales.quote.read). */
  list(
    customerId: bigint | null | undefined,
    skip?: number | null,
    take?: number | null,
  ) {
    const p = page(skip, take);
    return this.repo.list({ customerId }, p.skip, p.take);
  }

  count(customerId: bigint | null | undefined) {
    return this.repo.count({ customerId });
  }

  /** A sale the caller may see: their own, or any with sales.quote.read. Others are NOT_FOUND. */
  async find(publicId: string, caller: QuoteCaller): Promise<Sale> {
    const sale = await this.repo.findByPublicId(publicId);
    if (!sale || !this.mayRead(sale, caller)) throw notFoundError();
    return sale;
  }

  async request(input: RequestQuoteInput, caller: QuoteCaller): Promise<Sale> {
    const staff = caller.can(QUOTE_CREATE);
    if (!input.publicId) throw validationError('publicId', 'REQUIRED');
    const publicId = input.publicId;
    if (
      input.customerId != null &&
      !staff &&
      input.customerId !== caller.partnerId
    )
      throw new GraphQLError(t('errors.auth.forbidden'), {
        extensions: { code: 'FORBIDDEN', details: { field: 'customerId' } },
      });
    const customerId = input.customerId ?? caller.partnerId;
    if (customerId == null)
      throw conflictError('customerId', t('errors.sales.noPartner'));
    const channel = this.channel(input.channel, staff);
    const lines = quoteLines(input.lines);

    const customer = await this.repo.customer(customerId);
    if (!customer) throw validationError('customerId', 'INVALID');
    if (!isCustomer(customer.partnerType))
      throw conflictError('customerId', t('errors.sales.notCustomer'));
    if (!customer.isActive)
      throw conflictError('customerId', t('errors.sales.customerInactive'));

    const [rate, currencyId, days] = await Promise.all([
      this.rates.current(),
      this.repo.baseCurrencyId(),
      this.parameters.get('QUOTE_VALIDITY_DAYS'),
    ]);
    if (!rate || currencyId == null)
      throw new GraphQLError(t('errors.sales.noRate'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      });

    const now = new Date();
    const rateValue = new Prisma.Decimal(rate.rateValue.toString());
    const priced = await Promise.all(
      lines.map(async (line, i) => {
        const price = await this.pricing.priceForCustomer(
          customerId,
          line.productId,
          line.qty,
          now,
        );
        if (!price) throw validationError(`lines.${i}.productId`, 'INVALID');
        if (price.usd.lte(0))
          throw new GraphQLError(t('errors.sales.priceRequired'), {
            extensions: {
              code: 'VAL-001',
              details: { field: `lines.${i}.productId`, reason: 'INVALID' },
            },
          });
        return {
          line,
          price,
          amounts: lineAmounts(price.usd, line.qty, rateValue),
        };
      }),
    );
    const totals = quoteTotals(priced.map((p) => p.amounts));
    const priceListId =
      priced.find((p) => p.price.priceListId != null)?.price.priceListId ??
      null;

    return this.transactions.run((tx) =>
      idempotent(publicId, {
        find: () => this.repo.findByPublicId(publicId, tx),
        same: (existing) => sameRequest(existing, customerId, lines),
        create: async () => {
          const data: NewQuote = {
            publicId,
            orderNumber: saleNumber(await this.repo.nextSaleSequence(tx)),
            customerId,
            sellerId: staff ? caller.actor.userId : null,
            channel,
            currencyId,
            rateId: rate.id,
            priceListId,
            exchangeRateVes: rateValue.toFixed(6),
            subtotalUsd: totals.subtotalUsd.toFixed(2),
            totalUsd: totals.totalUsd.toFixed(2),
            totalVes: totals.totalVes.toFixed(2),
            validUntil: validUntil(now, days),
            lines: priced.map(({ line, price, amounts }) => ({
              productId: line.productId,
              priceListRuleId: price.priceListRuleId,
              qty: line.qty.toFixed(3),
              unitPriceUsd: amounts.unitPriceUsd.toFixed(2),
              unitPriceVes: amounts.unitPriceVes.toFixed(2),
              subtotalUsd: amounts.subtotalUsd.toFixed(2),
              subtotalVes: amounts.subtotalVes.toFixed(2),
            })),
          };
          const quote = await this.repo.create(tx, data);
          await this.audit.record(
            caller.actor,
            {
              action: 'CREATE',
              entityName: 'Sale',
              entityPublicId: quote.publicId,
              newValues: data,
            },
            tx,
          );
          return quote;
        },
      }),
    );
  }

  /**
   * A quotation in force becomes an order (CONFIRMED) with its prices and rate unchanged. An expired
   * one is refused with CONFLICT on validUntil and `requote: true`: requestQuote again, or requote.
   * Stock reservation and the payment receipt belong to the order service (GC-05).
   */
  async convert(publicId: string, caller: QuoteCaller): Promise<Sale> {
    const quote = await this.repo.findByPublicId(publicId);
    if (!quote || !this.mayConvert(quote, caller)) throw notFoundError();
    return this.transactions.run(async (tx) => {
      await this.repo.lock(tx, quote.id);
      const current = await this.repo.findByPublicId(publicId, tx);
      if (!current) throw notFoundError();
      if (current.status !== 'QUOTATION')
        throw conflictError('status', t('errors.sales.notQuotation'));
      const now = new Date();
      if (isExpired(current.validUntil, now)) throw expiredError(current);
      if (!(await this.repo.confirm(tx, current.id, now)))
        throw conflictError('status', t('errors.sales.notQuotation'));
      const order = (await this.repo.findByPublicId(publicId, tx))!;
      await this.audit.record(
        caller.actor,
        {
          action: 'UPDATE',
          entityName: 'Sale',
          entityPublicId: order.publicId,
          oldValues: { status: current.status },
          newValues: { status: order.status, confirmedAt: order.confirmedAt },
          reason: 'convertQuoteToOrder',
        },
        tx,
      );
      return order;
    });
  }

  /** A new quotation with the same customer and lines at today's prices and rate. */
  async requote(
    publicId: string,
    newPublicId: string | null | undefined,
    caller: QuoteCaller,
  ): Promise<Sale> {
    const quote = await this.repo.findByPublicId(publicId);
    if (!quote || !this.mayConvert(quote, caller)) throw notFoundError();
    return this.request(
      {
        publicId: newPublicId,
        customerId: quote.customerId,
        // A customer re-quoting a counter quotation gets their own default channel.
        channel:
          quote.channel === 'COUNTER' && !caller.can(QUOTE_CREATE)
            ? null
            : quote.channel,
        lines: quote.lines.map((l) => ({ productId: l.productId, qty: l.qty })),
      },
      caller,
    );
  }

  private channel(
    raw: string | null | undefined,
    staff: boolean,
  ): SalesChannel {
    const value = (raw ?? (staff ? 'COUNTER' : 'WEB')).trim().toUpperCase();
    if (!(CHANNELS as readonly string[]).includes(value))
      throw validationError('channel', 'INVALID');
    if (value === 'COUNTER' && !staff)
      throw validationError('channel', 'INVALID');
    return value as SalesChannel;
  }

  private mayRead(sale: Sale, caller: QuoteCaller) {
    return sale.customerId === caller.partnerId || caller.can(QUOTE_READ);
  }

  private mayConvert(sale: Sale, caller: QuoteCaller) {
    return sale.customerId === caller.partnerId || caller.can(QUOTE_CREATE);
  }
}

function sameRequest(
  existing: QuoteWithLines,
  customerId: bigint,
  lines: ReturnType<typeof quoteLines>,
): boolean {
  if (
    existing.customerId !== customerId ||
    existing.lines.length !== lines.length
  )
    return false;
  return lines.every((l) =>
    existing.lines.some(
      (e) =>
        e.productId === l.productId && new Prisma.Decimal(e.qty).equals(l.qty),
    ),
  );
}

function expiredError(quote: Sale): GraphQLError {
  const at = quote.validUntil!.toISOString();
  return new GraphQLError(
    t('errors.sales.quoteExpired', { args: { validUntil: at } }),
    {
      extensions: {
        code: 'CONFLICT',
        details: {
          field: 'validUntil',
          validUntil: at,
          quotePublicId: quote.publicId,
          requote: true,
        },
      },
    },
  );
}
