import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { usdToVes } from './pricing.rules.js';
import { ProductVesResolver } from './product-ves.resolver.js';
import type { RateService } from './rate.service.js';

function setup(rateValue: string | null) {
  const current = vi
    .fn()
    .mockResolvedValue(
      rateValue && {
        rateValue: new Prisma.Decimal(rateValue),
        effectiveDate: new Date(),
      },
    );
  const resolver = new ProductVesResolver({
    current,
  } as unknown as RateService);
  return { resolver, current };
}

describe('usdToVes', () => {
  it('multiplies by the rate and rounds half up to 2 decimals', () => {
    expect(usdToVes('10.00', '36.5')).toBe('365.00');
    expect(usdToVes(new Prisma.Decimal('1.25'), '40.123456')).toBe('50.15');
    expect(usdToVes('0.01', '0.5')).toBe('0.01');
    expect(usdToVes('0', '40')).toBe('0.00');
  });
});

describe('ProductVesResolver', () => {
  const product = {
    priceUsd: new Prisma.Decimal('12.50'),
    costUsd: new Prisma.Decimal('8.00'),
  };

  it('converts price and cost with the rate in force', async () => {
    const { resolver } = setup('40');
    const ctx = { req: {} };
    expect(await resolver.priceVes(product, ctx)).toBe('500.00');
    expect(await resolver.costVes(product, ctx)).toBe('320.00');
  });

  it('reads the rate once per request, again for another request', async () => {
    const { resolver, current } = setup('40');
    const req = {};
    await Promise.all([
      resolver.priceVes(product, { req }),
      resolver.costVes(product, { req }),
      resolver.priceVes({ priceUsd: '3.00' }, { req }),
    ]);
    expect(current).toHaveBeenCalledTimes(1);
    await resolver.priceVes(product, { req: {} });
    expect(current).toHaveBeenCalledTimes(2);
  });

  it('returns null without a rate, and costVes null without a cost', async () => {
    const { resolver } = setup(null);
    expect(await resolver.priceVes(product, { req: {} })).toBeNull();
    expect(await resolver.costVes(product, { req: {} })).toBeNull();
    const withRate = setup('40').resolver;
    expect(
      await withRate.costVes({ priceUsd: '1.00', costUsd: null }, { req: {} }),
    ).toBeNull();
  });
});
