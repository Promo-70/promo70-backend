import { Field, InputType } from '@nestjs/graphql';
import { DevicePlatform } from '../graphql/generated/enums.js';

@InputType({
  description:
    'Registers or reassigns a staff mobile/web device FCM token for push notifications (PL-18 RT-06)',
})
export class RegisterDeviceInput {
  @Field(() => String, {
    nullable: true,
    description: 'Firebase Cloud Messaging registration token (UNIQUE)',
  })
  fcmToken?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Stable device identifier (up to 100 chars)',
  })
  deviceId?: string | null;

  @Field(() => DevicePlatform, {
    nullable: true,
    description: 'Device platform: ANDROID, IOS, or WEB',
  })
  platform?: DevicePlatform | null;

  @Field(() => String, {
    nullable: true,
    description: 'Optional application version string (up to 30 chars)',
  })
  appVersion?: string | null;
}
