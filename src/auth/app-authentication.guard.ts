import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { AuthenticationGuard } from '@nestjs/authentication';
import type { Request } from 'express';
import { isPublicCoordinate, isPublicHttpRoute } from '../rbac/public-routes.js';

/**
 * Global authentication guard backed by the centralized public registry (`src/rbac/public-routes.ts`).
 * Public HTTP paths and GraphQL schema coordinates bypass credential checks; everything else delegates
 * to `@nestjs/authentication`'s `AuthenticationGuard`.
 */
@Injectable()
export class AppAuthenticationGuard implements CanActivate {
  constructor(private readonly authGuard: AuthenticationGuard) {}

  canActivate(context: ExecutionContext) {
    const type = context.getType<string>();

    if (type === 'http') {
      const req = context.switchToHttp().getRequest<Request>();
      if (isPublicHttpRoute(req.method, req.originalUrl || req.url)) {
        return true;
      }
    } else if (type === 'graphql') {
      const info = GqlExecutionContext.create(context).getInfo<{ parentType?: { name?: string }; fieldName?: string }>();
      const parentName = info?.parentType?.name;
      const fieldName = info?.fieldName;
      if (parentName && fieldName && isPublicCoordinate(`${parentName}.${fieldName}`)) {
        return true;
      }
    }

    return this.authGuard.canActivate(context);
  }
}
