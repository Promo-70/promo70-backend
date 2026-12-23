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

  async isStaffUser(userId: bigint): Promise<boolean> {
    return this.staffUserIds.has(userId);
  }

  async filterActiveStaffIds(userIds: bigint[]): Promise<bigint[]> {
    return [...new Set(userIds)].filter((id) => this.staffUserIds.has(id));
  }

  async upsertDevice(data: UpsertDeviceData): Promise<UserDevice> {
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

  async createLogs(logs: NewNotificationLog[]): Promise<NotificationLog[]> {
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
      this.logs.set(row.publicId, row);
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
