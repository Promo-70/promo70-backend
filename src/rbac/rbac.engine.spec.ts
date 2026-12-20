import type { ConfigService } from '@nestjs/config';
import type { MiddlewareContext } from '@nestjs/graphql';
import { GraphQLError, GraphQLNonNull, GraphQLString, type GraphQLOutputType } from 'graphql';
import type { I18nContext } from '@nestjs/i18n';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { RbacEngine } from './rbac.engine.js';
import type { RbacService } from './rbac.service.js';
import type { RbacContext } from './rbac.types.js';
import { TEST_USER, withPermissions } from './testing/rbac-test.helpers.js';

function mockCtx(
  parentType: string,
  fieldName: string,
  context: RbacContext,
  returnType: GraphQLOutputType = GraphQLString,
): MiddlewareContext<unknown, RbacContext> {
  return {
    source: {},
    args: {},
    context,
    info: { parentType: { name: parentType }, fieldName, returnType } as unknown as MiddlewareContext['info'],
  };
}

function makeEngine(nodeEnv = 'development', rbacOverrides: Partial<RbacService> = {}) {
  const loadUserPermissions = vi.fn().mockResolvedValue(new Set<string>());
  const getPermissionsForContext = vi.fn(async (ctx: RbacContext, user: { publicId: string }) => {
    if (ctx.permissions) return ctx.permissions;
    const loaded = await (rbacOverrides.loadUserPermissions ?? loadUserPermissions)(user.publicId);
    ctx.permissions = loaded;
    return loaded;
  });
  const rbac = {
    loadUserPermissions,
    getPermissionsForContext,
    ...rbacOverrides,
  } as unknown as RbacService;
  const config = { get: (k: string) => (k === 'NODE_ENV' ? nodeEnv : undefined) } as unknown as ConfigService;
  return { engine: new RbacEngine(rbac, config), loadUserPermissions, getPermissionsForContext };
}

describe('RbacEngine', () => {
  let i18n: I18nContext;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  it('allows public coordinates without authentication or permission checks', async () => {
    const { engine } = makeEngine();
    const mw = engine.middleware();
    const next = vi.fn().mockResolvedValue('ok');

    await expect(mw(mockCtx('Mutation', 'login', {}), next)).resolves.toBe('ok');
    await expect(mw(mockCtx('Query', 'searchByCode', {}), next)).resolves.toBe('ok');
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('passes non-root fields without rules immediately without loading permissions', async () => {
    const { engine, getPermissionsForContext } = makeEngine();
    const mw = engine.middleware();
    const next = vi.fn().mockResolvedValue('value');

    await expect(mw(mockCtx('Product', 'name', {}), next)).resolves.toBe('value');
    expect(getPermissionsForContext).not.toHaveBeenCalled();
  });

  it('denies uncovered root operations by default with FORBIDDEN', async () => {
    const { engine } = makeEngine();
    const mw = engine.middleware();
    const next = vi.fn();

    const err = await i18n.run('en', () =>
      mw(mockCtx('Query', 'nonExistentRootOp', withPermissions(['*'])), next).catch((e: unknown) => e),
    );
    expect(err).toBeInstanceOf(GraphQLError);
    expect((err as GraphQLError).extensions.code).toBe('FORBIDDEN');
    expect(next).not.toHaveBeenCalled();
  });

  it('throws UNAUTHENTICATED on protected operations when no user is present', async () => {
    const { engine } = makeEngine();
    const mw = engine.middleware();

    const err = await i18n.run('en', () =>
      mw(mockCtx('Query', 'products', { req: { user: null } }), vi.fn()).catch((e: unknown) => e),
    );
    expect(err).toBeInstanceOf(GraphQLError);
    expect((err as GraphQLError).extensions.code).toBe('UNAUTHENTICATED');
  });

  it('allows ANY_AUTHENTICATED operations like Query.me for any logged-in user', async () => {
    const { engine, getPermissionsForContext } = makeEngine();
    const mw = engine.middleware();
    const next = vi.fn().mockResolvedValue({ username: 'customer' });

    await expect(mw(mockCtx('Query', 'me', withPermissions([])), next)).resolves.toEqual({ username: 'customer' });
    expect(getPermissionsForContext).not.toHaveBeenCalled();
  });

  it('returns FORBIDDEN with extensions.required in dev and hides required in production', async () => {
    const devMw = makeEngine('development').engine.middleware();
    const devErr = (await i18n.run('es', () =>
      devMw(mockCtx('Mutation', 'createProduct', withPermissions(['catalog.product.read'])), vi.fn()).catch((e: unknown) => e),
    )) as GraphQLError;
    expect(devErr.message).toBe('No tienes permiso para realizar esta acción.');
    expect(devErr.extensions).toEqual({
      code: 'FORBIDDEN',
      required: ['catalog.product.create'],
    });

    const prodMw = makeEngine('production').engine.middleware();
    const prodErr = (await i18n.run('en', () =>
      prodMw(mockCtx('Mutation', 'createProduct', withPermissions(['catalog.product.read'])), vi.fn()).catch((e: unknown) => e),
    )) as GraphQLError;
    expect(prodErr.extensions).toEqual({ code: 'FORBIDDEN' });
  });

  it('caches loaded permissions in ctx.permissions so multiple fields hit loadUserPermissions once', async () => {
    const loadUserPermissions = vi.fn().mockResolvedValue(new Set(['catalog.*']));
    const { engine } = makeEngine('development', { loadUserPermissions });
    const mw = engine.middleware();
    const next = vi.fn().mockResolvedValue('ok');
    const sharedCtx: RbacContext = { req: { user: TEST_USER } };

    await expect(mw(mockCtx('Query', 'products', sharedCtx), next)).resolves.toBe('ok');
    await expect(mw(mockCtx('Query', 'productCategories', sharedCtx), next)).resolves.toBe('ok');

    expect(loadUserPermissions).toHaveBeenCalledTimes(1);
    expect(sharedCtx.permissions).toEqual(new Set(['catalog.*']));
  });

  it('masks nullable sensitive fields to null and rejects non-null sensitive fields with FORBIDDEN + extensions.field', async () => {
    const { engine } = makeEngine('development');
    const mw = engine.middleware();

    // Nullable Product.costUsd without pricing.cost.read -> null, next never runs
    const hiddenNext = vi.fn().mockResolvedValue('12.50');
    await expect(
      mw(mockCtx('Product', 'costUsd', withPermissions(['catalog.product.read']), GraphQLString), hiddenNext),
    ).resolves.toBeNull();
    expect(hiddenNext).not.toHaveBeenCalled();

    // Allowed user sees the real value
    const allowedNext = vi.fn().mockResolvedValue('12.50');
    await expect(
      mw(mockCtx('Product', 'costUsd', withPermissions(['pricing.cost.read']), GraphQLString), allowedNext),
    ).resolves.toBe('12.50');
    expect(allowedNext).toHaveBeenCalledTimes(1);

    // Non-null return type -> FORBIDDEN with extensions.field
    const nonNullErr = (await i18n.run('en', () =>
      mw(
        mockCtx('Product', 'costUsd', withPermissions(['catalog.product.read']), new GraphQLNonNull(GraphQLString)),
        vi.fn(),
      ).catch((e: unknown) => e),
    )) as GraphQLError;
    expect(nonNullErr).toBeInstanceOf(GraphQLError);
    expect(nonNullErr.extensions).toMatchObject({
      code: 'FORBIDDEN',
      field: 'Product.costUsd',
      required: ['pricing.cost.read'],
    });
  });

  it.each([
    ['StockMove', 'unitCostUsd'],
    ['StockLayer', 'unitCostUsd'],
    ['PurchaseLine', 'unitCostUsd'],
  ])('hides %s.%s from roles without pricing.cost.read (warehouse keeper)', async (type, field) => {
    const { engine } = makeEngine('development');
    const mw = engine.middleware();
    const next = vi.fn().mockResolvedValue('7.25');
    const warehouse = ['inventory.*', 'purchasing.purchaseLine.read'];
    await expect(mw(mockCtx(type, field, withPermissions(warehouse), GraphQLString), next)).resolves.toBeNull();
    expect(next).not.toHaveBeenCalled();
    await expect(mw(mockCtx(type, field, withPermissions(['pricing.cost.read']), GraphQLString), next)).resolves.toBe('7.25');
  });

  it('loads permissions only once across a root query and multiple sensitive fields', async () => {
    const loadUserPermissions = vi.fn().mockResolvedValue(new Set(['catalog.product.read']));
    const { engine } = makeEngine('development', { loadUserPermissions });
    const mw = engine.middleware();
    const sharedCtx: RbacContext = { req: { user: TEST_USER } };

    await mw(mockCtx('Query', 'products', sharedCtx), vi.fn().mockResolvedValue([]));
    await expect(mw(mockCtx('Product', 'costUsd', sharedCtx, GraphQLString), vi.fn().mockResolvedValue('10.00'))).resolves.toBeNull();
    await expect(mw(mockCtx('Product', 'costUsd', sharedCtx, GraphQLString), vi.fn().mockResolvedValue('20.00'))).resolves.toBeNull();

    expect(loadUserPermissions).toHaveBeenCalledTimes(1);
  });
});
