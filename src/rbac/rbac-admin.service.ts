import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.repository.js';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../common/audit.js';
import { db, mustExist } from '../common/errors.js';
import { requiredText } from '../common/input.js';
import { TransactionService } from '../common/transaction.js';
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
  'sales.priceList.override',
  'orders.order.read',
  'orders.dispatch.read',
  'orders.dispatch.update',
  'orders.order.cancel',
  'sales.order.cancel',
  'inventory.count.read',
  'inventory.count.create',
  'inventory.adjustment.approve',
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
  'payments.payment.read',
  'payments.payment.verify',
  'payments.payment.reject',
  'payments.receipt.extract',
  'cashclosing.session.close',
  'cashclosing.difference.authorize',
  'cashclosing.report.read',
  'cashclosing.pos.manage',
  'reports.purchases.read',
  'reports.stock.read',
  'reports.sales.read',
  'reports.cash.read',
  'aftersales.claim.create',
  'aftersales.claim.read',
  'aftersales.claim.receive',
  'aftersales.claim.evaluate',
  'aftersales.claim.resolve',
  'customers.profile.read',
] as const;

/** Optional reason of a permission change, up to 500 characters. */
function optionalReason(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (value.length > 500) throw validationError('reason', 'INVALID');
  return value;
}

@Injectable()
export class RbacAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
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

  /** Assigns a role to a user, audited (PL-16); it applies from the user's next request. */
  async assignRole(
    userId: bigint,
    roleCodeInput: string,
    actor: AuditActor,
    reasonInput?: string | null,
  ) {
    const roleCode = requiredText('roleCode', roleCodeInput, 50).toUpperCase();
    const reason = optionalReason(reasonInput);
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

    const assignment = await this.transactions.run(async (tx) => {
      const before = await tx.userRole.findUnique({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
      });
      const row = await tx.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
        update: { assignedBy: actor.userId },
        create: { userId: user.id, roleId: role.id, assignedBy: actor.userId },
      });
      if (!before)
        await this.audit.record(
          actor,
          {
            action: 'CREATE',
            entityName: 'UserRole',
            entityPublicId: row.publicId,
            newValues: { user: user.publicId, role: roleCode },
            reason,
          },
          tx,
        );
      return row;
    });
    await this.rbac.invalidateUser(user.publicId);
    return assignment;
  }

  /** Revokes a role from a user, audited (PL-16). */
  async revokeRole(
    userId: bigint,
    roleCodeInput: string,
    actor: AuditActor,
    reasonInput?: string | null,
  ): Promise<boolean> {
    const roleCode = requiredText('roleCode', roleCodeInput, 50).toUpperCase();
    const reason = optionalReason(reasonInput);
    const user = await mustExist(
      'userId',
      this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, publicId: true } }),
    );
    const role = await mustExist(
      'roleCode',
      this.prisma.role.findUnique({ where: { code: roleCode }, select: { id: true } }),
    );

    const removed = await this.transactions.run(async (tx) => {
      const row = await tx.userRole.findUnique({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
      });
      if (!row) return false;
      await tx.userRole.delete({ where: { id: row.id } });
      await this.audit.record(
        actor,
        {
          action: 'DELETE',
          entityName: 'UserRole',
          entityPublicId: row.publicId,
          oldValues: { user: user.publicId, role: roleCode },
          reason,
        },
        tx,
      );
      return true;
    });
    await this.rbac.invalidateUser(user.publicId);
    return removed;
  }

  /** Grants a permission to a role, audited (PL-16); every cached permission set is dropped. */
  async grantPermission(
    roleCodeInput: string,
    permissionCodeInput: string,
    actor: AuditActor,
    reasonInput?: string | null,
  ) {
    const { role, permission, roleCode, permissionCode } = await this.rolePermission(
      roleCodeInput,
      permissionCodeInput,
    );
    const reason = optionalReason(reasonInput);
    const granted = await this.transactions.run(async (tx) => {
      const before = await tx.rolePermission.findUnique({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      });
      const row = await tx.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        update: {},
        create: { roleId: role.id, permissionId: permission.id },
      });
      if (!before)
        await this.audit.record(
          actor,
          {
            action: 'CREATE',
            entityName: 'RolePermission',
            entityPublicId: row.publicId,
            newValues: { role: roleCode, permission: permissionCode },
            reason,
          },
          tx,
        );
      return row;
    });
    await this.rbac.invalidateAll();
    return granted;
  }

  /** Revokes a permission from a role, audited (PL-16). */
  async revokePermission(
    roleCodeInput: string,
    permissionCodeInput: string,
    actor: AuditActor,
    reasonInput?: string | null,
  ): Promise<boolean> {
    const { role, permission, roleCode, permissionCode } = await this.rolePermission(
      roleCodeInput,
      permissionCodeInput,
    );
    const reason = optionalReason(reasonInput);
    const removed = await this.transactions.run(async (tx) => {
      const row = await tx.rolePermission.findUnique({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      });
      if (!row) return false;
      await tx.rolePermission.delete({ where: { id: row.id } });
      await this.audit.record(
        actor,
        {
          action: 'DELETE',
          entityName: 'RolePermission',
          entityPublicId: row.publicId,
          oldValues: { role: roleCode, permission: permissionCode },
          reason,
        },
        tx,
      );
      return true;
    });
    await this.rbac.invalidateAll();
    return removed;
  }

  private async rolePermission(roleCodeInput: string, permissionCodeInput: string) {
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
    return { role, permission, roleCode, permissionCode };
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
