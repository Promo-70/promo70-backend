import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import type { Prisma, Sale } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  NewQuote,
  QuoteCustomer,
  QuoteFilter,
  QuotesRepository,
  QuoteWithLines,
} from './quotes.repository.js';

const WITH_LINES = {
  saleLines: { select: { productId: true, qty: true }, orderBy: { id: 'asc' } },
} as const;

type Row = Sale & {
  saleLines: Array<{ productId: bigint; qty: { toString(): string } }>;
};
const toQuote = ({ saleLines, ...sale }: Row): QuoteWithLines => ({
  ...sale,
  lines: saleLines.map((l) => ({
    productId: l.productId,
    qty: l.qty.toString(),
  })),
});

@Injectable()
export class PrismaQuotesRepository implements QuotesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<QuoteWithLines | null> {
    const row = await (tx ?? this.prisma).sale.findUnique({
      where: { publicId },
      include: WITH_LINES,
    });
    return row && toQuote(row);
  }

  list(filter: QuoteFilter, skip: number, take: number): Promise<Sale[]> {
    return this.prisma.sale.findMany({
      where: where(filter),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  count(filter: QuoteFilter): Promise<number> {
    return this.prisma.sale.count({ where: where(filter) });
  }

  customer(id: bigint): Promise<QuoteCustomer | null> {
    return this.prisma.partner.findUnique({
      where: { id },
      select: { id: true, partnerType: true, isActive: true },
    });
  }

  async baseCurrencyId(): Promise<bigint | null> {
    return (
      (
        await this.prisma.currency.findFirst({
          where: { isBase: true },
          select: { id: true },
        })
      )?.id ?? null
    );
  }

  async nextSaleSequence(tx: Tx): Promise<bigint> {
    const [row] = await tx.$queryRaw<
      { value: bigint }[]
    >`SELECT nextval('sale_order_number_seq') AS value`;
    return row.value;
  }

  async create(tx: Tx, { lines, ...sale }: NewQuote): Promise<QuoteWithLines> {
    const row = await tx.sale.create({
      data: {
        ...sale,
        status: 'QUOTATION',
        saleLines: { create: lines },
      },
      include: WITH_LINES,
    });
    return toQuote(row);
  }

  lock(tx: Tx, id: bigint): Promise<void> {
    return lockRow(tx, 'Sale', id);
  }

  async confirm(tx: Tx, id: bigint, now: Date): Promise<boolean> {
    const { count } = await tx.sale.updateMany({
      where: { id, status: 'QUOTATION', validUntil: { gt: now } },
      data: { status: 'CONFIRMED', confirmedAt: now, updatedAt: now },
    });
    return count === 1;
  }
}

function where(filter: QuoteFilter): Prisma.SaleWhereInput {
  return {
    status: 'QUOTATION',
    // Counter order drafts (GC-03) are QUOTATION with a POS session: not quotations.
    posSessionId: null,
    ...(filter.customerId != null ? { customerId: filter.customerId } : {}),
  };
}
