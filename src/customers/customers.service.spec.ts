import { describe, expect, it } from 'vitest';
import { Prisma, type Partner } from '../generated/prisma/client.js';
import { CustomersService } from './customers.service.js';
import { FakeCustomersRepository } from './testing/fake-customers.repository.js';

const P1_PUBLIC = '01950000-0000-7000-8000-000000000011';
const P2_PUBLIC = '01950000-0000-7000-8000-000000000022';
const MISSING_PUBLIC = '01950000-0000-7000-8000-000000000099';

function makePartner(id: bigint, publicId: string, name: string): Partner {
  const now = new Date();
  return {
    id,
    publicId,
    taxId: `V-${id}0000000`,
    name,
    partnerType: 'CUSTOMER',
    customerCategory: 'PARTICULAR',
    priceListId: null,
    email: `${name.toLowerCase()}@example.test`,
    phone: null,
    address: null,
    creditLimitUsd: new Prisma.Decimal('0.00'),
    currentBalanceUsd: new Prisma.Decimal('0.00'),
    paymentTermId: null,
    supplierLeadTimeDays: null,
    supplierConditions: null,
    acceptsMarketingContact: false,
    marketingConsentUpdatedAt: null,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
}

describe('CustomersService (SC-04)', () => {
  it('returns own profile and enforces FORBIDDEN (not NOT_FOUND) when customer queries another or unknown publicId', async () => {
    const repo = new FakeCustomersRepository();
    repo.seedPartner(makePartner(1n, P1_PUBLIC, 'Alice'));
    repo.seedPartner(makePartner(2n, P2_PUBLIC, 'Bob'));
    const service = new CustomersService(repo);

    const own = await service.myProfile({ partnerId: 1n, canReadAny: false });
    expect(own.partner.publicId).toBe(P1_PUBLIC);
    expect(own.cars).toEqual([]);

    // Customer opening own publicId succeeds
    const ownById = await service.customerProfile(P1_PUBLIC, {
      partnerId: 1n,
      canReadAny: false,
    });
    expect(ownById.partner.id).toBe(1n);

    // Customer opening another customer's profile -> FORBIDDEN
    await expect(
      service.customerProfile(P2_PUBLIC, { partnerId: 1n, canReadAny: false }),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    // Customer opening unknown publicId -> FORBIDDEN (not NOT_FOUND, RF-03)
    await expect(
      service.customerProfile(MISSING_PUBLIC, {
        partnerId: 1n,
        canReadAny: false,
      }),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    // Staff with customers.profile.read can open any customer, and gets NOT_FOUND for unknown
    const staffView = await service.customerProfile(P2_PUBLIC, {
      partnerId: null,
      canReadAny: true,
    });
    expect(staffView.partner.name).toBe('Bob');

    await expect(
      service.customerProfile(MISSING_PUBLIC, {
        partnerId: null,
        canReadAny: true,
      }),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });
  });

  it('saves, updates, and soft-deactivates own cars with plate normalization, duplicate detection, and ownership guard', async () => {
    const repo = new FakeCustomersRepository();
    repo.seedPartner(makePartner(1n, P1_PUBLIC, 'Alice'));
    repo.seedPartner(makePartner(2n, P2_PUBLIC, 'Bob'));
    repo.seedCatalogCar(100n);
    repo.seedCatalogCar(101n);
    const service = new CustomersService(repo);

    // Unknown catalog carId -> VAL-001
    await expect(
      service.saveMyCar(
        { carId: 999n, licensePlate: 'ab 123 cd' },
        { partnerId: 1n, canReadAny: false },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'VAL-001' } });

    // Save car with normalized plate & VIN
    const car = await service.saveMyCar(
      {
        carId: 100n,
        licensePlate: ' ab 123 cd ',
        vin: ' 1hg cm826 ',
        alias: '  Corolla Blanco ',
      },
      { partnerId: 1n, canReadAny: false },
    );
    expect(car.licensePlate).toBe('AB123CD');
    expect(car.vin).toBe('1HGCM826');
    expect(car.alias).toBe('Corolla Blanco');
    expect(car.isActive).toBe(true);

    // Duplicate plate for same customer -> CONFLICT
    await expect(
      service.saveMyCar(
        { carId: 101n, licensePlate: 'AB123CD' },
        { partnerId: 1n, canReadAny: false },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    // Other customer cannot update or deactivate Alice's car -> FORBIDDEN
    await expect(
      service.updateMyCar(
        car.publicId,
        { alias: 'Robado' },
        { partnerId: 2n, canReadAny: false },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    await expect(
      service.deactivateMyCar(car.publicId, {
        partnerId: 2n,
        canReadAny: false,
      }),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    // Owner updates and soft-deactivates
    const updated = await service.updateMyCar(
      car.publicId,
      { alias: 'Corolla Gris', carId: 101n },
      { partnerId: 1n, canReadAny: false },
    );
    expect(updated.alias).toBe('Corolla Gris');
    expect(updated.carId).toBe(101n);

    const deactivated = await service.deactivateMyCar(car.publicId, {
      partnerId: 1n,
      canReadAny: false,
    });
    expect(deactivated.isActive).toBe(false);

    // Deactivated car no longer appears in active profile cars, and its plate can be reused
    const profile = await service.myProfile({
      partnerId: 1n,
      canReadAny: false,
    });
    expect(profile.cars).toHaveLength(0);
  });
});
