import type { Tx } from '../common/transaction.js';
import type {
  DevicePlatform,
  NotificationLog,
  NotificationType,
  Prisma,
  UserDevice,
} from '../generated/prisma/client.js';

export const NOTIFICATIONS_REPOSITORY = Symbol('NOTIFICATIONS_REPOSITORY');

export interface UpsertDeviceData {
  userId: bigint;
  fcmToken: string;
  deviceId: string;
  platform: DevicePlatform;
  appVersion: string | null;
  now: Date;
}

export interface NewNotificationLog {
  userId: bigint;
  notificationType: NotificationType;
  title: string;
  body: string;
  referenceEntity: string | null;
  referenceId: string | null;
  dataPayload: Prisma.InputJsonValue;
  sentAt: Date;
}

export interface NotificationsRepository {
  /** Filters explicit userIds down to active staff with at least one active role (RF-05). */
  filterActiveStaffIds(userIds: bigint[], tx?: Tx): Promise<bigint[]>;
  /**
   * Upserts by unique `fcmToken`, reassigning ownership to `userId` and marking active (RT-06), and
   * deactivates the other active tokens of the same `deviceId` (token rotation, new owner).
   */
  upsertDevice(data: UpsertDeviceData, tx: Tx): Promise<UserDevice>;
  /** Deactivates the user's device matching `deviceId`. Returns true if any row was updated. */
  deactivateDevice(
    userId: bigint,
    deviceId: string,
    now: Date,
  ): Promise<boolean>;
  /** Deactivates devices whose FCM tokens were rejected permanently by Firebase (RT-05). */
  deactivateDevicesByTokens(tokens: string[]): Promise<number>;
  /** Returns active FCM tokens grouped by `userId`. */
  findActiveTokensByUserIds(userIds: bigint[]): Promise<Map<bigint, string[]>>;
  /**
   * Runs `fn` inside a savepoint of `tx`: if it fails, only its writes are undone and the error is
   * rethrown, leaving the caller's transaction usable (PostgreSQL rejects every later statement of
   * a transaction whose statement failed).
   */
  inSavepoint<T>(tx: Tx, fn: () => Promise<T>): Promise<T>;
  /** Inserts one NotificationLog per recipient, inside `tx` when provided (RT-04). */
  createLogs(
    logs: NewNotificationLog[],
    tx?: Tx,
  ): Promise<NotificationLog[]>;
  listForUser(
    userId: bigint,
    unreadOnly: boolean,
    skip: number,
    take: number,
  ): Promise<NotificationLog[]>;
  countUnread(userId: bigint): Promise<number>;
  /** Marks a single notification owned by `userId` as read; returns null if missing or foreign. */
  markRead(
    userId: bigint,
    publicId: string,
    now: Date,
  ): Promise<NotificationLog | null>;
  /** Marks all unread notifications of `userId` as read; returns count updated. */
  markAllRead(userId: bigint, now: Date): Promise<number>;
}
