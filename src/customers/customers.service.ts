import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { validationError } from '../common/validation-error.js';
import type {
  ClientCar,
  Partner,
  Sale,
  WarrantyClaim,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  CUSTOMERS_REPOSITORY,
  type CustomersRepository,
} from './customers.repository.js';
import {
  canViewProfile,
  normalizeAlias,
  normalizeNotes,
  normalizePlate,
  normalizeVin,
  parseUuid,
  type ProfileViewer,
} from './customers.rules.js';
import type { SaveMyCarInput, UpdateMyCarInput } from './customers.types.js';

export interface CustomerProfileData {
  partner: Partner;
  cars: ClientCar[];
}

/**
 * Customer profile consolidation, vehicle management, and paginated history (SC-04).
 */
@Injectable()
export class CustomersService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  constructor(
    @Inject(CUSTOMERS_REPOSITORY)
    private readonly repo: CustomersRepository,
  ) {}

  /** Signed-in customer's own profile (RF-01, RT-04). */
  async myProfile(viewer: ProfileViewer): Promise<CustomerProfileData> {
    if (viewer.partnerId === null) {
      throw notFoundError();
    }
    const partner = await this.repo.findPartnerById(viewer.partnerId);
    if (!partner) throw notFoundError();
    const cars = await this.repo.listActiveCars(partner.id);
    return { partner, cars };
  }

  /**
   * Customer profile by publicId (RF-01, RF-03).
   * Staff with `customers.profile.read` can open any customer (NOT_FOUND if absent).
   * A regular customer can only open their own profile; any other publicId returns FORBIDDEN, never NOT_FOUND.
   */
  async customerProfile(
    publicId: string,
    viewer: ProfileViewer,
  ): Promise<CustomerProfileData> {
    const cleanId = parseUuid(publicId, 'publicId');
    const partner = await this.repo.findPartnerByPublicId(cleanId);

    if (!canViewProfile(viewer, partner?.id ?? null)) {
      throw new GraphQLError(t('errors.customers.profileForbidden'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    if (!partner) throw notFoundError();

    const cars = await this.repo.listActiveCars(partner.id);
    return { partner, cars };
  }

  listPurchases(
    partnerId: bigint,
    skip?: number | null,
    take?: number | null,
  ): Promise<Sale[]> {
    const p = page(skip, take);
    return this.repo.listPurchases(partnerId, p.skip, p.take);
  }

  listClaims(
    partnerId: bigint,
    skip?: number | null,
    take?: number | null,
  ): Promise<WarrantyClaim[]> {
    const p = page(skip, take);
    return this.repo.listClaims(partnerId, p.skip, p.take);
  }

  /** Registers a new active ClientCar for the signed-in customer (RF-02, RF-05). */
  async saveMyCar(
    input: SaveMyCarInput,
    viewer: ProfileViewer,
  ): Promise<ClientCar> {
    if (viewer.partnerId === null) {
      throw new GraphQLError(t('errors.customers.profileForbidden'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    if (input.carId == null) {
      throw validationError('carId', 'REQUIRED');
    }
    if (!(await this.repo.carExists(input.carId))) {
      throw validationError('carId', 'INVALID');
    }

    const licensePlate = normalizePlate(input.licensePlate);
    const vin = normalizeVin(input.vin);
    const alias = normalizeAlias(input.alias);
    const notes = normalizeNotes(input.notes);

    if (licensePlate) {
      const duplicate = await this.repo.findActiveCarByPlate(
        viewer.partnerId,
        licensePlate,
      );
      if (duplicate) {
        throw conflictError('licensePlate', t('errors.customers.plateTaken'));
      }
    }

    return this.repo.createClientCar({
      partnerId: viewer.partnerId,
      carId: input.carId,
      licensePlate,
      vin,
      alias,
      notes,
    });
  }

  /** Updates a ClientCar owned by the signed-in customer (RF-02, RF-05). */
  async updateMyCar(
    publicId: string,
    input: UpdateMyCarInput,
    viewer: ProfileViewer,
  ): Promise<ClientCar> {
    const cleanId = parseUuid(publicId, 'publicId');
    const existing = await this.repo.findClientCarByPublicId(cleanId);
    if (!existing) throw notFoundError();
    if (viewer.partnerId === null || existing.partnerId !== viewer.partnerId) {
      throw new GraphQLError(t('errors.customers.profileForbidden'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    if (input.carId !== undefined && input.carId !== null) {
      if (!(await this.repo.carExists(input.carId))) {
        throw validationError('carId', 'INVALID');
      }
    }

    const licensePlate =
      input.licensePlate !== undefined
        ? normalizePlate(input.licensePlate)
        : undefined;
    const vin = input.vin !== undefined ? normalizeVin(input.vin) : undefined;
    const alias =
      input.alias !== undefined ? normalizeAlias(input.alias) : undefined;
    const notes =
      input.notes !== undefined ? normalizeNotes(input.notes) : undefined;

    if (licensePlate) {
      const duplicate = await this.repo.findActiveCarByPlate(
        viewer.partnerId,
        licensePlate,
        existing.id,
      );
      if (duplicate) {
        throw conflictError('licensePlate', t('errors.customers.plateTaken'));
      }
    }

    return this.repo.updateClientCar(existing.id, {
      ...(input.carId !== undefined && input.carId !== null
        ? { carId: input.carId }
        : {}),
      ...(licensePlate !== undefined ? { licensePlate } : {}),
      ...(vin !== undefined ? { vin } : {}),
      ...(alias !== undefined ? { alias } : {}),
      ...(notes !== undefined ? { notes } : {}),
      updatedAt: this.now(),
    });
  }

  /** Soft-deactivates (`isActive = false`) a ClientCar owned by the signed-in customer (RF-02). */
  async deactivateMyCar(
    publicId: string,
    viewer: ProfileViewer,
  ): Promise<ClientCar> {
    const cleanId = parseUuid(publicId, 'publicId');
    const existing = await this.repo.findClientCarByPublicId(cleanId);
    if (!existing) throw notFoundError();
    if (viewer.partnerId === null || existing.partnerId !== viewer.partnerId) {
      throw new GraphQLError(t('errors.customers.profileForbidden'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return this.repo.deactivateClientCar(existing.id, this.now());
  }
}
