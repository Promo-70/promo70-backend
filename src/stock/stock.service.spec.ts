import type { I18nContext } from '@nestjs/i18n';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { StockService } from './stock.service.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  FakeStockRepository,
  product,
} from './testing/fake-stock.repository.js';

describe('StockService.searchByCode', () => {
  let repo: FakeStockRepository;
  let service: StockService;
  let i18n: I18nContext;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  beforeEach(() => {
    repo = new FakeStockRepository();
    service = new StockService(repo);
  });

  it('rejects an empty or hyphen-only code with VAL-001', async () => {
    await expectValidationError(
      service.searchByCode('   '),
      'code',
      'REQUIRED',
    );
    await expectValidationError(
      service.searchByCode(' - '),
      'code',
      'REQUIRED',
    );
  });

  it('searches with the normalized code', async () => {
    await service.searchByCode(' 90915-yzze1 ');
    expect(repo.calls.findProductIdsByCode).toEqual(['90915YZZE1']);
  });

  it('without matches returns total 0 and the search.empty message, not an error', async () => {
    const result = await i18n.run('en', () => service.searchByCode('NO-MATCH'));
    expect(result).toEqual({
      total: 0,
      items: [],
      emptyMessage: {
        code: 'search.empty',
        text: 'The search returned no matches. You can contact an advisor.',
      },
    });
  });

  it('translates the empty message for the request locale', async () => {
    const result = await i18n.run('es', () => service.searchByCode('NO-MATCH'));
    expect(result.emptyMessage).toEqual({
      code: 'search.empty',
      text: 'La búsqueda finalizó con cero coincidencias. Puede contactar a un asesor.',
    });
  });

  it('finds by alternate code and returns the original part', async () => {
    repo.products.push(
      product({
        oemCode: '04465-02220',
        alternateCodes: ['D2200', 'GDB-3425'],
      }),
    );
    const result = await service.searchByCode('gdb 3425');
    expect(result.total).toBe(1);
    expect(result.items[0].oemCode).toBe('04465-02220');
    expect(result.emptyMessage).toBeNull();
  });

  it('keeps results that are also equivalent to each other', async () => {
    const a = product({ oemCode: 'ZZ-1', alternateCodes: ['COMUN'] });
    const b = product({ oemCode: 'ZZ-2', alternateCodes: ['COMUN'] });
    repo.products.push(a, b);
    repo.equivalences.push(
      { productId: a.id, equivalentId: b.id },
      { productId: b.id, equivalentId: a.id },
    );
    const result = await service.searchByCode('comun');
    expect(result.items.map((i) => i.oemCode)).toEqual(['ZZ-1', 'ZZ-2']);
    expect(result.items[0].equivalents.map((e) => e.oemCode)).toEqual(['ZZ-2']);
  });

  it('exposes only public fields: no cost, quantities or internal id', async () => {
    repo.products.push(
      product({
        oemCode: 'A1',
        qtyAvailable: '7',
        qtyReserved: '2',
        alternateCodes: ['B1'],
      }),
    );
    const [item] = (await service.searchByCode('A1')).items;
    expect(Object.keys(item).sort()).toEqual(
      [
        'alternateCodes',
        'availability',
        'category',
        'compatibility',
        'description',
        'equivalents',
        'id',
        'manufacturerBrand',
        'name',
        'oemCode',
        'price',
        'technicalSpecs',
      ].sort(),
    );
    expect(item.id).toMatch(/^00000000-/); // publicId, not the internal bigint
    expect(
      JSON.stringify(item, (_, v: unknown) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    ).not.toMatch(/cost|qty|reserved/i);
  });

  it.each([
    ['5', '0', 'AVAILABLE'],
    ['5', '4', 'AVAILABLE'],
    ['3', '3', 'OUT_OF_STOCK'],
    ['0', '0', 'OUT_OF_STOCK'],
  ])(
    'available %s and reserved %s is reported as %s',
    async (qtyAvailable, qtyReserved, expected) => {
      repo.products.push(product({ oemCode: 'X1', qtyAvailable, qtyReserved }));
      const [item] = (await service.searchByCode('X1')).items;
      expect(item.availability).toBe(expected);
    },
  );

  it('computes the VES price with the current rate rounded to 2 decimals', async () => {
    repo.products.push(product({ oemCode: 'P1', priceUsd: '8.75' }));
    repo.rate = {
      value: '36.500000',
      effectiveDate: new Date('2026-12-05T12:00:00Z'),
    };
    const [item] = (await service.searchByCode('P1')).items;
    // 8.75 × 36.5 = 319.375 → 319.38
    expect(item.price).toEqual({
      usd: '8.75',
      ves: '319.38',
      rateValue: '36.500000',
      rateDate: new Date('2026-12-05T12:00:00Z'),
      quoteRequired: false,
      quoteMessage: null,
    });
  });

  it('without a registered rate returns the USD price and leaves VES empty', async () => {
    repo.products.push(product({ oemCode: 'P2', priceUsd: '12.00' }));
    const [item] = (await service.searchByCode('P2')).items;
    expect(item.price).toEqual({
      usd: '12.00',
      ves: null,
      rateValue: null,
      rateDate: null,
      quoteRequired: false,
      quoteMessage: null,
    });
  });

  it('a part priced 0 requires a quote and shows no amounts', async () => {
    repo.products.push(product({ oemCode: 'P3', priceUsd: '0.00' }));
    repo.rate = {
      value: '36.5',
      effectiveDate: new Date('2026-12-05T12:00:00Z'),
    };
    const [item] = (await service.searchByCode('P3')).items;
    expect(item.price).toMatchObject({
      usd: null,
      ves: null,
      rateValue: null,
      rateDate: null,
      quoteRequired: true,
    });
    expect(item.price.quoteMessage).toEqual(expect.any(String));
  });

  it('includes authorized equivalences with public fields', async () => {
    const original = product({ oemCode: 'E1' });
    const equivalent = product({
      oemCode: 'E2',
      manufacturerBrand: 'Bosch',
      qtyAvailable: '0',
    });
    repo.products.push(original, equivalent);
    repo.equivalences.push({
      productId: original.id,
      equivalentId: equivalent.id,
    });

    const [item] = (await service.searchByCode('E1')).items;
    expect(item.equivalents).toHaveLength(1);
    expect(item.equivalents[0]).toMatchObject({
      id: equivalent.publicId,
      oemCode: 'E2',
      manufacturerBrand: 'Bosch',
      availability: 'OUT_OF_STOCK',
    });
    expect(Object.keys(item.equivalents[0])).not.toContain('equivalents');
  });
});
