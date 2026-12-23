import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { notFoundError, page } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { DEFAULT_NOTIFICATIONS_SEND_RETRIES } from '../config/env.validation.js';
import type {
  NotificationLog,
  NotificationType,
  Prisma,
  UserDevice,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { RbacService } from '../rbac/rbac.service.js';
import {
  NOTIFICATIONS_REPOSITORY,
  type NotificationsRepository,
} from './notifications.repository.js';
import {
  buildNotificationContent,
  buildPushData,
  parseAppVersion,
  parseDeviceId,
  parseFcmToken,
  parsePlatform,
  parseUuid,
} from './notifications.rules.js';
import type { RegisterDeviceInput } from './notifications.types.js';
import { PUSH_GATEWAY, type PushGateway } from './push-gateway.js';

export interface NotifyInput {
  /** RBAC permission code to resolve active staff recipients (wildcards expanded, RT-03). */
  permission?: string;
  /** Explicit recipient user IDs (filtered to active staff with at least one role, RF-05). */
  userIds?: bigint[];
  type: NotificationType;
  referenceEntity?: string | null;
  referenceId?: string | null;
  title?: string | null;
  body?: string | null;
  meta?: Record<string, string | number | boolean | null>;
}

const RETRY_BASE_DELAY_MS = 200;

/**
 * Staff push notifications & inbox service (PL-18).
 *
 * - Persists `NotificationLog` rows inside the caller's transaction (`tx`), so rolled-back
 *   operations never leave orphan notifications (RT-04).
 * - Dispatches FCM push asynchronously via `TransactionService.afterCommit`, with short retries
 *   for transient failures and automatic deactivation of invalid FCM tokens (RT-04 / RT-05).
 * - Never throws push delivery errors back to the business operation.
 */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);
  private readonly maxRetries: number;
  private readonly pendingDispatches = new Set<Promise<void>>();

  /** Clock, replaceable in tests. */
  now = () => new Date();

  /** Delay helper, replaceable in tests to avoid waiting on backoff timers. */
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  constructor(
    @Inject(NOTIFICATIONS_REPOSITORY)
    private readonly repo: NotificationsRepository,
    @Inject(PUSH_GATEWAY) private readonly gateway: PushGateway,
    private readonly rbac: RbacService,
    private readonly transactions: TransactionService,
    @Optional() config?: ConfigService,
  ) {
    const raw = config?.get<number | string>('NOTIFICATIONS_SEND_RETRIES');
    const parsed = Number(raw);
    this.maxRetries =
      raw !== undefined &&
      raw !== null &&
      raw !== '' &&
      Number.isInteger(parsed) &&
      parsed >= 0
        ? parsed
        : DEFAULT_NOTIFICATIONS_SEND_RETRIES;
  }

  /**
   * Resolves staff recipients, inserts `NotificationLog` rows (in `tx` if provided),
   * and schedules asynchronous push delivery after commit (RT-03 / RT-04).
   */
  async notify(input: NotifyInput, tx?: Tx): Promise<NotificationLog[]> {
    const recipientSet = new Set<bigint>();

    if (input.permission) {
      const byPerm = await this.rbac.findUserIdsByPermission(input.permission);
      for (const id of byPerm) recipientSet.add(id);
    }

    if (input.userIds && input.userIds.length > 0) {
      const staffOnly = await this.repo.filterActiveStaffIds(input.userIds);
      for (const id of staffOnly) recipientSet.add(id);
    }

    const recipients = [...recipientSet];
    if (recipients.length === 0) return [];

    const content = buildNotificationContent({
      type: input.type,
      referenceEntity: input.referenceEntity,
      referenceId: input.referenceId,
      title: input.title,
      body: input.body,
      meta: input.meta,
    });

    const sentAt = this.now();
    const created = await this.repo.createLogs(
      recipients.map((userId) => ({
        userId,
        notificationType: input.type,
        title: content.title,
        body: content.body,
        referenceEntity: input.referenceEntity?.trim() || null,
        referenceId: input.referenceId?.trim() || null,
        dataPayload: content.dataPayload as Prisma.InputJsonValue,
        sentAt,
      })),
      tx,
    );

    const schedule = () => {
      const committedAtMs = Date.now();
      const job = this.dispatchLogs(created, committedAtMs).finally(() => {
        this.pendingDispatches.delete(job);
      });
      this.pendingDispatches.add(job);
    };

    if (tx) {
      this.transactions.afterCommit(tx, schedule);
    } else {
      schedule();
    }

    return created;
  }

  /** Waits for all in-flight background push deliveries (used by tests). */
  async flushPendingDispatches(): Promise<void> {
    while (this.pendingDispatches.size > 0) {
      await Promise.all([...this.pendingDispatches]);
    }
  }

  // ---- Staff Device Registration & Inbox API (RT-06) ----

  async registerDevice(
    userId: bigint,
    input: RegisterDeviceInput,
  ): Promise<UserDevice> {
    await this.requireStaff(userId);
    const fcmToken = parseFcmToken(input.fcmToken);
    const deviceId = parseDeviceId(input.deviceId);
    const platform = parsePlatform(input.platform);
    const appVersion = parseAppVersion(input.appVersion);

    return this.repo.upsertDevice({
      userId,
      fcmToken,
      deviceId,
      platform,
      appVersion,
      now: this.now(),
    });
  }

  async unregisterDevice(userId: bigint, deviceIdRaw: string): Promise<boolean> {
    await this.requireStaff(userId);
    const deviceId = parseDeviceId(deviceIdRaw);
    return this.repo.deactivateDevice(userId, deviceId, this.now());
  }

  async myNotifications(
    userId: bigint,
    unreadOnly?: boolean | null,
    skip?: number | null,
    take?: number | null,
  ): Promise<NotificationLog[]> {
    await this.requireStaff(userId);
    const p = page(skip, take);
    return this.repo.listForUser(userId, Boolean(unreadOnly), p.skip, p.take);
  }

  async unreadNotificationsCount(userId: bigint): Promise<number> {
    await this.requireStaff(userId);
    return this.repo.countUnread(userId);
  }

  async markNotificationRead(
    userId: bigint,
    publicIdRaw: string,
  ): Promise<NotificationLog> {
    await this.requireStaff(userId);
    const publicId = parseUuid(publicIdRaw, 'id');
    const updated = await this.repo.markRead(userId, publicId, this.now());
    if (!updated) throw notFoundError();
    return updated;
  }

  async markAllNotificationsRead(userId: bigint): Promise<number> {
    await this.requireStaff(userId);
    return this.repo.markAllRead(userId, this.now());
  }

  // ---- Internal helpers ----

  private async requireStaff(userId: bigint): Promise<void> {
    const isStaff = await this.repo.isStaffUser(userId);
    if (!isStaff) {
      throw new GraphQLError(t('errors.notifications.staffOnly'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }
  }

  private async dispatchLogs(
    logs: NotificationLog[],
    committedAtMs: number,
  ): Promise<void> {
    try {
      const userIds = [...new Set(logs.map((l) => l.userId))];
      const tokensByUser = await this.repo.findActiveTokensByUserIds(userIds);

      for (const log of logs) {
        const tokens = tokensByUser.get(log.userId) ?? [];
        if (tokens.length === 0) continue;

        await this.sendWithRetries(
          tokens,
          {
            title: log.title,
            body: log.body,
            data: buildPushData({
              notificationPublicId: log.publicId,
              notificationType: log.notificationType,
              referenceEntity: log.referenceEntity,
              referenceId: log.referenceId,
            }),
          },
          log.publicId,
          committedAtMs,
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Unexpected notification dispatch error: ${message}`);
    }
  }

  private async sendWithRetries(
    initialTokens: string[],
    message: { title: string; body: string; data: Record<string, string> },
    notificationPublicId: string,
    committedAtMs: number,
  ): Promise<void> {
    let pending = [...initialTokens];

    for (let attempt = 0; attempt <= this.maxRetries && pending.length > 0; attempt++) {
      if (attempt > 0) {
        await this.sleep(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1));
      }

      try {
        const latencyMs = Date.now() - committedAtMs;
        const result = await this.gateway.send(pending, message);

        if (attempt === 0) {
          this.logger.debug(
            `Notification ${notificationPublicId} dispatched to ${pending.length} device(s) in ${latencyMs}ms (sent=${result.sentCount}, invalid=${result.invalidTokens.length}, retryable=${result.retryableTokens.length})`,
          );
        }

        if (result.invalidTokens.length > 0) {
          await this.repo.deactivateDevicesByTokens(result.invalidTokens);
        }

        pending = result.retryableTokens;
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Push send attempt ${attempt + 1}/${this.maxRetries + 1} failed for notification ${notificationPublicId}: ${msg}`,
        );
      }
    }

    if (pending.length > 0) {
      this.logger.error(
        `Notification ${notificationPublicId} exhausted ${this.maxRetries + 1} push attempt(s) for ${pending.length} device(s); inbox record preserved`,
      );
    }
  }
}
