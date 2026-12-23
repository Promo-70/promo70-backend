import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AuthenticationModule, type Duration } from '@nestjs/authentication';
import type { Redis } from 'ioredis';
import {
  DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL,
  DEFAULT_REFRESH_TOKEN_TTL,
} from '../config/env.validation.js';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import { AppAuthenticationGuard } from './app-authentication.guard.js';
import { AUTH_REPOSITORY } from './auth.repository.js';
import { AuthResolver } from './auth.resolver.js';
import { AuthService } from './auth.service.js';
import { JwtAuth } from './jwt-auth.provider.js';
import { PrismaAuthRepository } from './prisma-auth.repository.js';
import { PrismaStaffUsersRepository } from './prisma-staff-users.repository.js';
import { RefreshTokenReuseListener } from './refresh-token-reuse.listener.js';
import { RefreshTokenStoreRegistrar } from './refresh-token-store.provider.js';
import {
  MemorySessionActivityStore,
  RedisSessionActivityStore,
  SESSION_ACTIVITY_STORE,
  SessionActivityService,
} from './session-activity.service.js';
import { STAFF_USERS_REPOSITORY } from './staff-users.repository.js';
import { StaffUsersResolver } from './staff-users.resolver.js';
import { StaffUsersService } from './staff-users.service.js';

/**
 * Sign-up, sign-in, bearer access tokens, rotating refresh tokens stored in Redis,
 * and backoffice idle-session tracking.
 * Registers a global guard: every route and resolver needs an access token unless listed
 * in `src/rbac/public-routes.ts`.
 */
@Module({
  imports: [
    AuthenticationModule.forRootAsync({
      globalGuard: false,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        // At least 32 bytes. Generate with: openssl rand -base64 32
        accessToken: {
          key: config.getOrThrow<string>('AUTH_ACCESS_TOKEN_KEY'),
          // Milliseconds or a string such as '1h' or '30m'.
          ttl: (config.get<string>('AUTH_ACCESS_TOKEN_TTL') ?? '1h') as Duration,
          issuer: 'karsys',
        },
        refreshToken: {
          ttl: (config.get<string | number>('AUTH_REFRESH_TOKEN_TTL') ??
            DEFAULT_REFRESH_TOKEN_TTL) as Duration,
          absoluteTtl: (config.get<string | number>('AUTH_REFRESH_TOKEN_ABSOLUTE_TTL') ??
            DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL) as Duration,
        },
      }),
    }),
  ],
  providers: [
    AuthService,
    AuthResolver,
    JwtAuth,
    RefreshTokenStoreRegistrar,
    RefreshTokenReuseListener,
    {
      provide: SESSION_ACTIVITY_STORE,
      inject: [REDIS_CLIENT],
      useFactory: (redis: Redis | null) =>
        redis ? new RedisSessionActivityStore(redis) : new MemorySessionActivityStore(),
    },
    SessionActivityService,
    { provide: APP_GUARD, useClass: AppAuthenticationGuard },
    { provide: AUTH_REPOSITORY, useClass: PrismaAuthRepository },
    StaffUsersService,
    StaffUsersResolver,
    { provide: STAFF_USERS_REPOSITORY, useClass: PrismaStaffUsersRepository },
  ],
  exports: [AuthService, SessionActivityService],
})
export class AuthModule {}
