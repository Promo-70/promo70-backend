import { Field, InputType, Int, ObjectType } from '@nestjs/graphql';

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

  @Field(() => [String], { description: 'Permission codes granted through active roles' })
  permissions!: string[];
}

@ObjectType({ description: 'Send accessToken as "Authorization: Bearer <token>". When it expires, sign in again' })
export class AuthPayload {
  @Field(() => String)
  accessToken!: string;

  @Field(() => Int, { description: 'Seconds until the access token expires' })
  expiresIn!: number;

  @Field(() => Me)
  user!: Me;
}
