import { randomUUID } from 'node:crypto';
import type {
  ClientCar,
  Partner,
  Sale,
  WarrantyClaim,
} from '../../generated/prisma/client.js';
import type {
  CustomersRepository,
  NewClientCarData,
  UpdateClientCarData,
} from '../customers.repository.js';

/** In-memory CustomersRepository for SC-04 unit tests. */
export class FakeCustomersRepository implements CustomersRepository {
  private seq = 1n;
  readonly partners = new Map<bigint, Partner>();
  readonly carsCatalog = new Set<bigint>();
  readonly clientCars = new Map<bigint, ClientCar>();
  readonly sales: Sale[] = [];
  readonly claims: WarrantyClaim[] = [];

  seedPartner(partner: Partner) {
    this.partners.set(partner.id, partner);
  }

  seedCatalogCar(carId: bigint) {
    this.carsCatalog.add(carId);
  }

  async findPartnerByPublicId(publicId: string): Promise<Partner | null> {
    for (const p of this.partners.values()) {
      if (p.publicId === publicId) return p;
    }
    return null;
  }

  async findPartnerById(id: bigint): Promise<Partner | null> {
    return this.partners.get(id) ?? null;
  }

  async listActiveCars(partnerId: bigint): Promise<ClientCar[]> {
    return [...this.clientCars.values()].filter(
      (c) => c.partnerId === partnerId && c.isActive,
    );
  }

  async listPurchases(
    partnerId: bigint,
    skip: number,
    take: number,
  ): Promise<Sale[]> {
    return this.sales
      .filter((s) => s.customerId === partnerId)
      .slice(skip, skip + take);
  }

  async listClaims(
    partnerId: bigint,
    skip: number,
    take: number,
  ): Promise<WarrantyClaim[]> {
    return this.claims
      .filter((c) => c.customerId === partnerId)
      .slice(skip, skip + take);
  }

  async carExists(carId: bigint): Promise<boolean> {
    return this.carsCatalog.has(carId);
  }

  async findClientCarByPublicId(publicId: string): Promise<ClientCar | null> {
    for (const c of this.clientCars.values()) {
      if (c.publicId === publicId) return c;
    }
    return null;
  }

  /** Partner ids locked, in order. */
  readonly lockedPartnerIds: bigint[] = [];

  async lockPartner(_tx: unknown, partnerId: bigint): Promise<void> {
    this.lockedPartnerIds.push(partnerId);
  }

  async findActiveCarByPlate(
    partnerId: bigint,
    licensePlate: string,
    excludeId?: bigint,
    _tx?: unknown,
  ): Promise<ClientCar | null> {
    for (const c of this.clientCars.values()) {
      if (
        c.partnerId === partnerId &&
        c.isActive &&
        c.licensePlate === licensePlate &&
        (excludeId === undefined || c.id !== excludeId)
      ) {
        return c;
      }
    }
    return null;
  }

  async createClientCar(
    data: NewClientCarData,
    _tx?: unknown,
  ): Promise<ClientCar> {
    const now = new Date();
    const row: ClientCar = {
      id: this.seq++,
      publicId: randomUUID(),
      partnerId: data.partnerId,
      carId: data.carId,
      licensePlate: data.licensePlate,
      vin: data.vin,
      alias: data.alias,
      notes: data.notes,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.clientCars.set(row.id, row);
    return row;
  }

  async updateClientCar(
    id: bigint,
    data: UpdateClientCarData,
    _tx?: unknown,
  ): Promise<ClientCar> {
    const current = this.clientCars.get(id)!;
    const updated: ClientCar = {
      ...current,
      ...(data.carId !== undefined ? { carId: data.carId } : {}),
      ...(data.licensePlate !== undefined
        ? { licensePlate: data.licensePlate }
        : {}),
      ...(data.vin !== undefined ? { vin: data.vin } : {}),
      ...(data.alias !== undefined ? { alias: data.alias } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
      updatedAt: data.updatedAt,
    };
    this.clientCars.set(id, updated);
    return updated;
  }

  async deactivateClientCar(id: bigint, now: Date): Promise<ClientCar> {
    const current = this.clientCars.get(id)!;
    const updated: ClientCar = {
      ...current,
      isActive: false,
      updatedAt: now,
    };
    this.clientCars.set(id, updated);
    return updated;
  }
}
