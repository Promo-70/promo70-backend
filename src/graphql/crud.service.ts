import { Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { conflictError } from '../common/errors.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const DEFAULT_TAKE = 50;
export const MAX_TAKE = 500;

/** Prisma delegate of any model (prisma.car, prisma.product, ...). */
type Delegate = {
  findMany(args: object): Promise<unknown[]>;
  findUnique(args: object): Promise<unknown>;
  findFirst(args: object): Promise<unknown>;
  count(args: object): Promise<number>;
  create(args: object): Promise<unknown>;
  update(args: object): Promise<unknown>;
  delete(args: object): Promise<unknown>;
};

export interface ListArgs {
  where?: object;
  skip?: number;
  take?: number;
}

/**
 * CRUD operations shared by the generated resolvers. Takes the Prisma delegate name
 * (e.g. 'car', 'pOSSession') and maps Prisma errors to GraphQL errors.
 */
@Injectable()
export class CrudService {
  constructor(private readonly prisma: PrismaService) {}

  private delegate(model: string): Delegate {
    return (this.prisma as unknown as Record<string, Delegate>)[model];
  }

  findMany(model: string, { where, skip, take }: ListArgs, orderById = true) {
    return this.run(() =>
      this.delegate(model).findMany({
        where: clean(where),
        skip: skip ?? 0,
        take: Math.min(take ?? DEFAULT_TAKE, MAX_TAKE),
        ...(orderById ? { orderBy: { id: 'asc' } } : {}),
      }),
    );
  }

  count(model: string, where?: object) {
    return this.run(() => this.delegate(model).count({ where: clean(where) }));
  }

  findById(model: string, id: bigint) {
    return this.run(() => this.delegate(model).findUnique({ where: { id } }));
  }

  findFirst(model: string, where: object) {
    return this.run(() => this.delegate(model).findFirst({ where }));
  }

  create(model: string, data: object) {
    return this.run(() => this.delegate(model).create({ data: clean(data) }));
  }

  update(model: string, id: bigint, data: object, touchUpdatedAt: boolean) {
    const values = clean(data) ?? {};
    return this.run(() =>
      this.delegate(model).update({ where: { id }, data: touchUpdatedAt ? { ...values, updatedAt: new Date() } : values }),
    );
  }

  delete(model: string, id: bigint) {
    return this.run(() => this.delegate(model).delete({ where: { id } }));
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw toGraphQLError(error);
    }
  }
}

/** GraphQL passes omitted fields as undefined; drop them so Prisma leaves them alone. */
function clean(input?: object): Record<string, unknown> | undefined {
  if (!input) return undefined;
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
}

export function toGraphQLError(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const map: Record<string, [string, () => string]> = {
      P2025: ['NOT_FOUND', () => t('errors.database.notFound')],
      P2002: ['CONFLICT', () => t('errors.database.conflict')],
      P2003: ['FOREIGN_KEY', () => t('errors.database.foreignKey')],
      P2004: ['CONSTRAINT', () => t('errors.database.constraint')],
      P2011: ['BAD_USER_INPUT', () => t('errors.database.missingField')],
    };
    const meta = (error.meta ?? {}) as Record<string, unknown>;
    // With the pg adapter, CHECK violations arrive as P2039 carrying the original Postgres code.
    const cause = (
      meta.driverAdapterError as { cause?: DriverErrorCause } | undefined
    )?.cause;
    const auditError = auditLogError(error.code, cause);
    if (auditError) return auditError;
    if (cause?.originalCode === '23514') {
      const constraint = /check constraint "([^"]+)"/.exec(cause.originalMessage ?? '')?.[1];
      const message = constraint
        ? t('errors.database.checkConstraint', { args: { constraint } })
        : t('errors.database.constraint');
      return new GraphQLError(message, {
        extensions: { code: 'CONSTRAINT', constraint, model: meta.modelName },
      });
    }
    const [code, message] = map[error.code] ?? ['DATABASE_ERROR', () => t('errors.database.unknown')];
    // Only expose meta fields that carry no row values (the Postgres detail does).
    const safe = { model: meta.modelName, target: meta.target, field: meta.field_name };
    return new GraphQLError(message(), { extensions: { code, prismaCode: error.code, ...safe } });
  }
  if (error instanceof Prisma.PrismaClientValidationError) {
    return new GraphQLError(t('errors.database.invalidData'), { extensions: { code: 'BAD_USER_INPUT' } });
  }
  return error;
}

interface DriverErrorCause {
  originalCode?: string;
  originalMessage?: string;
  constraint?: { index?: string; fields?: string[] };
}

/** FK from AuditLog to the user who made the change (ON DELETE RESTRICT). */
const AUDIT_LOG_USER_FK = 'AuditLog_user_id_fkey';

/**
 * AuditLog is append-only (RNF-02): a user with audit rows cannot be deleted (the FK restricts it),
 * and the triggers reject any UPDATE or DELETE on the log itself (SQLSTATE 55000).
 */
function auditLogError(
  prismaCode: string,
  cause?: DriverErrorCause,
): GraphQLError | undefined {
  const message = cause?.originalMessage ?? '';
  if (
    (prismaCode === 'P2003' ||
      cause?.originalCode === '23503' ||
      cause?.originalCode === '23001') &&
    (cause?.constraint?.index === AUDIT_LOG_USER_FK ||
      message.includes(AUDIT_LOG_USER_FK))
  ) {
    return conflictError('id', t('errors.audit.userHasAuditLog'));
  }
  if (cause?.originalCode === '55000' && /append-only/i.test(message)) {
    return conflictError('id', t('errors.audit.appendOnly'));
  }
  return undefined;
}
