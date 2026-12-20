import type { I18nContext } from '@nestjs/i18n';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { StockService } from './stock.service.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  FakeStockRepository,
  product,
} from './testing/fake-stock.repository.js';

const BRAND = 1n;
const MODEL = 10n;
// Fixture values mirror database records, which are kept in Spanish.
const SOURCE = { title: 'Catálogo Denso 2026', version: '1' };

const car = (
  id: bigint,
  engineId: bigint,
  engineCode: string,
  displacementL: string,
  extra = {},
) => ({
  id,
  engineId,
  brandId: BRAND,
  modelId: MODEL,
  yearFrom: 2003,
  yearTo: 2008,
  transmission: null,
  driveType: null,
  versionTrim: null,
  engine: { code: engineCode, displacementL, fuelType: 'GASOLINE' },
  ...extra,
});

describe('StockService.searchByVehicle', () => {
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

  it.each([
    ['brandId', { modelId: MODEL, year: 2005 }],
    ['modelId', { brandId: BRAND, year: 2005 }],
    ['year', { brandId: BRAND, modelId: MODEL }],
  ])('without %s answers VAL-001 REQUIRED', async (field, input) => {
    await expectValidationError(
      service.searchByVehicle(input),
      field,
      'REQUIRED',
    );
  });

  it.each([1899, 2101, 2005.5])(
    'rejects year %s with VAL-001 INVALID',
    async (year) => {
      await expectValidationError(
        service.searchByVehicle({ brandId: BRAND, modelId: MODEL, year }),
        'year',
        'INVALID',
      );
    },
  );

  it('without cars for that year returns search.empty', async () => {
    repo.cars.push(car(100n, 7n, '1ZZ-FE', '1.8'));
    const result = await service.searchByVehicle({
      brandId: BRAND,
      modelId: MODEL,
      year: 2015,
    });
    expect(result).toMatchObject({
      __typename: 'ProductSearchResult',
      total: 0,
      emptyMessage: { code: 'search.empty' },
    });
  });

  it('with several engines asks for the variant and returns no parts', async () => {
    repo.cars.push(
      car(100n, 7n, '4A-FE', '1.6', { transmission: 'MANUAL' }),
      car(101n, 8n, '3S-FE', '2.0', {
        transmission: 'AUTOMATIC',
        driveType: 'FOUR_BY_FOUR',
        versionTrim: 'GLi',
      }),
    );
    const p = product();
    repo.products.push(p);
    repo.compatibilities.push({
      productId: p.id,
      carId: 100n,
      level: 'VEHICLE',
      determinantValue: null,
      source: SOURCE,
    });

    const input = { brandId: BRAND, modelId: MODEL, year: 2005 };
    const result = await i18n.run('en', () => service.searchByVehicle(input));
    expect(result).toEqual({
      __typename: 'VariantRequired',
      kind: 'VEHICLE',
      field: 'carId',
      variable: 'Engine',
      options: [
        { value: '100', label: '1.6L 4A-FE · Sincrónica' },
        { value: '101', label: '2.0L 3S-FE · Automática · 4x4 · GLi' },
      ],
    });
  });

  it('with the chosen variant returns its parts, its engine parts and universal ones, without the other variant', async () => {
    repo.cars.push(
      car(100n, 7n, '4A-FE', '1.6'),
      car(101n, 8n, '3S-FE', '2.0'),
    );
    const propio = product({ oemCode: 'PROPIO' });
    const delMotor = product({ oemCode: 'MOTOR' });
    const deLaOtra = product({ oemCode: 'OTRA' });
    const universal = product({ oemCode: 'UNIVERSAL' });
    repo.products.push(propio, delMotor, deLaOtra, universal);
    repo.universalIds.push(universal.id);
    repo.compatibilities.push(
      {
        productId: propio.id,
        carId: 100n,
        level: 'VEHICLE',
        determinantValue: null,
        source: SOURCE,
      },
      {
        productId: delMotor.id,
        engineId: 7n,
        level: 'ENGINE',
        determinantValue: null,
        source: SOURCE,
      },
      {
        productId: deLaOtra.id,
        carId: 101n,
        level: 'VEHICLE',
        determinantValue: null,
        source: SOURCE,
      },
    );

    const result = await service.searchByVehicle({
      brandId: BRAND,
      modelId: MODEL,
      year: 2005,
      carId: 100n,
    });
    if (result.__typename !== 'ProductSearchResult')
      throw new Error('expected a result');
    expect(result.items.map((i) => i.oemCode).sort()).toEqual([
      'MOTOR',
      'PROPIO',
      'UNIVERSAL',
    ]);
    expect(
      result.items.find((i) => i.oemCode === 'PROPIO')?.compatibility,
    ).toEqual({
      level: 'VEHICLE',
      determinantValue: null,
      sources: [SOURCE],
    });
    expect(
      result.items.find((i) => i.oemCode === 'MOTOR')?.compatibility?.level,
    ).toBe('ENGINE');
    expect(
      result.items.find((i) => i.oemCode === 'UNIVERSAL')?.compatibility,
    ).toEqual({
      level: 'UNIVERSAL',
      determinantValue: null,
      sources: [],
    });
  });

  it('with a single engine does not ask for a variant', async () => {
    repo.cars.push(car(100n, 7n, '1ZZ-FE', '1.8'));
    const p = product();
    repo.products.push(p);
    repo.compatibilities.push({
      productId: p.id,
      carId: 100n,
      level: 'VEHICLE',
      determinantValue: null,
      source: SOURCE,
    });

    const result = await service.searchByVehicle({
      brandId: BRAND,
      modelId: MODEL,
      year: 2005,
    });
    expect(result).toMatchObject({
      __typename: 'ProductSearchResult',
      total: 1,
    });
  });

  it('a part matching by car and by engine appears once with both sources', async () => {
    repo.cars.push(car(100n, 7n, '1ZZ-FE', '1.8'));
    const p = product();
    repo.products.push(p);
    const otra = { title: 'Manual OEM Toyota', version: '2' };
    repo.compatibilities.push(
      {
        productId: p.id,
        carId: 100n,
        level: 'VEHICLE',
        determinantValue: null,
        source: SOURCE,
      },
      {
        productId: p.id,
        engineId: 7n,
        level: 'ENGINE',
        determinantValue: null,
        source: otra,
      },
    );

    const result = await service.searchByVehicle({
      brandId: BRAND,
      modelId: MODEL,
      year: 2005,
    });
    if (result.__typename !== 'ProductSearchResult')
      throw new Error('expected a result');
    expect(result.total).toBe(1);
    expect(result.items[0].compatibility).toEqual({
      level: 'VEHICLE',
      determinantValue: null,
      sources: [SOURCE, otra],
    });
  });

  it('rejects a carId that does not belong to the brand, model and year', async () => {
    repo.cars.push(car(100n, 7n, '1ZZ-FE', '1.8'));
    await expectValidationError(
      service.searchByVehicle({
        brandId: BRAND,
        modelId: MODEL,
        year: 2005,
        carId: 999n,
      }),
      'carId',
      'INVALID',
    );
  });

  describe('category determinant technical variable (RN-01)', () => {
    const DISCS = 5n;
    const disc = (oemCode: string) =>
      product({
        oemCode,
        category: { id: DISCS, name: 'Discos de freno', slug: 'discos' },
      });

    beforeEach(() => {
      repo.cars.push(car(100n, 7n, '1ZZ-FE', '1.8'));
      repo.categories.push({
        id: DISCS,
        name: 'Discos de freno',
        determinantVariableName: 'Posición',
        ids: [DISCS],
      });
    });

    it('asks for the variable before showing results when candidates differ on it', async () => {
      const front = disc('DEL');
      const rear = disc('TRAS');
      repo.products.push(front, rear);
      repo.compatibilities.push(
        {
          productId: front.id,
          carId: 100n,
          level: 'VEHICLE',
          determinantValue: 'Delantero',
          source: SOURCE,
        },
        {
          productId: rear.id,
          carId: 100n,
          level: 'VEHICLE',
          determinantValue: 'Trasero',
          source: SOURCE,
        },
      );

      const result = await service.searchByVehicle({
        brandId: BRAND,
        modelId: MODEL,
        year: 2005,
        categoryId: DISCS,
      });
      expect(result).toEqual({
        __typename: 'VariantRequired',
        kind: 'TECHNICAL',
        field: 'determinantValue',
        variable: 'Posición',
        options: [
          { value: 'Delantero', label: 'Delantero' },
          { value: 'Trasero', label: 'Trasero' },
        ],
      });
    });

    it('with the chosen value returns that value plus parts that do not depend on the variable', async () => {
      const front = disc('DEL');
      const rear = disc('TRAS');
      const both = disc('AMBOS');
      repo.products.push(front, rear, both);
      repo.compatibilities.push(
        {
          productId: front.id,
          carId: 100n,
          level: 'VEHICLE',
          determinantValue: 'Delantero',
          source: SOURCE,
        },
        {
          productId: rear.id,
          carId: 100n,
          level: 'VEHICLE',
          determinantValue: 'Trasero',
          source: SOURCE,
        },
        {
          productId: both.id,
          carId: 100n,
          level: 'VEHICLE',
          determinantValue: null,
          source: SOURCE,
        },
      );

      const result = await service.searchByVehicle({
        brandId: BRAND,
        modelId: MODEL,
        year: 2005,
        categoryId: DISCS,
        determinantValue: 'delantero',
      });
      if (result.__typename !== 'ProductSearchResult')
        throw new Error('expected a result');
      expect(result.items.map((i) => i.oemCode).sort()).toEqual([
        'AMBOS',
        'DEL',
      ]);
    });

    it('does not ask when every candidate has the same value', async () => {
      const front = disc('DEL');
      repo.products.push(front);
      repo.compatibilities.push({
        productId: front.id,
        carId: 100n,
        level: 'VEHICLE',
        determinantValue: 'Delantero',
        source: SOURCE,
      });

      const result = await service.searchByVehicle({
        brandId: BRAND,
        modelId: MODEL,
        year: 2005,
        categoryId: DISCS,
      });
      expect(result).toMatchObject({
        __typename: 'ProductSearchResult',
        total: 1,
      });
    });

    it('rejects a missing category', async () => {
      await expectValidationError(
        service.searchByVehicle({
          brandId: BRAND,
          modelId: MODEL,
          year: 2005,
          categoryId: 999n,
        }),
        'categoryId',
        'INVALID',
      );
    });
  });
});
