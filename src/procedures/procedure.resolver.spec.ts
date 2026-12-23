import type { AuthUser } from '../auth/auth.repository.js';
import type { RbacService } from '../rbac/rbac.service.js';
import { ProcedureResolver } from './procedure.resolver.js';
import type { ProcedureService } from './procedure.service.js';

describe('ProcedureResolver authorization', () => {
  const user = { id: 10n, publicId: 'user-1' } as AuthUser;

  function setup(granted: string[]) {
    const rbac = {
      getPermissionsForContext: vi.fn((ctx: { permissions?: Set<string> }) => {
        ctx.permissions ??= new Set(granted);
        return Promise.resolve(ctx.permissions);
      }),
      loadUserPermissions: vi.fn(),
    };
    const service = {
      list: vi.fn().mockResolvedValue([]),
      listPractices: vi.fn().mockResolvedValue([]),
    };
    const resolver = new ProcedureResolver(
      service as unknown as ProcedureService,
      rbac as unknown as RbacService,
    );
    return { rbac, service, resolver };
  }

  it('lists with the role filter unless the request holds procedures.document.manage', async () => {
    const reader = setup(['procedures.document.read']);
    await reader.resolver.procedureDocuments(user, {});
    expect(reader.service.list).toHaveBeenCalledWith(
      user.id,
      false,
      undefined,
      undefined,
      undefined,
    );

    const manager = setup([
      'procedures.document.read',
      'procedures.document.manage',
    ]);
    await manager.resolver.procedureDocuments(user, {});
    expect(manager.service.list).toHaveBeenCalledWith(
      user.id,
      true,
      undefined,
      undefined,
      undefined,
    );
  });

  it('scopes practices to the caller without procedures.practice.read, using the per-request permissions', async () => {
    const worker = setup(['procedures.document.read']);
    const ctx = {};
    await worker.resolver.supervisedPractices(user, ctx, 99n);
    expect(worker.service.listPractices).toHaveBeenCalledWith(
      user.id,
      false,
      99n,
      undefined,
      undefined,
    );
    expect(worker.rbac.getPermissionsForContext).toHaveBeenCalledWith(
      ctx,
      user,
    );
    expect(worker.rbac.loadUserPermissions).not.toHaveBeenCalled();

    const supervisor = setup(['procedures.practice.read']);
    await supervisor.resolver.supervisedPractices(user, {}, 99n);
    expect(supervisor.service.listPractices).toHaveBeenCalledWith(
      user.id,
      true,
      99n,
      undefined,
      undefined,
    );
  });
});
