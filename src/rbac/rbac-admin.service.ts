import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.repository.js';
import { db, mustExist } from '../common/errors.js';
import { requiredText } from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { GENERATED_PERMISSIONS } from './generated/permissions.js';
import { RbacService } from './rbac.service.js';
import type { RbacContext } from './rbac.types.js';
import { expandPermissions } from './wildcards.js';

const EXTRA_CONCRETE_PERMISSIONS = [
  'rbac.manage',
  'pricing.cost.read',
  'pricing.cost.update',
  'pricing.price.update',
  'pricing.rate.read',
  'pricing.rate.register',
  'pricing.rate.update',
  'pricing.rate.delete',
  'purchasing.suggestion.read',
  'purchasing.order.read',
  'purchasing.order.create',
  'purchasing.supplier.read',
  'purchasing.supplier.update',
  'purchasing.order.approve',
  'purchasing.order.approve.unlimited',
  'inventory.receipt.read',
  'inventory.receipt.create',
  'assistant.query.read',
  'catalog.technicalSource.upload',
  'catalog.technicalSource.publish',
  'imports.batch.read',
  'imports.batch.create',
  'imports.batch.approve',
  'imports.products.create',
  'imports.cars.create',
  'imports.compatibilities.create',
  'imports.prices.create',
  'imports.partners.create',
  'imports.stock.create',
  'partners.credit.update',
  'sales.quote.read',
  'sales.quote.create',
  'sales.order.read',
  'sales.order.create',
  'sales.order.confirm',
  'sales.payment.create',
  'orders.order.read',
  'orders.dispatch.read',
  'orders.dispatch.update',
  'audit.log.read',
  'sync.operation.submit',
  'sync.operation.read',
  'sync.operation.review',
  'procedures.document.read',
  'procedures.document.manage',
  'procedures.document.publish',
  'procedures.practice.record',
  'procedures.practice.read',
  'promotions.promotion.read',
  'promotions.promotion.create',
  'promotions.promotion.update',
  'promotions.promotion.delete',
  'credit.limit.update',
  'credit.limit.override',
  'credit.status.read',
  'credit.account.read.own',
  'payments.payment.report.own',
  'payments.payment.read',
  'payments.payment.verify',
  'payments.payment.reject',
  'payments.receipt.extract',
  'cashclosing.session.close',
  'cashclosing.difference.authorize',
  'cashclosing.report.read',
  'reports.purchases.read',
  'reports.stock.read',
  'reports.sales.read',
  'reports.cash.read',
  'receipt.read.own',
] as const;

@Injectable()
export class RbacAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,
  ) {}

  listRoles(isActive?: boolean | null) {
    return db(() =>
      this.prisma.role.findMany({
        where: { isActive: isActive ?? undefined },
        orderBy: { code: 'asc' },
      }),
    );
  }

  listPermissions(module?: string | null) {
    const trimmed = module?.trim();
    return db(() =>
      this.prisma.permission.findMany({
        where: { module: trimmed || undefined },
        orderBy: [{ module: 'asc' }, { code: 'asc' }],
      }),
    );
  }

  async assignRole(userId: bigint, roleCodeInput: string, assignedBy: bigint) {
    const roleCode = requiredText('roleCode', roleCodeInput, 50).toUpperCase();
    const user = await mustExist(
      'userId',
      this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, publicId: true } }),
    );
    const role = await mustExist(
      'roleCode',
      this.prisma.role.findUnique({ where: { code: roleCode }, select: { id: true, isActive: true } }),
    );
    // An inactive role grants nothing (permissions load only from active roles).
    if (!role.isActive) throw validationError('roleCode', 'INVALID');

    const assignment = await db(() =>
      this.prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
        update: { assignedBy },
        create: { userId: user.id, roleId: role.id, assignedBy },
      }),
    );
    await this.rbac.invalidateUser(user.publicId);
    return assignment;
  }

  async revokeRole(userId: bigint, roleCodeInput: string): Promise<boolean> {
    const roleCode = requiredText('roleCode', roleCodeInput, 50).toUpperCase();
    const user = await mustExist(
      'userId',
      this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, publicId: true } }),
    );
    const role = await mustExist(
      'roleCode',
      this.prisma.role.findUnique({ where: { code: roleCode }, select: { id: true } }),
    );

    const result = await db(() =>
      this.prisma.userRole.deleteMany({
        where: { userId: user.id, roleId: role.id },
      }),
    );
    await this.rbac.invalidateUser(user.publicId);
    return result.count > 0;
  }

  async grantPermission(roleCodeInput: string, permissionCodeInput: string) {
    const roleCode = requiredText('roleCode', roleCodeInput, 50).toUpperCase();
    const permissionCode = requiredText('permissionCode', permissionCodeInput, 100);
    const role = await mustExist(
      'roleCode',
      this.prisma.role.findUnique({ where: { code: roleCode }, select: { id: true } }),
    );
    const permission = await mustExist(
      'permissionCode',
      this.prisma.permission.findUnique({ where: { code: permissionCode }, select: { id: true } }),
    );

    const granted = await db(() =>
      this.prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        update: {},
        create: { roleId: role.id, permissionId: permission.id },
      }),
    );
    await this.rbac.invalidateAll();
    return granted;
  }

  async revokePermission(roleCodeInput: string, permissionCodeInput: string): Promise<boolean> {
    const roleCode = requiredText('roleCode', roleCodeInput, 50).toUpperCase();
    const permissionCode = requiredText('permissionCode', permissionCodeInput, 100);
    const role = await mustExist(
      'roleCode',
      this.prisma.role.findUnique({ where: { code: roleCode }, select: { id: true } }),
    );
    const permission = await mustExist(
      'permissionCode',
      this.prisma.permission.findUnique({ where: { code: permissionCode }, select: { id: true } }),
    );

    const result = await db(() =>
      this.prisma.rolePermission.deleteMany({
        where: { roleId: role.id, permissionId: permission.id },
      }),
    );
    await this.rbac.invalidateAll();
    return result.count > 0;
  }

  async expandedPermissionsForUser(ctx: RbacContext, user: AuthUser): Promise<string[]> {
    const granted = await this.rbac.getPermissionsForContext(ctx, user);
    const dbRows = await db(() => this.prisma.permission.findMany({ select: { code: true } }));
    const catalog = new Set<string>([
      ...GENERATED_PERMISSIONS.map((p) => p.code),
      ...EXTRA_CONCRETE_PERMISSIONS,
      ...dbRows.map((r) => r.code).filter((code) => !code.includes('*')),
    ]);
    return expandPermissions(granted, catalog);
  }
}
