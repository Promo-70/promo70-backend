import { Injectable } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { StaffUsersRepository } from './staff-users.repository.js';

@Injectable()
export class PrismaStaffUsersRepository implements StaffUsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  roles(codes: string[]) {
    return this.prisma.role.findMany({
      where: { code: { in: codes } },
      select: { id: true, code: true, isActive: true },
    });
  }

  async assignRoles(tx: Tx, userId: bigint, roleIds: bigint[], assignedBy: bigint) {
    await tx.userRole.createMany({
      data: roleIds.map((roleId) => ({ userId, roleId, assignedBy })),
      skipDuplicates: true,
    });
  }

  findByPublicId(publicId: string, tx?: Tx) {
    return (tx ?? this.prisma).user.findUnique({ where: { publicId } });
  }

  findById(id: bigint, tx?: Tx) {
    return (tx ?? this.prisma).user.findUniqueOrThrow({ where: { id } });
  }

  async lock(tx: Tx, id: bigint) {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${id} FOR UPDATE`;
  }

  async setActive(tx: Tx, id: bigint, isActive: boolean) {
    await tx.user.update({
      where: { id },
      data: { isActive, updatedAt: new Date() },
    });
  }
}
