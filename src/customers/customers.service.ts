import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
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
    private readonly transactions: TransactionService,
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
   * Anyone else can only open their own profile: any other publicId answers NOT_FOUND, as if it did
   * not exist, so the API never tells which customers exist (same rule as orders).
   */
  async customerProfile(
    publicId: string,
    viewer: ProfileViewer,
  ): Promise<CustomerProfileData> {
    const cleanId = parseUuid(publicId, 'publicId');
    const partner = await this.repo.findPartnerByPublicId(cleanId);

    if (!partner || !canViewProfile(viewer, partner.id)) throw notFoundError();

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

  /**
   * Registers a new active ClientCar for the signed-in customer (RF-02, RF-05). The duplicate plate
   * check and the insert run in one transaction holding the customer's Partner row, so two saves
   * of the same plate at once cannot both pass the check.
   */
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

    const partnerId = viewer.partnerId;
    const carId = input.carId;
    return this.transactions.run(async (tx) => {
      await this.repo.lockPartner(tx, partnerId);
      if (licensePlate) {
        const duplicate = await this.repo.findActiveCarByPlate(
          partnerId,
          licensePlate,
          undefined,
          tx,
        );
        if (duplicate) {
          throw conflictError('licensePlate', t('errors.customers.plateTaken'));
        }
      }

      return this.repo.createClientCar(
        { partnerId, carId, licensePlate, vin, alias, notes },
        tx,
      );
    });
  }

  /**
   * Updates a ClientCar owned by the signed-in customer (RF-02, RF-05); someone else's car answers
   * NOT_FOUND. A new plate is checked and written under the Partner lock, as in saveMyCar.
   */
  async updateMyCar(
    publicId: string,
    input: UpdateMyCarInput,
    viewer: ProfileViewer,
  ): Promise<ClientCar> {
    const cleanId = parseUuid(publicId, 'publicId');
    const existing = await this.repo.findClientCarByPublicId(cleanId);
    if (
      !existing ||
      viewer.partnerId === null ||
      existing.partnerId !== viewer.partnerId
    ) {
      throw notFoundError();
    }
    const partnerId = viewer.partnerId;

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

    return this.transactions.run(async (tx) => {
      await this.repo.lockPartner(tx, partnerId);
      if (licensePlate) {
        const duplicate = await this.repo.findActiveCarByPlate(
          partnerId,
          licensePlate,
          existing.id,
          tx,
        );
        if (duplicate) {
          throw conflictError('licensePlate', t('errors.customers.plateTaken'));
        }
      }

      return this.repo.updateClientCar(
        existing.id,
        {
          ...(input.carId !== undefined && input.carId !== null
            ? { carId: input.carId }
            : {}),
          ...(licensePlate !== undefined ? { licensePlate } : {}),
          ...(vin !== undefined ? { vin } : {}),
          ...(alias !== undefined ? { alias } : {}),
          ...(notes !== undefined ? { notes } : {}),
          updatedAt: this.now(),
        },
        tx,
      );
    });
  }

  /**
   * Soft-deactivates (`isActive = false`) a ClientCar owned by the signed-in customer (RF-02);
   * someone else's car answers NOT_FOUND.
   */
  async deactivateMyCar(
    publicId: string,
    viewer: ProfileViewer,
  ): Promise<ClientCar> {
    const cleanId = parseUuid(publicId, 'publicId');
    const existing = await this.repo.findClientCarByPublicId(cleanId);
    if (
      !existing ||
      viewer.partnerId === null ||
      existing.partnerId !== viewer.partnerId
    ) {
      throw notFoundError();
    }
    return this.repo.deactivateClientCar(existing.id, this.now());
  }
}
