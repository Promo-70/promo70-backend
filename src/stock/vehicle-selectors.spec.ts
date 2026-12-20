import { StockService } from './stock.service.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { FakeStockRepository } from './testing/fake-stock.repository.js';

describe('StockService: vehicle selectors', () => {
  let repo: FakeStockRepository;
  let service: StockService;

  beforeEach(() => {
    repo = new FakeStockRepository();
    service = new StockService(repo);
  });

  it('models require the brand', async () => {
    await expectValidationError(
      service.vehicleModels(null),
      'brandId',
      'REQUIRED',
    );
  });

  it('years require the model', async () => {
    await expectValidationError(
      service.vehicleYears(null),
      'modelId',
      'REQUIRED',
    );
  });

  it('model years come from its cars year ranges', async () => {
    const base = {
      engineId: 1n,
      brandId: 1n,
      transmission: null,
      driveType: null,
      versionTrim: null,
    };
    const engine = { code: 'X', displacementL: '1.6', fuelType: 'GASOLINE' };
    repo.cars.push(
      { ...base, id: 1n, modelId: 10n, yearFrom: 2003, yearTo: 2004, engine },
      { ...base, id: 2n, modelId: 10n, yearFrom: 2004, yearTo: 2005, engine },
      { ...base, id: 3n, modelId: 11n, yearFrom: 1999, yearTo: 1999, engine },
    );
    expect(await service.vehicleYears(10n)).toEqual([2005, 2004, 2003]);
  });
});
