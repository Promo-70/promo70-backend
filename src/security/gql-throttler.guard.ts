import { type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext } from '@nestjs/graphql';
import { t } from '@nestjs/i18n';
import {
  getOptionsToken,
  getStorageToken,
  normalizeIp,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { GraphQLError } from 'graphql';
import { RATE_LIMIT_SETTINGS } from './security.tokens.js';
import type { RateLimitSettings } from './security.config.js';

/** Sign-in, sign-up and recovery operations: limited per IP on top of the general limit. */
export const AUTH_RATE_LIMITED_COORDINATES: ReadonlySet<string> = new Set([
  'Mutation.login',
  'Mutation.register',
  'Mutation.verifyEmail',
  'Mutation.resendVerificationEmail',
  'Mutation.requestPasswordReset',
  'Mutation.resetPassword',
]);

interface TrackedRequest {
  ip?: string;
  user?: { publicId?: string } | null;
  headers?: Record<string, unknown>;
}

/** `Query.products` for a root GraphQL field; null for anything else. */
export function coordinateOf(context: ExecutionContext): string | null {
  if (context.getType<string>() !== 'graphql') return null;
  const info = GqlExecutionContext.create(context).getInfo<{
    parentType?: { name?: string };
    fieldName?: string;
  }>();
  const parent = info?.parentType?.name;
  const field = info?.fieldName;
  return parent && field ? `${parent}.${field}` : null;
}

export function ipTracker(req: TrackedRequest): string {
  return `ip:${normalizeIp(req.ip ?? 'unknown')}`;
}

/** A signed-in user is counted by account, on any device; anyone else by address. */
export function userOrIpTracker(req: TrackedRequest): string {
  const publicId = req.user?.publicId;
  return publicId ? `user:${publicId}` : ipTracker(req);
}

/**
 * Rate limiting for GraphQL and HTTP (`@nestjs/throttler`), registered after the authentication
 * guard so `req.user` is already known. Each root GraphQL field counts as one hit; the key is the
 * user or the address, not the resolver, so the limit covers the whole API. Over the limit, a
 * GraphQL call answers TOO_MANY_REQUESTS with `retryAfterSeconds` (and the Retry-After header);
 * an HTTP route answers 429. The health probes are never limited.
 */
@Injectable()
export class GqlThrottlerGuard extends ThrottlerGuard {
  constructor(
    @Inject(getOptionsToken()) options: ThrottlerModuleOptions,
    @Inject(getStorageToken()) storageService: ThrottlerStorage,
    reflector: Reflector,
    @Inject(RATE_LIMIT_SETTINGS) private readonly settings: RateLimitSettings,
  ) {
    super(options, storageService, reflector);
  }

  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    if (!this.settings.enabled) return true;
    const type = context.getType<string>();
    if (type === 'http') {
      const req = context.switchToHttp().getRequest<{ path?: string; url?: string }>();
      const path = (req.path ?? req.url ?? '').split('?')[0].replace(/\/+$/, '');
      return path === '/health' || path === '/ready';
    }
    return type !== 'graphql';
  }

  protected override getRequestResponse(context: ExecutionContext): {
    req: Record<string, any>;
    res: Record<string, any>;
  } {
    if (context.getType<string>() === 'graphql') {
      const ctx = GqlExecutionContext.create(context).getContext<{
        req: Record<string, any>;
        res?: Record<string, any>;
      }>();
      return { req: ctx.req, res: ctx.res ?? ctx.req?.res ?? {} };
    }
    return super.getRequestResponse(context);
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    if (context.getType<string>() === 'graphql') {
      throw new GraphQLError(t('errors.security.rateLimited'), {
        extensions: {
          code: 'TOO_MANY_REQUESTS',
          retryAfterSeconds: Math.max(1, detail.timeToBlockExpire),
        },
      });
    }
    return super.throwThrottlingException(context, detail);
  }
}
