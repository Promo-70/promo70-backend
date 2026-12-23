import { Injectable } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
import type {
  NotificationLog,
  UserDevice,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  NewNotificationLog,
  NotificationsRepository,
  UpsertDeviceData,
} from './notifications.repository.js';

@Injectable()
export class PrismaNotificationsRepository implements NotificationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async isStaffUser(userId: bigint): Promise<boolean> {
    const count = await this.prisma.userRole.count({
      where: {
        userId,
        user: { isActive: true },
        role: { isActive: true },
      },
    });
    return count > 0;
  }

  async filterActiveStaffIds(userIds: bigint[]): Promise<bigint[]> {
    if (userIds.length === 0) return [];
    const rows = await this.prisma.userRole.findMany({
      where: {
        userId: { in: userIds },
        user: { isActive: true },
        role: { isActive: true },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    return rows.map((r) => r.userId);
  }

  upsertDevice(data: UpsertDeviceData): Promise<UserDevice> {
    return this.prisma.userDevice.upsert({
      where: { fcmToken: data.fcmToken },
      create: {
        userId: data.userId,
        fcmToken: data.fcmToken,
        deviceId: data.deviceId,
        platform: data.platform,
        appVersion: data.appVersion,
        isActive: true,
        lastActiveAt: data.now,
      },
      update: {
        userId: data.userId,
        deviceId: data.deviceId,
        platform: data.platform,
        appVersion: data.appVersion,
        isActive: true,
        lastActiveAt: data.now,
      },
    });
  }

  async deactivateDevice(
    userId: bigint,
    deviceId: string,
    now: Date,
  ): Promise<boolean> {
    const { count } = await this.prisma.userDevice.updateMany({
      where: { userId, deviceId, isActive: true },
      data: { isActive: false, lastActiveAt: now },
    });
    return count > 0;
  }

  async deactivateDevicesByTokens(tokens: string[]): Promise<number> {
    if (tokens.length === 0) return 0;
    const { count } = await this.prisma.userDevice.updateMany({
      where: { fcmToken: { in: tokens }, isActive: true },
      data: { isActive: false },
    });
    return count;
  }

  async findActiveTokensByUserIds(
    userIds: bigint[],
  ): Promise<Map<bigint, string[]>> {
    const result = new Map<bigint, string[]>();
    if (userIds.length === 0) return result;
    const rows = await this.prisma.userDevice.findMany({
      where: { userId: { in: userIds }, isActive: true },
      select: { userId: true, fcmToken: true },
    });
    for (const row of rows) {
      const list = result.get(row.userId) ?? [];
      list.push(row.fcmToken);
      result.set(row.userId, list);
    }
    return result;
  }

  async createLogs(
    logs: NewNotificationLog[],
    tx?: Tx,
  ): Promise<NotificationLog[]> {
    if (logs.length === 0) return [];
    const client = tx ?? this.prisma;
    const created: NotificationLog[] = [];
    for (const log of logs) {
      created.push(
        await client.notificationLog.create({
          data: {
            userId: log.userId,
            notificationType: log.notificationType,
            title: log.title,
            body: log.body,
            referenceEntity: log.referenceEntity,
            referenceId: log.referenceId,
            dataPayload: log.dataPayload,
            isRead: false,
            sentAt: log.sentAt,
          },
        }),
      );
    }
    return created;
  }

  listForUser(
    userId: bigint,
    unreadOnly: boolean,
    skip: number,
    take: number,
  ): Promise<NotificationLog[]> {
    return this.prisma.notificationLog.findMany({
      where: {
        userId,
        ...(unreadOnly ? { isRead: false } : {}),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  countUnread(userId: bigint): Promise<number> {
    return this.prisma.notificationLog.count({
      where: { userId, isRead: false },
    });
  }

  async markRead(
    userId: bigint,
    publicId: string,
    now: Date,
  ): Promise<NotificationLog | null> {
    const existing = await this.prisma.notificationLog.findFirst({
      where: { publicId, userId },
    });
    if (!existing) return null;
    if (existing.isRead) return existing;
    return this.prisma.notificationLog.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: now },
    });
  }

  async markAllRead(userId: bigint, now: Date): Promise<number> {
    const { count } = await this.prisma.notificationLog.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: now },
    });
    return count;
  }
}
