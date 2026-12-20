import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AuthenticationModule, type Duration } from '@nestjs/authentication';
import { AppAuthenticationGuard } from './app-authentication.guard.js';
import { AUTH_REPOSITORY } from './auth.repository.js';
import { AuthResolver } from './auth.resolver.js';
import { AuthService } from './auth.service.js';
import { JwtAuth } from './jwt-auth.provider.js';
import { PrismaAuthRepository } from './prisma-auth.repository.js';

/**
 * Sign-up, sign-in and bearer access tokens (no refresh tokens yet). Registers a global guard: every route and
 * resolver needs an access token unless it is marked `@Public()`.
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
        // Off until refresh tokens are stored in Redis: nothing about sessions is stored for now.
        refreshToken: false,
      }),
    }),
  ],
  providers: [
    AuthService,
    AuthResolver,
    JwtAuth,
    { provide: APP_GUARD, useClass: AppAuthenticationGuard },
    { provide: AUTH_REPOSITORY, useClass: PrismaAuthRepository },
  ],
})
export class AuthModule {}
