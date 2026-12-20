import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { RbacEngine } from './rbac.engine.js';
import type { RbacContext } from './rbac.types.js';

/**
 * Enforces RBAC rules on root GraphQL operations (`Query.*`, `Mutation.*`),
 * running after `AppAuthenticationGuard` so `req.user` is already populated.
 * Field-level rules on object types are enforced by `RbacEngine.middleware()`.
 */
@Injectable()
export class RbacGuard implements CanActivate {
  constructor(private readonly engine: RbacEngine) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType<string>() !== 'graphql') {
      return true;
    }

    const gql = GqlExecutionContext.create(context);
    const info = gql.getInfo<{ parentType?: { name?: string }; fieldName?: string }>();
    const parentName = info?.parentType?.name;
    const fieldName = info?.fieldName;
    if (!parentName || !fieldName) {
      return true;
    }

    const isRoot = parentName === 'Query' || parentName === 'Mutation';
    const coordinate = `${parentName}.${fieldName}`;
    await this.engine.authorizeCoordinate(coordinate, isRoot, gql.getContext<RbacContext>());
    return true;
  }
}
