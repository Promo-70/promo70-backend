import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import type {
  ClientCar,
  Partner,
  Sale,
  WarrantyClaim,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CustomersRepository,
  NewClientCarData,
  UpdateClientCarData,
} from './customers.repository.js';

@Injectable()
export class PrismaCustomersRepository implements CustomersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findPartnerByPublicId(publicId: string): Promise<Partner | null> {
    return this.prisma.partner.findUnique({ where: { publicId } });
  }

  findPartnerById(id: bigint): Promise<Partner | null> {
    return this.prisma.partner.findUnique({ where: { id } });
  }

  listActiveCars(partnerId: bigint): Promise<ClientCar[]> {
    return this.prisma.clientCar.findMany({
      where: { partnerId, isActive: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  listPurchases(partnerId: bigint, skip: number, take: number): Promise<Sale[]> {
    return this.prisma.sale.findMany({
      where: { customerId: partnerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  listClaims(
    partnerId: bigint,
    skip: number,
    take: number,
  ): Promise<WarrantyClaim[]> {
    return this.prisma.warrantyClaim.findMany({
      where: { customerId: partnerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  async carExists(carId: bigint): Promise<boolean> {
    const row = await this.prisma.car.findUnique({
      where: { id: carId },
      select: { id: true, isActive: true },
    });
    return row !== null && row.isActive;
  }

  findClientCarByPublicId(publicId: string): Promise<ClientCar | null> {
    return this.prisma.clientCar.findUnique({ where: { publicId } });
  }

  lockPartner(tx: Tx, partnerId: bigint): Promise<void> {
    return lockRow(tx, 'Partner', partnerId);
  }

  findActiveCarByPlate(
    partnerId: bigint,
    licensePlate: string,
    excludeId?: bigint,
    tx?: Tx,
  ): Promise<ClientCar | null> {
    return (tx ?? this.prisma).clientCar.findFirst({
      where: {
        partnerId,
        licensePlate,
        isActive: true,
        ...(excludeId !== undefined ? { id: { not: excludeId } } : {}),
      },
    });
  }

  createClientCar(data: NewClientCarData, tx?: Tx): Promise<ClientCar> {
    return (tx ?? this.prisma).clientCar.create({
      data: {
        partnerId: data.partnerId,
        carId: data.carId,
        licensePlate: data.licensePlate,
        vin: data.vin,
        alias: data.alias,
        notes: data.notes,
        isActive: true,
      },
    });
  }

  updateClientCar(
    id: bigint,
    data: UpdateClientCarData,
    tx?: Tx,
  ): Promise<ClientCar> {
    return (tx ?? this.prisma).clientCar.update({
      where: { id },
      data,
    });
  }

  deactivateClientCar(id: bigint, now: Date): Promise<ClientCar> {
    return this.prisma.clientCar.update({
      where: { id },
      data: { isActive: false, updatedAt: now },
    });
  }
}
