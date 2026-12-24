import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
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
import { PrismaService } from '../prisma/prisma.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import {
  NOTIFICATIONS_REPOSITORY,
  type NotificationsRepository,
} from './notifications.repository.js';
import {
  buildNotificationContent,
  buildPushData,
  isUuid,
  parseAppVersion,
  parseDeviceId,
  parseFcmToken,
  parsePlatform,
  parseUuid,
} from './notifications.rules.js';
import type { RegisterDeviceInput } from './notifications.types.js';
import {
  PUSH_GATEWAY,
  type PushGateway,
  type PushSendResult,
} from './push-gateway.js';

export interface NotifyInput {
  /**
   * RBAC permission code to resolve active staff recipients (wildcards expanded, RT-03). A list means
   * the recipient must hold every code (e.g. approve and approve.unlimited above the purchase limit).
   */
  permission?: string | readonly string[];
  /** Explicit recipient user IDs (filtered to active staff with at least one role, RF-05). */
  userIds?: bigint[];
  type: NotificationType;
  referenceEntity?: string | null;
  referenceId?: string | null;
  title?: string | null;
  body?: string | null;
  meta?: Record<string, string | number | boolean | null>;
}

/** The signed-in user as the resolver knows it: `roles` holds the codes of their active roles. */
export interface StaffUser {
  id: bigint;
  roles: readonly string[];
}

const RETRY_BASE_DELAY_MS = 200;
/** Recipients whose pushes are sent at the same time. */
const DISPATCH_CONCURRENCY = 5;
/** Longest the shutdown waits for pushes in flight before letting the process exit. */
const SHUTDOWN_FLUSH_TIMEOUT_MS = 10_000;
/** Length of `NotificationLog.reference_entity`. */
const REFERENCE_ENTITY_MAX = 50;

/**
 * Staff push notifications & inbox service (PL-18).
 *
 * - Persists `NotificationLog` rows inside the caller's transaction (`tx`), so rolled-back
 *   operations never leave orphan notifications (RT-04).
 * - Dispatches FCM push asynchronously via `TransactionService.afterCommit`, with short retries
 *   for transient failures and automatic deactivation of invalid FCM tokens (RT-04 / RT-05).
 * - Never throws push delivery errors back to the business operation.
 * - On shutdown, waits (bounded) for pushes in flight before Prisma disconnects, since a dispatch
 *   still reads tokens and deactivates invalid ones; the inbox keeps every notice anyway.
 */
@Injectable()
export class NotificationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationService.name);
  private readonly maxRetries: number;
  private readonly pendingDispatches = new Set<Promise<void>>();
  private shutdownDrain?: Promise<void>;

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
    @Optional() private readonly prisma?: PrismaService,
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
   * With `tx`, the reads and inserts run on the caller's connection inside a savepoint: if they
   * fail, only the notices are undone, the error is rethrown and the caller's transaction stays
   * usable (the notifiers log it and keep the business operation).
   */
  async notify(input: NotifyInput, tx?: Tx): Promise<NotificationLog[]> {
    const created = tx
      ? await this.repo.inSavepoint(tx, () => this.createNotices(input, tx))
      : await this.createNotices(input);
    if (created.length === 0) return created;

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

  private async createNotices(
    input: NotifyInput,
    tx?: Tx,
  ): Promise<NotificationLog[]> {
    const recipientSet = new Set<bigint>();

    const permissions =
      typeof input.permission === 'string'
        ? [input.permission]
        : [...(input.permission ?? [])];
    if (permissions.length > 0) {
      let holders: Set<bigint> | null = null;
      for (const code of permissions) {
        const ids = await this.rbac.findUserIdsByPermission(code, tx);
        holders = new Set(
          holders ? ids.filter((id) => holders!.has(id)) : ids,
        );
      }
      for (const id of holders ?? []) recipientSet.add(id);
    }

    if (input.userIds && input.userIds.length > 0) {
      const staffOnly = await this.repo.filterActiveStaffIds(input.userIds, tx);
      for (const id of staffOnly) recipientSet.add(id);
    }

    const recipients = [...recipientSet];
    if (recipients.length === 0) return [];

    const { referenceEntity, referenceId } = this.reference(input);
    const content = buildNotificationContent({
      type: input.type,
      referenceEntity,
      referenceId,
      title: input.title,
      body: input.body,
      meta: input.meta,
    });

    // sent_at = when the notice enters the inbox (with the business operation); the push leaves after commit.
    const sentAt = this.now();
    return this.repo.createLogs(
      recipients.map((userId) => ({
        userId,
        notificationType: input.type,
        title: content.title,
        body: content.body,
        referenceEntity,
        referenceId,
        dataPayload: content.dataPayload as Prisma.InputJsonValue,
        sentAt,
      })),
      tx,
    );
  }

  /** Waits for all in-flight background push deliveries (tests and shutdown). */
  async flushPendingDispatches(): Promise<void> {
    while (this.pendingDispatches.size > 0) {
      await Promise.all(this.pendingDispatches);
    }
  }

  /**
   * Waits for pushes in flight for at most `timeoutMs`.
   * @returns true when every dispatch finished, false when the wait timed out.
   */
  async waitForDispatches(timeoutMs: number): Promise<boolean> {
    if (this.pendingDispatches.size === 0) return true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const done = this.flushPendingDispatches().then(() => true);
    const finished = await Promise.race([done, timedOut]);
    if (timer) clearTimeout(timer);
    return finished;
  }

  /**
   * Nest calls every `onModuleDestroy` (Prisma's `$disconnect` included) before any
   * `onApplicationShutdown`, and the order between global modules is not fixed. So the drain is
   * registered with Prisma to run before it disconnects, and also runs on this module's destroy;
   * both share one bounded wait.
   */
  onModuleInit(): void {
    this.prisma?.beforeDisconnect(() => this.drainForShutdown());
  }

  onModuleDestroy(): Promise<void> {
    return this.drainForShutdown();
  }

  /** Lets pushes in flight finish before shutdown, once and for at most `SHUTDOWN_FLUSH_TIMEOUT_MS`. */
  drainForShutdown(): Promise<void> {
    this.shutdownDrain ??= this.waitForDispatches(SHUTDOWN_FLUSH_TIMEOUT_MS).then(
      (finished) => {
        if (!finished) {
          this.logger.warn(
            `Shutdown with ${this.pendingDispatches.size} push dispatch(es) still in flight; their notices stay in the inbox`,
          );
        }
      },
    );
    return this.shutdownDrain;
  }

  // ---- Staff Device Registration & Inbox API (RT-06) ----

  async registerDevice(
    user: StaffUser,
    input: RegisterDeviceInput,
  ): Promise<UserDevice> {
    this.requireStaff(user);
    const fcmToken = parseFcmToken(input.fcmToken);
    const deviceId = parseDeviceId(input.deviceId);
    const platform = parsePlatform(input.platform);
    const appVersion = parseAppVersion(input.appVersion);
    const data = {
      userId: user.id,
      fcmToken,
      deviceId,
      platform,
      appVersion,
      now: this.now(),
    };
    return this.transactions.run((tx) => this.repo.upsertDevice(data, tx));
  }

  async unregisterDevice(
    user: StaffUser,
    deviceIdRaw: string,
  ): Promise<boolean> {
    this.requireStaff(user);
    const deviceId = parseDeviceId(deviceIdRaw);
    return this.repo.deactivateDevice(user.id, deviceId, this.now());
  }

  async myNotifications(
    user: StaffUser,
    unreadOnly?: boolean | null,
    skip?: number | null,
    take?: number | null,
  ): Promise<NotificationLog[]> {
    this.requireStaff(user);
    const p = page(skip, take);
    return this.repo.listForUser(user.id, Boolean(unreadOnly), p.skip, p.take);
  }

  async unreadNotificationsCount(user: StaffUser): Promise<number> {
    this.requireStaff(user);
    return this.repo.countUnread(user.id);
  }

  async markNotificationRead(
    user: StaffUser,
    publicIdRaw: string,
  ): Promise<NotificationLog> {
    this.requireStaff(user);
    const publicId = parseUuid(publicIdRaw, 'id');
    const updated = await this.repo.markRead(user.id, publicId, this.now());
    if (!updated) throw notFoundError();
    return updated;
  }

  async markAllNotificationsRead(user: StaffUser): Promise<number> {
    this.requireStaff(user);
    return this.repo.markAllRead(user.id, this.now());
  }

  // ---- Internal helpers ----

  /**
   * Staff = active user with at least one active role (RF-05). The roles come with the signed-in
   * user, loaded once per request by the JWT provider, so this costs no query.
   */
  private requireStaff(user: StaffUser): void {
    if (user.roles.length === 0) {
      throw new GraphQLError(t('errors.notifications.staffOnly'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }
  }

  /**
   * `reference_id` is a uuid column and `reference_entity` a varchar(50): an invalid value would fail
   * the INSERT inside the caller's transaction, so it is dropped with a warning and the notice is kept.
   */
  private reference(input: NotifyInput): {
    referenceEntity: string | null;
    referenceId: string | null;
  } {
    let referenceEntity = input.referenceEntity?.trim() || null;
    let referenceId = input.referenceId?.trim() || null;
    if (referenceId && !isUuid(referenceId)) {
      this.logger.warn(
        `Notification ${input.type} with a referenceId that is not a UUID; sent without reference`,
      );
      referenceId = null;
    }
    if (referenceEntity && referenceEntity.length > REFERENCE_ENTITY_MAX) {
      this.logger.warn(
        `Notification ${input.type} with a referenceEntity longer than ${REFERENCE_ENTITY_MAX}; sent without it`,
      );
      referenceEntity = null;
    }
    return { referenceEntity, referenceId: referenceId?.toLowerCase() ?? null };
  }

  private async dispatchLogs(
    logs: NotificationLog[],
    committedAtMs: number,
  ): Promise<void> {
    try {
      const userIds = [...new Set(logs.map((l) => l.userId))];
      const tokensByUser = await this.repo.findActiveTokensByUserIds(userIds);
      const queue = logs.filter(
        (log) => (tokensByUser.get(log.userId) ?? []).length > 0,
      );

      // Bounded concurrency: one slow recipient (retries with backoff) does not hold up the rest.
      const worker = async () => {
        for (let log = queue.shift(); log; log = queue.shift()) {
          await this.sendWithRetries(
            tokensByUser.get(log.userId) ?? [],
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
      };
      await Promise.all(
        Array.from(
          { length: Math.min(DISPATCH_CONCURRENCY, queue.length) },
          worker,
        ),
      );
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

      let result: PushSendResult;
      try {
        const latencyMs = Date.now() - committedAtMs;
        result = await this.gateway.send(pending, message);

        if (attempt === 0) {
          this.logger.debug(
            `Notification ${notificationPublicId} dispatched to ${pending.length} device(s) in ${latencyMs}ms (sent=${result.sentCount}, invalid=${result.invalidTokens.length}, retryable=${result.retryableTokens.length}, failed=${result.failedTokens.length})`,
          );
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Push send attempt ${attempt + 1}/${this.maxRetries + 1} failed for notification ${notificationPublicId}: ${msg}`,
        );
        continue;
      }

      // Only the tokens FCM asks to retry are sent again: the accepted ones must not get a duplicate,
      // even if deactivating the invalid ones fails below.
      pending = result.retryableTokens;

      if (result.invalidTokens.length > 0) {
        try {
          await this.repo.deactivateDevicesByTokens(result.invalidTokens);
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          this.logger.error(
            `Could not deactivate ${result.invalidTokens.length} invalid device(s) for notification ${notificationPublicId}: ${msg}`,
          );
        }
      }
    }

    if (pending.length > 0) {
      this.logger.error(
        `Notification ${notificationPublicId} exhausted ${this.maxRetries + 1} push attempt(s) for ${pending.length} device(s); inbox record preserved`,
      );
    }
  }
}
