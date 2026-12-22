import { Field, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';

export enum AuthClient {
  WEB = 'WEB',
  MOBILE = 'MOBILE',
  BACKOFFICE = 'BACKOFFICE',
}

registerEnumType(AuthClient, {
  name: 'AuthClient',
  description: 'Client environment initiating the session (WEB, MOBILE, or BACKOFFICE)',
});

@InputType({ description: 'Public sign-up of a customer account' })
export class RegisterInput {
  @Field(() => String, { nullable: true, description: '3 to 50 characters: letters, digits, dot, hyphen or underscore. Stored lowercased' })
  username?: string | null;

  @Field(() => String, { nullable: true })
  email?: string | null;

  @Field(() => String, { nullable: true })
  fullName?: string | null;

  @Field(() => String, { nullable: true, description: '8 to 128 characters' })
  password?: string | null;
}

@InputType()
export class LoginInput {
  @Field(() => String, { nullable: true, description: 'Email or username' })
  login?: string | null;

  @Field(() => String, { nullable: true })
  password?: string | null;

  @Field(() => AuthClient, {
    nullable: true,
    defaultValue: AuthClient.WEB,
    description: 'Client environment (WEB, MOBILE, or BACKOFFICE). BACKOFFICE requires at least one staff role',
  })
  client?: AuthClient | null;
}

@ObjectType({ description: 'The signed-in user' })
export class Me {
  @Field(() => String, { description: 'Public id (UUIDv7)' })
  id!: string;

  @Field(() => String)
  username!: string;

  @Field(() => String)
  email!: string;

  @Field(() => String)
  fullName!: string;

  @Field(() => Boolean)
  emailVerified!: boolean;

  @Field(() => [String], { description: 'Role codes. Empty for customers who registered themselves' })
  roles!: string[];

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Partner record of the user (GC-04): the customer their quotes and orders belong to',
  })
  partnerId!: bigint | null;
}

@ObjectType({ description: 'Account created pending email confirmation' })
export class RegisterResult {
  @Field(() => Me)
  user!: Me;

  @Field(() => Boolean, {
    description: 'Whether the confirmation email was accepted by the mail transport',
  })
  verificationSent!: boolean;
}

@ObjectType({
  description:
    'Send accessToken as "Authorization: Bearer <token>". Use refreshToken with the refreshToken mutation before it expires',
})
export class AuthPayload {
  @Field(() => String)
  accessToken!: string;

  @Field(() => Int, { description: 'Seconds until the access token expires' })
  expiresIn!: number;

  @Field(() => String, { description: 'Opaque single-use refresh token' })
  refreshToken!: string;

  @Field(() => Int, { description: 'Seconds until the refresh token expires' })
  refreshExpiresIn!: number;

  @Field(() => Me)
  user!: Me;
}
