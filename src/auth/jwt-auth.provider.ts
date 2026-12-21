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

  protected async validate({ sub, iat }: JwtClaims) {
    if (!sub) return null;
    const user = await this.repo.findUserByPublicId(sub);
    if (!user) return null;
    if (
      typeof iat === 'number' &&
      user.passwordUpdatedAt &&
      iat < Math.floor(user.passwordUpdatedAt.getTime() / 1000)
    ) {
      return null;
    }
    return user;
  }
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
    refreshTokens: true;
  }
}
