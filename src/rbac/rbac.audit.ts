import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import type { GraphQLSchema } from 'graphql';
import { isPublicCoordinate } from './public-routes.js';
import { RbacEngine } from './rbac.engine.js';

export function findUncoveredRootCoordinates(
  schema: GraphQLSchema,
  isCovered: (coordinate: string) => boolean,
): string[] {
  const uncovered: string[] = [];
  for (const [rootName, rootType] of [
    ['Query', schema.getQueryType()],
    ['Mutation', schema.getMutationType()],
  ] as const) {
    if (!rootType) continue;
    for (const fieldName of Object.keys(rootType.getFields())) {
      if (fieldName.startsWith('__')) continue;
      const coordinate = `${rootName}.${fieldName}`;
      if (!isCovered(coordinate)) {
        uncovered.push(coordinate);
      }
    }
  }
  return uncovered.sort();
}

@Injectable()
export class RbacAuditService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RbacAuditService.name);

  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly engine: RbacEngine,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    const schemaHost = this.moduleRef.get(GraphQLSchemaHost, { strict: false });
    const uncovered = findUncoveredRootCoordinates(
      schemaHost.schema,
      (coord) => isPublicCoordinate(coord) || this.engine.hasRule(coord),
    );
    if (uncovered.length === 0) return;

    const message = `Root GraphQL coordinates without an RBAC rule or public declaration (${uncovered.length}): ${uncovered.join(', ')}`;
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new Error(message);
    }
    this.logger.warn(message);
  }
}
