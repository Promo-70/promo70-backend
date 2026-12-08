import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.repository.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RbacContext } from './rbac.types.js';

@Injectable()
export class RbacService {
  constructor(private readonly prisma: PrismaService) {}

  async loadUserPermissions(publicId: string): Promise<Set<string>> {
    const rows = await this.prisma.userRole.findMany({
      where: { user: { publicId, isActive: true }, role: { isActive: true } },
      select: {
        role: {
          select: {
            rolePermissions: { select: { permission: { select: { code: true } } } },
          },
        },
      },
    });
    const codes = new Set<string>();
    for (const row of rows) {
      for (const rp of row.role.rolePermissions) {
        codes.add(rp.permission.code);
      }
    }
    return codes;
  }

  /**
   * Computes effective permissions at most once per GraphQL request and stores them on `ctx.permissions`.
   */
  async getPermissionsForContext(ctx: RbacContext, user: AuthUser): Promise<Set<string>> {
    if (ctx.permissions) return ctx.permissions;
    const loaded = await this.loadUserPermissions(user.publicId);
    ctx.permissions = loaded;
    return loaded;
  }
}
