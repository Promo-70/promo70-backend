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
  lineAmounts,
  quoteLines,
  quoteTotals,
  saleNumber,
  validUntil,
  type QuoteLineInput,
  type QuoteLineRequest,
} from './sales.rules.js';

/** Permission check of the caller, computed by the resolver. */
export type Can = (permission: string) => boolean;

export const QUOTE_READ = 'sales.quote.read';
export const QUOTE_CREATE = 'sales.quote.create';
/** Choose, for a quotation or counter order, a price list other than the customer's default. */
export const PRICE_LIST_OVERRIDE = 'sales.priceList.override';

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

/** Priced lines and totals of a sale, before its number, channel and validity. */
export interface SaleDraft {
  sale: Pick<
    NewQuote,
    | 'customerId'
    | 'currencyId'
    | 'rateId'
    | 'priceListId'
    | 'exchangeRateVes'
    | 'subtotalUsd'
    | 'taxTotalUsd'
    | 'taxTotalVes'
    | 'totalUsd'
    | 'totalVes'
    | 'lines'
  >;
  /** The customer's default list, which `sale.priceListId` replaces when one was chosen. */
  defaultPriceListId: bigint | null;
}

/** FORBIDDEN on priceListId without sales.priceList.override. */
export function priceListForbidden(): GraphQLError {
  return new GraphQLError(t('errors.auth.forbidden'), {
    extensions: {
      code: 'FORBIDDEN',
      required: [PRICE_LIST_OVERRIDE],
      details: { field: 'priceListId' },
    },
  });
}

export interface RequestQuoteInput {
  publicId?: string | null;
  /** Staff with sales.quote.create quote for any customer; customers always for themselves. */
  customerId?: bigint | null;
  channel?: string | null;
  lines?: QuoteLineInput[] | null;
  /**
   * A list compatible with the customer instead of their default one; needs sales.priceList.override.
   * Empty = the default list.
   */
  priceListId?: bigint | null;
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
    const requestedList = input.priceListId ?? null;
    if (requestedList != null && !caller.can(PRICE_LIST_OVERRIDE))
      throw priceListForbidden();
    const now = new Date();
    const days = await this.parameters.get('QUOTE_VALIDITY_DAYS');

    const draft = await this.draft(customerId, lines, now, requestedList);
    return this.transactions.run((tx) =>
      idempotent(publicId, {
        find: () => this.repo.findByPublicId(publicId, tx),
        same: (existing) =>
          sameRequest(existing, customerId, lines) &&
          (requestedList == null || existing.priceListId === requestedList),
        create: async () => {
          const data: NewQuote = {
            ...draft.sale,
            publicId,
            orderNumber: saleNumber(await this.repo.nextSaleSequence(tx)),
            sellerId: staff ? caller.actor.userId : null,
            channel,
            validUntil: validUntil(now, days),
          };
          const quote = await this.repo.create(tx, data);
          await this.audit.record(
            caller.actor,
            {
              action: 'CREATE',
              entityName: 'Sale',
              entityPublicId: quote.publicId,
              newValues: withListOverride(data, draft),
            },
            tx,
          );
          return quote;
        },
      }),
    );
  }

  /**
   * Prices lines for a customer: checks the customer, takes the official rate in force and the
   * customer's price list (GC-02), and freezes USD and VES per line. Shared with orders (GC-05).
   * `priceListId` prices with that list instead of the default one: it must be compatible with the
   * customer (VAL-001 otherwise); the caller checks sales.priceList.override.
   */
  async draft(
    customerId: bigint,
    lines: QuoteLineRequest[],
    now = new Date(),
    priceListId?: bigint | null,
  ): Promise<SaleDraft> {
    const customer = await this.repo.customer(customerId);
    if (!customer) throw validationError('customerId', 'INVALID');
    if (!isCustomer(customer.partnerType))
      throw conflictError('customerId', t('errors.sales.notCustomer'));
    if (!customer.isActive)
      throw conflictError('customerId', t('errors.sales.customerInactive'));

    const [rate, currencyId] = await Promise.all([
      this.rates.current(),
      this.repo.baseCurrencyId(),
    ]);
    if (!rate || currencyId == null)
      throw new GraphQLError(t('errors.sales.noRate'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      });

    const rateValue = new Prisma.Decimal(rate.rateValue.toString());
    const { list, defaultList } = await this.pricing.customerPriceList(
      customerId,
      now,
      priceListId,
    );
    const priced = await Promise.all(
      lines.map(async (line, i) => {
        const price = await this.pricing.priceWithList(
          list,
          line.productId,
          line.qty,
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
          amounts: lineAmounts(
            price.usd,
            line.qty,
            rateValue,
            price.tax?.pct ?? '0',
          ),
        };
      }),
    );
    const totals = quoteTotals(priced.map((p) => p.amounts));
    return {
      sale: {
        customerId,
        currencyId,
        rateId: rate.id,
        priceListId: list?.id ?? null,
        exchangeRateVes: rateValue.toFixed(6),
        subtotalUsd: totals.subtotalUsd.toFixed(2),
        taxTotalUsd: totals.taxTotalUsd.toFixed(2),
        taxTotalVes: totals.taxTotalVes.toFixed(2),
        totalUsd: totals.totalUsd.toFixed(2),
        totalVes: totals.totalVes.toFixed(2),
        lines: priced.map(({ line, price, amounts }) => ({
          productId: line.productId,
          priceListRuleId: price.priceListRuleId,
          qty: line.qty.toFixed(3),
          unitPriceUsd: amounts.unitPriceUsd.toFixed(2),
          unitPriceVes: amounts.unitPriceVes.toFixed(2),
          subtotalUsd: amounts.subtotalUsd.toFixed(2),
          subtotalVes: amounts.subtotalVes.toFixed(2),
          taxId: price.tax?.id ?? null,
          taxPct: amounts.taxPct.toFixed(2),
          taxAmountUsd: amounts.taxAmountUsd.toFixed(2),
          taxAmountVes: amounts.taxAmountVes.toFixed(2),
        })),
      },
      defaultPriceListId: defaultList?.id ?? null,
    };
  }

  /**
   * A new quotation with the same customer and lines at today's prices and rate. A list chosen on the
   * original is kept when the caller may choose lists and it is still compatible with the customer;
   * otherwise the customer's default list applies.
   */
  async requote(
    publicId: string,
    newPublicId: string | null | undefined,
    caller: QuoteCaller,
  ): Promise<Sale> {
    const quote = await this.repo.findByPublicId(publicId);
    if (!quote || !this.mayConvert(quote, caller)) throw notFoundError();
    const keepList =
      quote.priceListId != null &&
      caller.can(PRICE_LIST_OVERRIDE) &&
      (await this.pricing.compatibleLists(quote.customerId)).some(
        (l) => l.id === quote.priceListId,
      );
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
        priceListId: keepList ? quote.priceListId : null,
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

  /** A counter order draft (GC-03) has a POS session; a quotation never has one. */
  private mayRead(sale: Sale, caller: QuoteCaller) {
    return (
      sale.posSessionId == null &&
      (sale.customerId === caller.partnerId || caller.can(QUOTE_READ))
    );
  }

  /** The owner, or staff with sales.quote.create. Never a counter order draft. */
  mayConvert(sale: Sale, caller: QuoteCaller) {
    return (
      sale.posSessionId == null &&
      (sale.customerId === caller.partnerId || caller.can(QUOTE_CREATE))
    );
  }
}

/** Audit values of a new sale; a chosen list also records the customer's default one. */
export function withListOverride<T extends { priceListId?: bigint | null }>(
  values: T,
  draft: SaleDraft,
): T | (T & { priceListOverride: { defaultPriceListId: bigint | null } }) {
  return values.priceListId === draft.defaultPriceListId
    ? values
    : {
        ...values,
        priceListOverride: { defaultPriceListId: draft.defaultPriceListId },
      };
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

/** CONFLICT on validUntil with `requote: true`, for an expired quotation. */
export function expiredError(quote: Sale): GraphQLError {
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
