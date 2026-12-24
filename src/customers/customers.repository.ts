import type { Tx } from '../common/transaction.js';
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
  /**
   * Locks the customer's Partner row until the transaction ends, so two saves of the same plate
   * run one after the other and the second sees the first (RF-05).
   */
  lockPartner(tx: Tx, partnerId: bigint): Promise<void>;
  findActiveCarByPlate(
    partnerId: bigint,
    licensePlate: string,
    excludeId?: bigint,
    tx?: Tx,
  ): Promise<ClientCar | null>;
  createClientCar(data: NewClientCarData, tx?: Tx): Promise<ClientCar>;
  updateClientCar(
    id: bigint,
    data: UpdateClientCarData,
    tx?: Tx,
  ): Promise<ClientCar>;
  deactivateClientCar(id: bigint, now: Date): Promise<ClientCar>;
}
