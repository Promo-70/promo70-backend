import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { AuthUser } from './auth.repository.js';
import { AuthService, type AuthResult } from './auth.service.js';
import { AuthPayload, LoginInput, Me, RegisterInput } from './auth.types.js';

@Resolver()
export class AuthResolver {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Mutation(() => AuthPayload, { description: 'Creates a customer account (no roles) and signs it in' })
  async register(@Args('input', { type: () => RegisterInput }) input: RegisterInput) {
    return toPayload(await this.auth.register(input));
  }

  @Public()
  @Mutation(() => AuthPayload, { description: 'Signs in with email or username. 5 failed attempts lock the account for 15 minutes' })
  async login(@Args('input', { type: () => LoginInput }) input: LoginInput) {
    return toPayload(await this.auth.login(input));
  }

  @Can.Anyone()
  @Query(() => Me, { description: 'The signed-in user. Requires a bearer access token' })
  me(@CurrentUser() user: AuthUser): Me {
    return toMe(user);
  }
}

function toMe(user: AuthUser): Me {
  return {
    id: user.publicId,
    username: user.username,
    email: user.email,
    fullName: user.fullName,
    emailVerified: user.emailVerified,
    roles: user.roles,
    permissions: user.permissions,
  };
}

function toPayload({ tokens, user }: AuthResult): AuthPayload {
  return { ...tokens, user: toMe(user) };
}
