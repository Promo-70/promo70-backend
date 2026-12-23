import type {
  ClientCar,
  Partner,
  Sale,
  WarrantyClaim,
} from '../generated/prisma/client.js';

export const CUSTOMERS_REPOSITORY = Symbol('CUSTOMERS_REPOSITORY');

export interface NewClientCarData {
  partnerId: bigint;
  carId: bigint;
  licensePlate: string | null;
  vin: string | null;
  alias: string | null;
  notes: string | null;
}

export interface UpdateClientCarData {
  carId?: bigint;
  licensePlate?: string | null;
  vin?: string | null;
  alias?: string | null;
  notes?: string | null;
  updatedAt: Date;
}

export interface CustomersRepository {
  findPartnerByPublicId(publicId: string): Promise<Partner | null>;
  findPartnerById(id: bigint): Promise<Partner | null>;
  listActiveCars(partnerId: bigint): Promise<ClientCar[]>;
  listPurchases(partnerId: bigint, skip: number, take: number): Promise<Sale[]>;
  listClaims(
    partnerId: bigint,
    skip: number,
    take: number,
  ): Promise<WarrantyClaim[]>;
  carExists(carId: bigint): Promise<boolean>;
  findClientCarByPublicId(publicId: string): Promise<ClientCar | null>;
  findActiveCarByPlate(
    partnerId: bigint,
    licensePlate: string,
    excludeId?: bigint,
  ): Promise<ClientCar | null>;
  createClientCar(data: NewClientCarData): Promise<ClientCar>;
  updateClientCar(id: bigint, data: UpdateClientCarData): Promise<ClientCar>;
  deactivateClientCar(id: bigint, now: Date): Promise<ClientCar>;
}
