import { CurrentUser } from '@nestjs/authentication';
import { Args, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { NotificationLog, UserDevice } from '../graphql/generated/models.js';
import { NotificationService } from './notifications.service.js';
import { RegisterDeviceInput } from './notifications.types.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

@Resolver()
export class NotificationsResolver {
  constructor(private readonly service: NotificationService) {}

  @Mutation(() => UserDevice, {
    description:
      'Registers or updates a staff device FCM token (upserts by fcmToken and reassigns to signed-in user, PL-18)',
  })
  registerDevice(
    @Args('input', { type: () => RegisterDeviceInput })
    input: RegisterDeviceInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.registerDevice(user.id, input);
  }

  @Mutation(() => Boolean, {
    description:
      'Deactivates a staff device by deviceId so it no longer receives push notifications (PL-18)',
  })
  unregisterDevice(
    @Args('deviceId', { type: () => String }) deviceId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.unregisterDevice(user.id, deviceId);
  }

  @Query(() => [NotificationLog], {
    description:
      'Paginated notification inbox of the signed-in staff user (PL-18)',
  })
  myNotifications(
    @CurrentUser() user: AuthUser,
    @Args('unreadOnly', { type: () => Boolean, nullable: true })
    unreadOnly?: boolean | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.myNotifications(user.id, unreadOnly, skip, take);
  }

  @Query(() => Int, {
    description:
      'Count of unread notifications for the signed-in staff user (PL-18)',
  })
  unreadNotificationsCount(@CurrentUser() user: AuthUser) {
    return this.service.unreadNotificationsCount(user.id);
  }

  @Mutation(() => NotificationLog, {
    description:
      'Marks a single notification owned by the signed-in staff user as read (PL-18)',
  })
  markNotificationRead(
    @Args('id', {
      type: () => String,
      description: 'Notification publicId (UUID)',
    })
    id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.markNotificationRead(user.id, id);
  }

  @Mutation(() => Int, {
    description:
      'Marks all unread notifications of the signed-in staff user as read; returns count updated (PL-18)',
  })
  markAllNotificationsRead(@CurrentUser() user: AuthUser) {
    return this.service.markAllNotificationsRead(user.id);
  }
}
