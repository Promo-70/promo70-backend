import { Args, Context, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@nestjs/authentication';
import { requestTraceId } from '../common/audit.js';
import type { AuthUser } from './auth.repository.js';
import { AuthService, type AuthResult } from './auth.service.js';
import { AuthPayload, LoginInput, Me, RegisterInput, RegisterResult } from './auth.types.js';

type GraphQLRequestContext = {
  req?: { headers?: Record<string, string | string[] | undefined> };
};

@Resolver()
export class AuthResolver {
  constructor(private readonly auth: AuthService) {}

  @Mutation(() => RegisterResult, {
    description: 'Creates a customer account pending email confirmation and sends a verification link',
  })
  async register(@Args('input', { type: () => RegisterInput }) input: RegisterInput): Promise<RegisterResult> {
    const { user, verificationSent } = await this.auth.register(input);
    return { user: toMe(user), verificationSent };
  }

  @Mutation(() => Boolean, {
    description: 'Confirms a user email address using the one-time verification token',
  })
  async verifyEmail(
    @Args('token', { type: () => String }) token: string,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<boolean> {
    return this.auth.verifyEmail(token, requestTraceId(ctx));
  }

  @Mutation(() => Boolean, {
    description: 'Re-sends the email confirmation link if the account exists and is unverified (always returns true)',
  })
  async resendVerificationEmail(
    @Args('email', { type: () => String }) email: string,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<boolean> {
    return this.auth.resendVerificationEmail(email, requestTraceId(ctx));
  }

  @Mutation(() => Boolean, {
    description: 'Requests a password reset link valid for 30 minutes (always returns true without revealing accounts)',
  })
  async requestPasswordReset(@Args('email', { type: () => String }) email: string): Promise<boolean> {
    return this.auth.requestPasswordReset(email);
  }

  @Mutation(() => Boolean, {
    description: 'Resets the account password using a valid reset token and revokes all active sessions',
  })
  async resetPassword(
    @Args('token', { type: () => String }) token: string,
    @Args('newPassword', { type: () => String }) newPassword: string,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<boolean> {
    return this.auth.resetPassword(token, newPassword, requestTraceId(ctx));
  }

  @Mutation(() => AuthPayload, { description: 'Signs in with email or username. 5 failed attempts lock the account for 15 minutes' })
  async login(
    @Args('input', { type: () => LoginInput }) input: LoginInput,
    @Context() ctx?: GraphQLRequestContext,
  ) {
    return toPayload(await this.auth.login(input, requestTraceId(ctx)));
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
    partnerId: user.partnerId ?? null,
  };
}

function toPayload({ tokens, user }: AuthResult): AuthPayload {
  return { ...tokens, user: toMe(user) };
}
