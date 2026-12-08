import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FieldMiddleware, MiddlewareContext, NextFn } from '@nestjs/graphql';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import '../i18n/translations.js';
import { GENERATED_RULES } from './generated/rules.js';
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
    this.rules = mergeRules(GENERATED_RULES, MANUAL_RULES, PUBLIC_COORDINATES);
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
      await this.authorizeCoordinate(coordinate, isRoot, context);
      return next();
    };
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

  private forbiddenError(required?: readonly string[]): GraphQLError {
    return new GraphQLError(t('errors.auth.forbidden'), {
      extensions: {
        code: 'FORBIDDEN',
        ...(!this.isProduction && required ? { required: [...required] } : {}),
      },
    });
  }
}
