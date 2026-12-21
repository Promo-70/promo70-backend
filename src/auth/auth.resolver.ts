import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from './auth.repository.js';
import { AuthService, type AuthResult } from './auth.service.js';
import { AuthPayload, LoginInput, Me, RegisterInput } from './auth.types.js';

@Resolver()
export class AuthResolver {
  constructor(private readonly auth: AuthService) {}

  @Mutation(() => AuthPayload, { description: 'Creates a customer account (no roles) and signs it in' })
  async register(@Args('input', { type: () => RegisterInput }) input: RegisterInput) {
    return toPayload(await this.auth.register(input));
  }

  @Mutation(() => AuthPayload, { description: 'Signs in with email or username. 5 failed attempts lock the account for 15 minutes' })
  async login(@Args('input', { type: () => LoginInput }) input: LoginInput) {
    return toPayload(await this.auth.login(input));
  }

  @Mutation(() => AuthPayload, {
    description: 'Rotates a valid refresh token and issues a new access + refresh token pair',
  })
  async refreshToken(@Args('token', { type: () => String }) token: string) {
    return toPayload(await this.auth.refreshToken(token));
  }

  @Mutation(() => Boolean, {
    description: 'Signs out the session associated with the given refresh token (revokes its family)',
  })
  async logout(
    @Args('refreshToken', { type: () => String }) refreshToken: string,
    @CurrentUser() user: AuthUser,
  ): Promise<boolean> {
    return this.auth.logout(refreshToken, user);
  }

  @Mutation(() => Boolean, {
    description: 'Signs out all sessions of the signed-in user across every device',
  })
  async logoutAll(@CurrentUser() user: AuthUser): Promise<boolean> {
    return this.auth.logoutAll(user);
  }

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
  };
}

function toPayload({ tokens, user }: AuthResult): AuthPayload {
  return { ...tokens, user: toMe(user) };
}
