import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import {
  Prisma,
  type POS,
  type POSSession,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  POS_REPOSITORY,
  type PosChange,
  type PosRepository,
} from './pos.repository.js';
import {
  parsePosCode,
  parsePosName,
  parseRequiredUuid,
  parseSessionStatus,
} from './pos.rules.js';
import type {
  CreatePosInput,
  OpenPosSessionInput,
  PosSessionFilter,
  UpdatePosInput,
} from './pos.types.js';

/**
 * POS terminals and the opening of their sessions (AF-05). The generic CRUD of POS, POSSession and
 * POSSessionLine is not exposed: a terminal is created and changed here (audited), a cashier opens
 * their own session here, and it is closed by the cash closing (CashClosingService). A POS has at
 * most one running session (OPEN or CLOSING_CONTROL) and so has a cashier: the service checks it
 * with the POS row locked, and two partial unique indexes back it in the database.
 */
@Injectable()
export class PosService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  constructor(
    @Inject(POS_REPOSITORY) private readonly repo: PosRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  list(isActive?: boolean | null, skip?: number | null, take?: number | null) {
    const p = page(skip, take);
    return this.repo.listPos(isActive ?? null, p.skip, p.take);
  }

  async create(input: CreatePosInput, actor: AuditActor): Promise<POS> {
    const code = parsePosCode(input.code);
    const name = parsePosName(input.name);
    if (input.warehouseId == null)
      throw validationError('warehouseId', 'REQUIRED');
    const warehouseId = input.warehouseId;
    if (!(await this.repo.warehouseIsActive(warehouseId)))
      throw validationError('warehouseId', 'INVALID');

    return this.write(async (tx) => {
      const pos = await this.repo.createPos(tx, { code, name, warehouseId });
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'POS',
          entityPublicId: pos.publicId,
          newValues: {
            code: pos.code,
            name: pos.name,
            warehouseId: pos.warehouseId.toString(),
            isActive: pos.isActive,
          },
        },
        tx,
      );
      return pos;
    });
  }

  async update(
    publicId: string,
    input: UpdatePosInput,
    actor: AuditActor,
  ): Promise<POS> {
    const cleanId = parseRequiredUuid(publicId, 'publicId');
    const change: PosChange = {};
    if (input.name !== undefined) change.name = parsePosName(input.name);
    if (input.warehouseId === null)
      throw validationError('warehouseId', 'REQUIRED');
    if (input.isActive === null) throw validationError('isActive', 'REQUIRED');
    if (input.isActive !== undefined) change.isActive = input.isActive;
    if (input.warehouseId !== undefined) {
      if (!(await this.repo.warehouseIsActive(input.warehouseId)))
        throw validationError('warehouseId', 'INVALID');
      change.warehouseId = input.warehouseId;
    }

    return this.write(async (tx) => {
      const found = await this.repo.findPosByPublicId(cleanId, tx);
      if (!found) throw notFoundError();
      await this.repo.lockPos(tx, found.id);
      const before = (await this.repo.findPosByPublicId(cleanId, tx))!;
      const movesStock =
        change.warehouseId !== undefined &&
        change.warehouseId !== before.warehouseId;
      const deactivates = change.isActive === false && before.isActive;
      // The counter sales of a running session take the stock of the POS warehouse.
      if (
        (movesStock || deactivates) &&
        (await this.repo.activeSessionOfPos(tx, before.id))
      )
        throw conflictError(
          movesStock ? 'warehouseId' : 'isActive',
          t('errors.cashClosing.posInUse'),
        );
      const after = await this.repo.updatePos(tx, before.id, change);
      const keys = Object.keys(change) as Array<keyof PosChange>;
      const values = (row: POS) =>
        Object.fromEntries(
          keys.map((k) => [
            k,
            typeof row[k] === 'bigint' ? row[k].toString() : row[k],
          ]),
        );
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'POS',
          entityPublicId: after.publicId,
          oldValues: values(before),
          newValues: values(after),
        },
        tx,
      );
      return after;
    });
  }

  /**
   * The signed-in cashier opens a session on an active POS. Opening again the session already open
   * on that POS returns it; a POS with another running session, or a cashier with a running session
   * on another POS, answers CONFLICT. Audited.
   */
  async openSession(
    input: OpenPosSessionInput,
    actor: AuditActor,
  ): Promise<POSSession> {
    const posPublicId = parseRequiredUuid(input.posPublicId, 'posPublicId');
    return this.write(async (tx) => {
      const found = await this.repo.findPosByPublicId(posPublicId, tx);
      if (!found) throw notFoundError();
      await this.repo.lockPos(tx, found.id);
      const pos = (await this.repo.findPosByPublicId(posPublicId, tx))!;
      if (!pos.isActive)
        throw conflictError('posPublicId', t('errors.cashClosing.posInactive'));

      const ofPos = await this.repo.activeSessionOfPos(tx, pos.id);
      if (ofPos) {
        if (ofPos.cashierId === actor.userId && ofPos.status === 'OPEN')
          return ofPos;
        throw conflictError(
          'posPublicId',
          t('errors.cashClosing.posSessionOpen'),
        );
      }
      if (await this.repo.activeSessionOfCashier(actor.userId, tx))
        throw conflictError(
          'posPublicId',
          t('errors.cashClosing.cashierSessionOpen'),
        );

      const session = await this.repo.createSession(tx, {
        posId: pos.id,
        cashierId: actor.userId,
        openedAt: this.now(),
      });
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'POSSession',
          entityPublicId: session.publicId,
          newValues: {
            posCode: pos.code,
            cashierId: actor.userId.toString(),
            status: session.status,
            openedAt: session.openedAt.toISOString(),
          },
        },
        tx,
      );
      return session;
    });
  }

  /** The caller's running session (OPEN or CLOSING_CONTROL), or null. */
  myOpenSession(actor: AuditActor): Promise<POSSession | null> {
    return this.repo.activeSessionOfCashier(actor.userId);
  }

  /**
   * POS sessions with filters. A caller without cashclosing.report.read (a cashier) sees only their
   * own sessions: the cashier filter is forced to them, and asking for another cashier returns none.
   */
  async sessions(
    filter: PosSessionFilter | null | undefined,
    skip?: number | null,
    take?: number | null,
    viewer?: { userId: bigint; canReadAll: boolean },
  ): Promise<POSSession[]> {
    const p = page(skip, take);
    let cashierId = filter?.cashierId ?? undefined;
    if (viewer && !viewer.canReadAll) {
      if (cashierId !== undefined && cashierId !== viewer.userId) return [];
      cashierId = viewer.userId;
    }
    let posId: bigint | undefined;
    if (filter?.posPublicId) {
      const pos = await this.repo.findPosByPublicId(
        parseRequiredUuid(filter.posPublicId, 'posPublicId'),
      );
      if (!pos) return [];
      posId = pos.id;
    }
    return this.repo.listSessions(
      {
        posId,
        cashierId,
        status: parseSessionStatus(filter?.status),
        openedFrom: filter?.openedFrom ?? undefined,
        openedTo: filter?.openedTo ?? undefined,
      },
      p.skip,
      p.take,
    );
  }

  /**
   * Runs a write. A unique violation is the POS code taken, or (lost race) a second running session
   * of the POS or of the cashier, both backed by partial unique indexes.
   */
  private async write<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.transactions.run(fn);
    } catch (error) {
      const target = uniqueViolation(error);
      if (target === null) throw error;
      if (/sesion_cajero|cashier_?id/i.test(target))
        throw conflictError(
          'posPublicId',
          t('errors.cashClosing.cashierSessionOpen'),
        );
      if (/sesion_caja|pos_?id/i.test(target))
        throw conflictError(
          'posPublicId',
          t('errors.cashClosing.posSessionOpen'),
        );
      throw conflictError('code', t('errors.cashClosing.posCodeTaken'));
    }
  }
}

/** The constraint/columns of a P2002, as text, or null when the error is not one. */
function uniqueViolation(error: unknown): string | null {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  )
    return JSON.stringify(error.meta ?? {});
  if (error instanceof GraphQLError && error.extensions.prismaCode === 'P2002')
    return JSON.stringify(error.extensions);
  return null;
}
