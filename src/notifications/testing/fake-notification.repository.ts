import { randomUUID } from 'node:crypto';
import type {
  NotificationLog,
  Prisma,
  UserDevice,
} from '../../generated/prisma/client.js';
import type {
  NewNotificationLog,
  NotificationsRepository,
  UpsertDeviceData,
} from '../notifications.repository.js';

/**
 * A fake transaction: notices created with it stay staged until `commit()`, as rows written in a
 * real transaction are invisible (and lost on rollback) until it commits.
 */
export class FakeNotificationTx {
  readonly staged: NotificationLog[] = [];
}

/** In-memory NotificationsRepository for PL-18 unit tests. */
export class FakeNotificationRepository implements NotificationsRepository {
  private deviceSeq = 1n;
  private logSeq = 1n;
  readonly staffUserIds = new Set<bigint>();
  readonly devices = new Map<string, UserDevice>(); // keyed by fcmToken
  readonly logs = new Map<string, NotificationLog>(); // keyed by publicId

  seedStaff(userId: bigint) {
    this.staffUserIds.add(userId);
  }

  async filterActiveStaffIds(
    userIds: bigint[],
    _tx?: unknown,
  ): Promise<bigint[]> {
    return [...new Set(userIds)].filter((id) => this.staffUserIds.has(id));
  }

  async upsertDevice(
    data: UpsertDeviceData,
    _tx?: unknown,
  ): Promise<UserDevice> {
    for (const [token, dev] of this.devices.entries()) {
      if (
        dev.deviceId === data.deviceId &&
        dev.isActive &&
        token !== data.fcmToken
      ) {
        this.devices.set(token, {
          ...dev,
          isActive: false,
          lastActiveAt: data.now,
        });
      }
    }
    const existing = this.devices.get(data.fcmToken);
    if (existing) {
      const updated: UserDevice = {
        ...existing,
        userId: data.userId,
        deviceId: data.deviceId,
        platform: data.platform,
        appVersion: data.appVersion,
        isActive: true,
        lastActiveAt: data.now,
      };
      this.devices.set(data.fcmToken, updated);
      return updated;
    }
    const created: UserDevice = {
      id: this.deviceSeq++,
      publicId: randomUUID(),
      userId: data.userId,
      fcmToken: data.fcmToken,
      deviceId: data.deviceId,
      platform: data.platform,
      appVersion: data.appVersion,
      isActive: true,
      lastActiveAt: data.now,
      createdAt: data.now,
    };
    this.devices.set(data.fcmToken, created);
    return created;
  }

  async deactivateDevice(
    userId: bigint,
    deviceId: string,
    now: Date,
  ): Promise<boolean> {
    let changed = false;
    for (const [token, dev] of this.devices.entries()) {
      if (dev.userId === userId && dev.deviceId === deviceId && dev.isActive) {
        this.devices.set(token, {
          ...dev,
          isActive: false,
          lastActiveAt: now,
        });
        changed = true;
      }
    }
    return changed;
  }

  async deactivateDevicesByTokens(tokens: string[]): Promise<number> {
    let count = 0;
    for (const token of tokens) {
      const dev = this.devices.get(token);
      if (dev && dev.isActive) {
        this.devices.set(token, { ...dev, isActive: false });
        count++;
      }
    }
    return count;
  }

  async findActiveTokensByUserIds(
    userIds: bigint[],
  ): Promise<Map<bigint, string[]>> {
    const target = new Set(userIds);
    const map = new Map<bigint, string[]>();
    for (const dev of this.devices.values()) {
      if (dev.isActive && target.has(dev.userId)) {
        const list = map.get(dev.userId) ?? [];
        list.push(dev.fcmToken);
        map.set(dev.userId, list);
      }
    }
    return map;
  }

  /** Undoes the notices staged by `fn` in `tx` when it fails, as a savepoint would. */
  async inSavepoint<T>(tx: unknown, fn: () => Promise<T>): Promise<T> {
    const staged = tx instanceof FakeNotificationTx ? tx.staged.length : 0;
    try {
      return await fn();
    } catch (error) {
      if (tx instanceof FakeNotificationTx) tx.staged.length = staged;
      throw error;
    }
  }

  /** Makes the notices staged in `tx` visible, as a commit would. */
  commit(tx: FakeNotificationTx): void {
    for (const row of tx.staged.splice(0)) this.logs.set(row.publicId, row);
  }

  async createLogs(
    logs: NewNotificationLog[],
    tx?: unknown,
  ): Promise<NotificationLog[]> {
    const created: NotificationLog[] = [];
    for (const log of logs) {
      const row: NotificationLog = {
        id: this.logSeq++,
        publicId: randomUUID(),
        userId: log.userId,
        notificationType: log.notificationType,
        title: log.title,
        body: log.body,
        referenceEntity: log.referenceEntity,
        referenceId: log.referenceId,
        dataPayload: log.dataPayload as unknown as Prisma.JsonValue,
        isRead: false,
        sentAt: log.sentAt,
        readAt: null,
      };
      if (tx instanceof FakeNotificationTx) tx.staged.push(row);
      else this.logs.set(row.publicId, row);
      created.push(row);
    }
    return created;
  }

  async listForUser(
    userId: bigint,
    unreadOnly: boolean,
    skip: number,
    take: number,
  ): Promise<NotificationLog[]> {
    return [...this.logs.values()]
      .filter((l) => l.userId === userId && (!unreadOnly || !l.isRead))
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
      .slice(skip, skip + take);
  }

  async countUnread(userId: bigint): Promise<number> {
    return [...this.logs.values()].filter(
      (l) => l.userId === userId && !l.isRead,
    ).length;
  }

  async markRead(
    userId: bigint,
    publicId: string,
    now: Date,
  ): Promise<NotificationLog | null> {
    const existing = this.logs.get(publicId);
    if (!existing || existing.userId !== userId) return null;
    if (existing.isRead) return existing;
    const updated: NotificationLog = {
      ...existing,
      isRead: true,
      readAt: now,
    };
    this.logs.set(publicId, updated);
    return updated;
  }

  async markAllRead(userId: bigint, now: Date): Promise<number> {
    let count = 0;
    for (const [id, log] of this.logs.entries()) {
      if (log.userId === userId && !log.isRead) {
        this.logs.set(id, { ...log, isRead: true, readAt: now });
        count++;
      }
    }
    return count;
  }
}
