import { PasswordHasher } from '@nestjs/authentication';
import { describe, expect, it, vi } from 'vitest';
import type { AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import type { User } from '../generated/prisma/client.js';
import type { AuthService } from './auth.service.js';
import type { StaffRole, StaffUsersRepository } from './staff-users.repository.js';
import { StaffUsersService } from './staff-users.service.js';
import { FakeAuthRepository } from './testing/fake-auth.repository.js';

const ADMIN = { userId: 900n, traceId: 't' };
const code = (e: unknown) => (e as { extensions?: { code?: string } }).extensions?.code;
const field = (e: unknown) =>
  (e as { extensions?: { details?: { field?: string } } }).extensions?.details?.field;

function setup() {
  const accounts = new FakeAuthRepository();
  const roles: StaffRole[] = [
    { id: 1n, code: 'VENDEDOR', isActive: true },
    { id: 2n, code: 'CAJERO', isActive: true },
    { id: 3n, code: 'VIEJO', isActive: false },
  ];
  const assigned: Array<{ userId: bigint; roleId: bigint; by: bigint }> = [];
  const active = new Map<bigint, boolean>();
  const toUser = (id: bigint) => {
    const a = accounts.accounts.find((x) => x.id === id);
    if (!a) throw new Error('missing');
    return {
      id: a.id,
      publicId: a.publicId,
      username: a.username,
      email: a.email,
      fullName: a.fullName,
      isActive: active.get(a.id) ?? a.isActive,
    } as unknown as User;
  };
  const repo: StaffUsersRepository = {
    roles: async (codes) => roles.filter((r) => codes.includes(r.code)),
    assignRoles: async (_tx, userId, roleIds, by) => {
      for (const roleId of roleIds) assigned.push({ userId, roleId, by });
    },
    findByPublicId: async (publicId) => {
      const a = accounts.accounts.find((x) => x.publicId === publicId);
      return a ? toUser(a.id) : null;
    },
    findById: async (id) => toUser(id),
    lock: async () => undefined,
    setActive: async (_tx, id, isActive) => {
      active.set(id, isActive);
    },
  };
  const transactions = {
    run: <T>(fn: (tx: Tx) => Promise<T>) =>
      accounts.runInTransaction(() => fn({} as Tx)),
  } as unknown as TransactionService;
  const audit = { record: vi.fn(() => Promise.resolve()) } satisfies AuditRecorder;
  const auth = {
    sendStaffInvitation: vi.fn(() => Promise.resolve(true)),
    onUserDeactivated: vi.fn(() => Promise.resolve()),
  };
  const rbac = { invalidateUser: vi.fn(() => Promise.resolve()) };
  const service = new StaffUsersService(
    repo,
    accounts,
    new PasswordHasher({ logN: 10 }),
    transactions,
    audit,
    auth as unknown as AuthService,
    rbac as never,
  );
  return { service, accounts, assigned, audit, auth, rbac, active };
}

const input = {
  username: ' Maria.Perez ',
  email: 'Maria@Tienda.COM',
  fullName: 'María Pérez',
  roleCodes: ['vendedor', 'CAJERO', 'vendedor'],
};

describe('StaffUsersService.create', () => {
  it('creates an active, verified account with its roles, a 72h invitation and an audit entry', async () => {
    const { service, accounts, assigned, audit, auth } = setup();
    const before = Date.now();
    const { user, invitationSent } = await service.create(input, ADMIN);

    expect(invitationSent).toBe(true);
    expect(user).toMatchObject({ username: 'maria.perez', email: 'maria@tienda.com', isActive: true });
    const account = accounts.accounts[0];
    expect(account.emailVerifiedAt).not.toBeNull();
    expect(account.passwordHash).toMatch(/\S/);
    expect(assigned.map((a) => [a.roleId, a.by])).toEqual([
      [1n, ADMIN.userId],
      [2n, ADMIN.userId],
    ]);
    const token = accounts.tokens.find((t) => t.tokenType === 'PASSWORD_RESET');
    expect(token).toBeDefined();
    const ttl = token!.expiresAt.getTime() - before;
    expect(ttl).toBeGreaterThan(71 * 3600_000);
    expect(ttl).toBeLessThanOrEqual(72 * 3600_000 + 5_000);
    expect(audit.record).toHaveBeenCalledWith(
      ADMIN,
      expect.objectContaining({
        action: 'CREATE',
        entityName: 'User',
        entityPublicId: account.publicId,
        newValues: expect.objectContaining({ roles: ['VENDEDOR', 'CAJERO'] }),
      }),
      expect.anything(),
    );
    const [[to, rawToken]] = auth.sendStaffInvitation.mock.calls as unknown as [[{ email: string }, string]];
    expect(to.email).toBe('maria@tienda.com');
    expect(rawToken).not.toBe(token!.tokenHash);
  });

  it('rejects a taken email or username whatever the case', async () => {
    const { service } = setup();
    await service.create(input, ADMIN);
    const again = await service
      .create({ ...input, username: 'otra' }, ADMIN)
      .catch((e: unknown) => e);
    expect([code(again), field(again)]).toEqual(['CONFLICT', 'email']);
    const sameName = await service
      .create({ ...input, email: 'otra@tienda.com', username: 'MARIA.PEREZ' }, ADMIN)
      .catch((e: unknown) => e);
    expect([code(sameName), field(sameName)]).toEqual(['CONFLICT', 'username']);
  });

  it('needs at least one existing, active role and rolls nothing back half-way', async () => {
    const { service, accounts, auth } = setup();
    for (const roleCodes of [[], ['NOEXISTE'], ['VIEJO']]) {
      const error = await service.create({ ...input, roleCodes }, ADMIN).catch((e: unknown) => e);
      expect(field(error)).toBe('roleCodes');
    }
    expect(accounts.accounts).toHaveLength(0);
    expect(auth.sendStaffInvitation).not.toHaveBeenCalled();
  });

  it('validates username and email', async () => {
    const { service } = setup();
    const badName = await service.create({ ...input, username: 'a b' }, ADMIN).catch((e: unknown) => e);
    expect(field(badName)).toBe('username');
    const badEmail = await service.create({ ...input, email: 'no-es-correo' }, ADMIN).catch((e: unknown) => e);
    expect(field(badEmail)).toBe('email');
  });
});

describe('StaffUsersService.setActive', () => {
  async function withUser() {
    const ctx = setup();
    const { user } = await ctx.service.create(input, ADMIN);
    ctx.audit.record.mockClear();
    return { ...ctx, user };
  }

  it('deactivates with a reason, audits it and ends every session', async () => {
    const { service, user, audit, auth } = await withUser();
    const result = await service.setActive(
      { publicId: user.publicId, active: false, reason: 'Renuncia' },
      ADMIN,
    );
    expect(result.isActive).toBe(false);
    expect(audit.record).toHaveBeenCalledWith(
      ADMIN,
      expect.objectContaining({
        action: 'UPDATE',
        entityPublicId: user.publicId,
        oldValues: { isActive: true },
        newValues: { isActive: false },
        reason: 'Renuncia',
      }),
      expect.anything(),
    );
    expect(auth.onUserDeactivated).toHaveBeenCalledWith(user.publicId);
  });

  it('needs a reason to deactivate', async () => {
    const { service, user } = await withUser();
    const error = await service
      .setActive({ publicId: user.publicId, active: false, reason: '  ' }, ADMIN)
      .catch((e: unknown) => e);
    expect(field(error)).toBe('reason');
  });

  it('never deactivates oneself', async () => {
    const { service, user } = await withUser();
    const error = await service
      .setActive({ publicId: user.publicId, active: false, reason: 'x' }, { userId: user.id, traceId: 't' })
      .catch((e: unknown) => e);
    expect([code(error), field(error)]).toEqual(['CONFLICT', 'publicId']);
  });

  it('does nothing when the state is already the asked one', async () => {
    const { service, user, audit, auth } = await withUser();
    await service.setActive({ publicId: user.publicId, active: true }, ADMIN);
    expect(audit.record).not.toHaveBeenCalled();
    expect(auth.onUserDeactivated).not.toHaveBeenCalled();
  });

  it('reactivates without a reason and drops cached permissions', async () => {
    const { service, user, rbac } = await withUser();
    await service.setActive({ publicId: user.publicId, active: false, reason: 'x' }, ADMIN);
    const result = await service.setActive({ publicId: user.publicId, active: true }, ADMIN);
    expect(result.isActive).toBe(true);
    expect(rbac.invalidateUser).toHaveBeenCalledWith(user.publicId);
  });

  it('answers NOT_FOUND for an unknown or malformed id', async () => {
    const { service } = await withUser();
    for (const publicId of ['no-uuid', '0190b3a0-0000-7000-8000-000000000999']) {
      const error = await service.setActive({ publicId, active: true }, ADMIN).catch((e: unknown) => e);
      expect(code(error)).toBe('NOT_FOUND');
    }
  });
});
