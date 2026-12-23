import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import type { AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import type { RateService } from '../pricing/rate.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import { PromotionService } from './promotion.service.js';

const D = (v: string) => new Prisma.Decimal(v);
const actor = { userId: 1n, traceId: 'trace-promo' };

function promotionRow(over: Record<string, unknown> = {}) {
  return {
    id: 3n,
    publicId: 'promo-3',
    name: 'Navidad',
    description: null,
    startDate: new Date('2026-12-01T04:00:00Z'),
    endDate: new Date('2026-12-31T04:00:00Z'),
    isActive: true,
    createdBy: 1n,
    promotionLines: [],
    ...over,
  };
}

function setup() {
  const db = {
    promotion: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    promotionLine: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    product: { findFirst: vi.fn() },
    saleLine: { count: vi.fn().mockResolvedValue(0) },
  };
  const transactions = {
    run: vi.fn((fn: (tx: Tx) => Promise<unknown>) => fn(db as unknown as Tx)),
  } as unknown as TransactionService;
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const rates = {
    current: vi.fn().mockResolvedValue({
      rateValue: D('50'),
      effectiveDate: new Date('2026-12-22T04:00:00Z'),
    }),
  };
  const params = { get: vi.fn() };
  const service = new PromotionService(
    db as unknown as PrismaService,
    transactions,
    audit as unknown as AuditRecorder,
    rates as unknown as RateService,
    params as unknown as SystemParameterService,
  );
  service.now = () => new Date('2026-12-22T15:00:00Z');
  return { service, db, audit, params };
}

const product = (priceUsd: string) => ({
  publicId: 'prod-1',
  name: 'Filtro',
  oemCode: 'F-1',
  priceUsd: D(priceUsd),
  manufacturer: { name: 'ACME' },
  category: { name: 'Filtros' },
});

describe('PromotionService (SC-03)', () => {
  let i18n: I18nContext;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  describe('activePromotions', () => {
    it('hides unpriced products and computes the discount against the current price', async () => {
      const { service, db } = setup();
      db.promotion.findMany.mockResolvedValue([
        {
          publicId: 'promo-3',
          name: 'Navidad',
          description: null,
          startDate: new Date('2026-12-01T04:00:00Z'),
          endDate: new Date('2026-12-31T04:00:00Z'),
          promotionLines: [
            // Product price went down from 100 to 90 after the line was created.
            {
              publicId: 'line-1',
              promotionalPriceUsd: D('75.00'),
              product: product('90.00'),
            },
          ],
        },
      ]);
      const [promo] = await service.activePromotions();
      const where =
        db.promotion.findMany.mock.calls[0][0].select.promotionLines.where;
      expect(where).toEqual({
        product: { isActive: true, priceUsd: { gt: 0 } },
      });
      expect(promo.lines).toHaveLength(1);
      expect(promo.lines[0]).toMatchObject({
        originalPriceUsd: '90.00',
        promotionalPriceUsd: '75.00',
        discountPercentage: '16.67',
        promotionalPriceVes: '3750.00',
      });
    });

    it('skips, without failing, a line whose price is no longer lower or whose product has no price', async () => {
      const { service, db } = setup();
      db.promotion.findMany.mockResolvedValue([
        {
          publicId: 'promo-3',
          name: 'Navidad',
          description: null,
          startDate: new Date('2026-12-01T04:00:00Z'),
          endDate: new Date('2026-12-31T04:00:00Z'),
          promotionLines: [
            {
              publicId: 'lowered',
              promotionalPriceUsd: D('75.00'),
              product: product('70.00'),
            },
            {
              publicId: 'no-price',
              promotionalPriceUsd: D('75.00'),
              product: product('0'),
            },
            {
              publicId: 'ok',
              promotionalPriceUsd: D('75.00'),
              product: product('100.00'),
            },
          ],
        },
      ]);
      const [promo] = await service.activePromotions();
      expect(promo.lines.map((l) => l.publicId)).toEqual(['ok']);
    });
  });

  describe('businessContact', () => {
    it('returns null only when the parameter is missing; other errors propagate', async () => {
      const { service, params } = setup();
      params.get.mockRejectedValueOnce(
        new GraphQLError('missing', {
          extensions: { code: 'NOT_FOUND', details: { field: 'key' } },
        }),
      );
      await expect(service.businessContact()).resolves.toBeNull();

      params.get.mockRejectedValueOnce(new Error('connection lost'));
      await expect(service.businessContact()).rejects.toThrow(
        'connection lost',
      );

      params.get.mockResolvedValueOnce({
        phone: '1',
        email: 'a@b.c',
        address: 'X',
      });
      await expect(service.businessContact()).resolves.toEqual({
        phone: '1',
        email: 'a@b.c',
        address: 'X',
      });
    });
  });

  describe('updatePromotion', () => {
    it('a date without time is a whole day in Caracas', async () => {
      const { service, db } = setup();
      db.promotion.findUnique.mockResolvedValue(promotionRow());
      db.promotion.update.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve(promotionRow(data)),
      );
      await service.updatePromotion(3n, { endDate: '2026-12-31' }, actor);
      const data = db.promotion.update.mock.calls[0][0].data;
      expect(data.endDate.toISOString()).toBe('2027-01-01T03:59:59.999Z');
      expect(data.startDate).toEqual(new Date('2026-12-01T04:00:00Z'));
    });
  });

  describe('withdrawPromotion', () => {
    it('only sets isActive = false, without revalidating dates', async () => {
      const { service, db, audit } = setup();
      // Stale data: end before start would fail validation.
      db.promotion.findUnique.mockResolvedValue({ id: 3n, isActive: true });
      db.promotion.update.mockResolvedValue(
        promotionRow({
          isActive: false,
          startDate: new Date('2026-12-10T04:00:00Z'),
          endDate: new Date('2026-12-01T04:00:00Z'),
        }),
      );
      const result = await service.withdrawPromotion(3n, actor);
      expect(result.isActive).toBe(false);
      expect(db.promotion.update.mock.calls[0][0].data).toEqual({
        isActive: false,
        updatedAt: new Date('2026-12-22T15:00:00Z'),
      });
      expect(audit.record).toHaveBeenCalledTimes(1);
    });
  });

  describe('promotion lines', () => {
    const lineRow = (promotionalPriceUsd: string) => ({
      id: 9n,
      publicId: 'line-9',
      productId: 7n,
      promotionalPriceUsd: D(promotionalPriceUsd),
      discountPercentage: D('25.00'),
      product: {
        isActive: true,
        name: 'Filtro',
        oemCode: 'F-1',
        priceUsd: D('100.00'),
      },
    });

    it('adding a line with a price equal to or above the product price is rejected', async () => {
      const { service, db } = setup();
      db.promotion.findUnique.mockResolvedValue({
        id: 3n,
        publicId: 'promo-3',
      });
      db.product.findFirst.mockResolvedValue({
        id: 7n,
        name: 'Filtro',
        oemCode: 'F-1',
        priceUsd: D('100.00'),
      });
      db.promotionLine.findFirst.mockResolvedValue(null);
      for (const price of ['100.00', '120.00']) {
        const err = await i18n.run('es', () =>
          service
            .addPromotionLine(
              3n,
              { productId: 7n, promotionalPriceUsd: price },
              actor,
            )
            .catch((e: unknown) => e),
        );
        expect((err as GraphQLError).extensions).toMatchObject({
          code: 'VAL-001',
          details: { field: 'promotionalPriceUsd' },
        });
      }
      expect(db.promotionLine.create).not.toHaveBeenCalled();
    });

    it('updates a line with the discount recomputed, and rejects a price not lower', async () => {
      const { service, db, audit } = setup();
      db.promotionLine.findUnique.mockResolvedValue(lineRow('75.00'));
      db.promotionLine.update.mockImplementation(
        ({
          data,
        }: {
          data: {
            promotionalPriceUsd: Prisma.Decimal;
            discountPercentage: Prisma.Decimal;
          };
        }) => Promise.resolve({ ...lineRow('0'), ...data }),
      );
      const updated = await service.updatePromotionLine(
        9n,
        { promotionalPriceUsd: '60.00' },
        actor,
      );
      expect(updated).toMatchObject({
        promotionalPriceUsd: '60.00',
        discountPercentage: '40.00',
      });
      expect(audit.record).toHaveBeenCalledTimes(1);

      const err = await service
        .updatePromotionLine(9n, { promotionalPriceUsd: '100.00' }, actor)
        .catch((e: unknown) => e);
      expect((err as GraphQLError).extensions.code).toBe('VAL-001');
      expect(db.promotionLine.update).toHaveBeenCalledTimes(1);
    });

    it('removes an unused line and audits it', async () => {
      const { service, db, audit } = setup();
      db.promotionLine.findUnique.mockResolvedValue({
        id: 9n,
        publicId: 'line-9',
        promotionId: 3n,
        productId: 7n,
        promotionalPriceUsd: D('75.00'),
      });
      await expect(service.removePromotionLine(9n, actor)).resolves.toBe(true);
      expect(db.saleLine.count).toHaveBeenCalledWith({
        where: { promotionLineId: 9n },
      });
      expect(db.promotionLine.delete).toHaveBeenCalledWith({
        where: { id: 9n },
      });
      expect(audit.record).toHaveBeenCalledTimes(1);
    });

    it('a line already used by sale lines cannot be removed: translated CONFLICT', async () => {
      const { service, db, audit } = setup();
      db.promotionLine.findUnique.mockResolvedValue({
        id: 9n,
        publicId: 'line-9',
        promotionId: 3n,
        productId: 7n,
        promotionalPriceUsd: D('75.00'),
      });
      db.saleLine.count.mockResolvedValue(2);
      const err = await i18n.run('es', () =>
        service.removePromotionLine(9n, actor).catch((e: unknown) => e),
      );
      expect(err).toBeInstanceOf(GraphQLError);
      expect((err as GraphQLError).extensions).toEqual({
        code: 'CONFLICT',
        details: { field: 'lineId' },
      });
      expect((err as GraphQLError).message).toContain('retira la promoción');
      expect(db.promotionLine.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });
});
