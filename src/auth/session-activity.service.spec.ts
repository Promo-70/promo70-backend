import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import {
  ACTIVITY_TOUCH_INTERVAL_MS,
  MemorySessionActivityStore,
  SessionActivityService,
  type SessionActivityStore,
} from './session-activity.service.js';

describe('SessionActivityService', () => {
  let store: MemorySessionActivityStore;
  let service: SessionActivityService;
  let clock: number;
  let i18n: I18nContext;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  beforeEach(() => {
    clock = 1_700_000_000_000;
    store = new MemorySessionActivityStore();
    store.now = () => clock;
    service = new SessionActivityService(store);
    service.now = () => clock;
  });

  it('renews activity at most once per minute (RT-04)', async () => {
    const setSpy = vi.spyOn(store, 'set');
    await service.recordLogin('fam-1');
    expect(setSpy).toHaveBeenCalledTimes(1);

    // 30s later: within 1-minute window -> no Redis write
    clock += 30_000;
    await service.touchOrFail('fam-1');
    expect(setSpy).toHaveBeenCalledTimes(1);

    // 59s total: still within 1-minute window -> no Redis write
    clock += 29_000;
    await service.touchOrFail('fam-1');
    expect(setSpy).toHaveBeenCalledTimes(1);

    // 60s total: renews activity and resets the 30-minute idle window
    clock += 1_000;
    await service.touchOrFail('fam-1');
    expect(setSpy).toHaveBeenCalledTimes(2);
    expect(setSpy).toHaveBeenLastCalledWith('fam-1', clock, 30 * 60_000);
  });

  it('expires after 30 minutes of inactivity with UNAUTHENTICATED (SESSION_IDLE)', async () => {
    await service.recordLogin('fam-2');

    // Keep alive at 20 min -> resets 30-min idle timer
    clock += 20 * 60_000;
    await service.touchOrFail('fam-2');

    // 29 min after renewal -> still alive
    clock += 29 * 60_000;
    await service.touchOrFail('fam-2');

    // 30 min after last renewal -> expired
    clock += 30 * 60_000;
    const error = await i18n.run('es', () =>
      service.touchOrFail('fam-2').catch((e: unknown) => e),
    );
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions).toEqual({
      code: 'UNAUTHENTICATED',
      reason: 'SESSION_IDLE',
    });
    expect((error as GraphQLError).message).toBe(
      'Tu sesión expiró por inactividad. Inicia sesión de nuevo.',
    );
  });

  it('rejects missing activity keys with UNAUTHENTICATED (SESSION_IDLE)', async () => {
    const error = await service.touchOrFail('unknown-family').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions).toEqual({
      code: 'UNAUTHENTICATED',
      reason: 'SESSION_IDLE',
    });
  });

  it('fails closed with SERVICE_UNAVAILABLE when Redis fails (RT-05)', async () => {
    const brokenStore: SessionActivityStore = {
      get: vi.fn().mockRejectedValue(new Error('Redis down')),
      set: vi.fn().mockRejectedValue(new Error('Redis down')),
      delete: vi.fn().mockRejectedValue(new Error('Redis down')),
      deleteMany: vi.fn().mockRejectedValue(new Error('Redis down')),
    };
    const failing = new SessionActivityService(brokenStore);
    const err = await failing.touchOrFail('fam-3').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GraphQLError);
    expect((err as GraphQLError).extensions.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('clears activity on logout and logoutAll', async () => {
    await service.recordLogin('fam-a');
    await service.recordLogin('fam-b');
    await service.clear('fam-a');
    await expect(service.touchOrFail('fam-a')).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED', reason: 'SESSION_IDLE' },
    });
    clock += ACTIVITY_TOUCH_INTERVAL_MS;
    await expect(service.touchOrFail('fam-b')).resolves.toBeUndefined();

    await service.clearMany(['fam-b']);
    await expect(service.touchOrFail('fam-b')).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED', reason: 'SESSION_IDLE' },
    });
  });
});
