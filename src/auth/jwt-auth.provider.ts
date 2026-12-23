import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  AuthenticationRegistry,
  AuthenticationStorage,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import { setRequestUserId } from '../common/request-context.js';
import { AUTH_REPOSITORY, type AuthRepository, type AuthUser } from './auth.repository.js';
import { SessionActivityService, sessionIdleError } from './session-activity.service.js';

/**
 * `Authorization: Bearer <access token>`. Loads the user on every request, so a
 * deactivated user, password reset, or role change takes effect at once (roles never come from the token).
 * For `BACKOFFICE` sessions (`client === 'backoffice'`), enforces Redis idle expiration (PL-14).
 * Any other token with a session family (`fid`) stops working once that session is signed out (PL-02).
 */
@Injectable()
export class JwtAuth extends JwtBearerProvider<AuthUser> {
  constructor(
    @Inject(AUTH_REPOSITORY) private readonly repo: AuthRepository,
    registry: AuthenticationRegistry,
    @Optional() private readonly activity?: SessionActivityService,
    @Optional() private readonly storage?: AuthenticationStorage,
  ) {
    super();
    registry.registerProvider(this);
  }

  protected async validate({ sub, iat, client, fid }: JwtClaims) {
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

    if (client === 'backoffice') {
      if (typeof fid !== 'string' || !fid || !this.activity) {
        throw sessionIdleError();
      }
      await this.activity.touchOrFail(fid);
    } else if (
      typeof fid === 'string' &&
      fid &&
      this.storage &&
      (await this.storage.refreshTokens.isRefreshTokenFamilyRevoked(fid))
    ) {
      return null;
    }

    setRequestUserId(user.id);
    return user;
  }
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
    refreshTokens: true;
  }
}
