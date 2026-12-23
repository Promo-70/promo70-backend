import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FieldMiddleware, MiddlewareContext, NextFn } from '@nestjs/graphql';
import { t } from '@nestjs/i18n';
import { GraphQLError, isNonNullType, type GraphQLOutputType } from 'graphql';
import '../i18n/translations.js';
import { GENERATED_FIELD_RULES, GENERATED_RULES } from './generated/rules.js';
import { isPublicCoordinate, PUBLIC_COORDINATES } from './public-routes.js';
import { RbacService } from './rbac.service.js';
import { ANY_AUTHENTICATED, mergeRules, type RbacContext, type RuleTarget } from './rbac.types.js';
import { MANUAL_RULES } from './rules.js';
import { hasAnyPermission } from './wildcards.js';

@Injectable()
export class RbacEngine {
  private readonly rules: Map<string, RuleTarget>;
  private readonly isProduction: boolean;

  constructor(
    private readonly rbac: RbacService,
    config: ConfigService,
  ) {
    this.rules = mergeRules(GENERATED_RULES, MANUAL_RULES, PUBLIC_COORDINATES, GENERATED_FIELD_RULES);
    this.isProduction = config.get<string>('NODE_ENV') === 'production';
  }

  hasRule(coordinate: string): boolean {
    return this.rules.has(coordinate);
  }

  getRule(coordinate: string): RuleTarget | undefined {
    return this.rules.get(coordinate);
  }

  middleware(): FieldMiddleware<unknown, RbacContext> {
    return async (middlewareCtx: MiddlewareContext<unknown, RbacContext>, next: NextFn) => {
      const { info, context } = middlewareCtx;
      if (!info) return next();
      const parentName = info.parentType.name;
      const isRoot = parentName === 'Query' || parentName === 'Mutation';
      const coordinate = `${parentName}.${info.fieldName}`;
      if (isRoot) {
        await this.authorizeCoordinate(coordinate, true, context);
        return next();
      }
      const allowed = await this.authorizeField(coordinate, info.returnType, context);
      return allowed ? next() : null;
    };
  }

  async authorizeField(coordinate: string, returnType: GraphQLOutputType, context: RbacContext): Promise<boolean> {
    const rule = this.rules.get(coordinate);
    if (!rule) {
      return true;
    }

    const user = context?.req?.user ?? null;
    if (!user) {
      if (!isNonNullType(returnType)) return false;
      throw new GraphQLError(t('errors.auth.unauthenticated'), {
        extensions: { code: 'UNAUTHENTICATED', field: coordinate },
      });
    }

    if (rule === ANY_AUTHENTICATED) {
      return true;
    }

    const permissions = await this.rbac.getPermissionsForContext(context, user);
    if (hasAnyPermission(permissions, rule)) {
      return true;
    }

    if (!isNonNullType(returnType)) {
      return false;
    }
    throw this.forbiddenError(rule, coordinate);
  }

  async authorizeCoordinate(coordinate: string, isRoot: boolean, context: RbacContext): Promise<void> {
    if (isRoot && isPublicCoordinate(coordinate)) {
      return;
    }

    const rule = this.rules.get(coordinate);
    if (!rule) {
      // Non-root fields without an explicit rule pass with zero overhead.
      if (!isRoot) return;
      // Deny by default for root operations missing a rule or public declaration.
      throw this.forbiddenError();
    }

    const user = context?.req?.user ?? null;
    if (!user) {
      throw new GraphQLError(t('errors.auth.unauthenticated'), {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    if (rule === ANY_AUTHENTICATED) {
      return;
    }

    const permissions = await this.rbac.getPermissionsForContext(context, user);
    if (hasAnyPermission(permissions, rule)) {
      return;
    }

    throw this.forbiddenError(rule);
  }

  private forbiddenError(required?: readonly string[], field?: string): GraphQLError {
    return new GraphQLError(t('errors.auth.forbidden'), {
      extensions: {
        code: 'FORBIDDEN',
        ...(field ? { field } : {}),
        ...(!this.isProduction && required ? { required: [...required] } : {}),
      },
    });
  }
}
