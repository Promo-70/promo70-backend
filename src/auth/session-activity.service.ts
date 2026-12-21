import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import type { Redis } from 'ioredis';
import {
  DEFAULT_BACKOFFICE_IDLE_TTL,
  parseDurationMs,
} from '../config/env.validation.js';
import '../i18n/translations.js';

export const SESSION_ACTIVITY_STORE = Symbol('SESSION_ACTIVITY_STORE');
export const ACTIVITY_KEY_PREFIX = 'auth:activity:';
export const ACTIVITY_TOUCH_INTERVAL_MS = 60_000;

export interface SessionActivityStore {
  get(familyId: string): Promise<number | null>;
  set(familyId: string, lastActivityAtMs: number, ttlMs: number): Promise<void>;
  delete(familyId: string): Promise<void>;
  deleteMany(familyIds: string[]): Promise<void>;
}

/**
 * Redis-backed activity tracker storing `auth:activity:{familyId}` = lastActivityAt (epoch ms)
 * with TTL `AUTH_BACKOFFICE_IDLE_TTL`.
 */
export class RedisSessionActivityStore implements SessionActivityStore {
  constructor(private readonly redis: Redis) {}

  private key(familyId: string): string {
    return `${ACTIVITY_KEY_PREFIX}${familyId}`;
  }

  async get(familyId: string): Promise<number | null> {
    const raw = await this.redis.get(this.key(familyId));
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }

  async set(familyId: string, lastActivityAtMs: number, ttlMs: number): Promise<void> {
    await this.redis.set(this.key(familyId), String(lastActivityAtMs), 'PX', Math.max(1, Math.round(ttlMs)));
  }

  async delete(familyId: string): Promise<void> {
    await this.redis.del(this.key(familyId));
  }

  async deleteMany(familyIds: string[]): Promise<void> {
    if (familyIds.length === 0) return;
    await this.redis.del(...familyIds.map((fid) => this.key(fid)));
  }
}

/**
 * In-memory activity store for unit tests and local development without `REDIS_URL`.
 */
export class MemorySessionActivityStore implements SessionActivityStore {
  private readonly entries = new Map<string, { lastActivityAtMs: number; expiresAtMs: number }>();

  /** Clock used for expiration checks; replaced in tests. */
  now = () => Date.now();

  async get(familyId: string): Promise<number | null> {
    const entry = this.entries.get(familyId);
    if (!entry) return null;
    if (this.now() >= entry.expiresAtMs) {
      this.entries.delete(familyId);
      return null;
    }
    return entry.lastActivityAtMs;
  }

  async set(familyId: string, lastActivityAtMs: number, ttlMs: number): Promise<void> {
    this.entries.set(familyId, {
      lastActivityAtMs,
      expiresAtMs: lastActivityAtMs + ttlMs,
    });
  }

  async delete(familyId: string): Promise<void> {
    this.entries.delete(familyId);
  }

  async deleteMany(familyIds: string[]): Promise<void> {
    for (const fid of familyIds) {
      this.entries.delete(fid);
    }
  }
}

/**
 * Tracks idle expiration for `BACKOFFICE` sessions (PL-14).
 *
 * - Stores `auth:activity:{familyId}` with TTL `AUTH_BACKOFFICE_IDLE_TTL` (default 30m).
 * - Renews at most once per minute (`ACTIVITY_TOUCH_INTERVAL_MS`) to avoid writing on every request.
 * - Fails closed (`SERVICE_UNAVAILABLE`) if Redis is unreachable so idle enforcement is never bypassed.
 */
@Injectable()
export class SessionActivityService {
  private readonly logger = new Logger(SessionActivityService.name);
  readonly idleTtlMs: number;
  readonly touchIntervalMs = ACTIVITY_TOUCH_INTERVAL_MS;

  /** Clock, replaced in tests. */
  now = () => Date.now();

  constructor(
    @Inject(SESSION_ACTIVITY_STORE) private readonly store: SessionActivityStore,
    @Optional() config?: ConfigService,
  ) {
    const rawIdleTtl =
      config?.get<string | number>('AUTH_BACKOFFICE_IDLE_TTL') ?? DEFAULT_BACKOFFICE_IDLE_TTL;
    this.idleTtlMs = parseDurationMs(rawIdleTtl, 'AUTH_BACKOFFICE_IDLE_TTL');
  }

  async recordLogin(familyId: string): Promise<void> {
    try {
      await this.store.set(familyId, this.now(), this.idleTtlMs);
    } catch (error) {
      this.logger.error(
        `Failed to record backoffice session activity (familyId=${familyId}): ${(error as Error).message}`,
      );
      throw serviceUnavailableError();
    }
  }

  /**
   * Verifies that the backoffice session is not idle and refreshes its TTL at most once per minute.
   * Throws `UNAUTHENTICATED` (`reason: 'SESSION_IDLE'`) when expired/missing, or `SERVICE_UNAVAILABLE`
   * when Redis fails (fail-closed, RT-05).
   */
  async touchOrFail(familyId: string): Promise<void> {
    let lastActivityAtMs: number | null;
    try {
      lastActivityAtMs = await this.store.get(familyId);
    } catch (error) {
      this.logger.error(
        `Failed to read backoffice session activity (familyId=${familyId}): ${(error as Error).message}`,
      );
      throw serviceUnavailableError();
    }

    const currentMs = this.now();
    if (lastActivityAtMs === null || currentMs - lastActivityAtMs >= this.idleTtlMs) {
      if (lastActivityAtMs !== null) {
        await this.store.delete(familyId).catch(() => undefined);
      }
      throw sessionIdleError();
    }

    if (currentMs - lastActivityAtMs >= this.touchIntervalMs) {
      try {
        await this.store.set(familyId, currentMs, this.idleTtlMs);
      } catch (error) {
        this.logger.error(
          `Failed to renew backoffice session activity (familyId=${familyId}): ${(error as Error).message}`,
        );
        throw serviceUnavailableError();
      }
    }
  }

  async clear(familyId: string): Promise<void> {
    try {
      await this.store.delete(familyId);
    } catch (error) {
      this.logger.error(
        `Failed to clear backoffice session activity (familyId=${familyId}): ${(error as Error).message}`,
      );
    }
  }

  async clearMany(familyIds: string[]): Promise<void> {
    if (familyIds.length === 0) return;
    try {
      await this.store.deleteMany(familyIds);
    } catch (error) {
      this.logger.error(
        `Failed to clear backoffice session activities: ${(error as Error).message}`,
      );
    }
  }
}

export function sessionIdleError(): GraphQLError {
  return new GraphQLError(t('errors.auth.sessionIdle'), {
    extensions: { code: 'UNAUTHENTICATED', reason: 'SESSION_IDLE' },
  });
}

function serviceUnavailableError(): GraphQLError {
  return new GraphQLError(t('errors.auth.serviceUnavailable'), {
    extensions: { code: 'SERVICE_UNAVAILABLE' },
  });
}
