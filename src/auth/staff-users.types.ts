import { Field, ID, InputType, ObjectType } from '@nestjs/graphql';
import { User } from '../graphql/generated/models.js';

@InputType({
  description:
    'Staff account: active at once with its roles; the employee chooses the password from the emailed link',
})
export class CreateStaffUserInput {
  @Field(() => String, { nullable: true, description: '3 to 50: a-z, 0-9, dot, dash, underscore' })
  username?: string | null;

  @Field(() => String, { nullable: true })
  email?: string | null;

  @Field(() => String, { nullable: true })
  fullName?: string | null;

  @Field(() => [String], { nullable: true, description: 'At least one active role code' })
  roleCodes?: string[] | null;
}

@ObjectType()
export class StaffUserPayload {
  @Field(() => User)
  user: User;

  @Field(() => Boolean, {
    description: 'False when the invitation email could not be sent; the link can be requested with requestPasswordReset',
  })
  invitationSent: boolean;
}

@InputType()
export class SetUserActiveInput {
  @Field(() => ID, { nullable: true })
  publicId?: string | null;

  @Field(() => Boolean, { nullable: true })
  active?: boolean | null;

  @Field(() => String, {
    nullable: true,
    description: 'Required to deactivate; kept in the audit log',
  })
  reason?: string | null;
}
