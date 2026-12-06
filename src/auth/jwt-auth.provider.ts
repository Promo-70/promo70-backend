import { Inject, Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import { AUTH_REPOSITORY, type AuthRepository, type AuthUser } from './auth.repository.js';

/**
 * `Authorization: Bearer <access token>`. Loads the user on every request, so a
 * deactivated user or a role change takes effect at once (roles never come from the token).
 */
@Injectable()
export class JwtAuth extends JwtBearerProvider<AuthUser> {
  constructor(
    @Inject(AUTH_REPOSITORY) private readonly repo: AuthRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  protected validate({ sub }: JwtClaims) {
    return sub ? this.repo.findUserByPublicId(sub) : null;
  }
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
    // No refresh tokens for now (they will live in Redis): issue() returns an access token alone.
    refreshTokens: false;
  }
}
